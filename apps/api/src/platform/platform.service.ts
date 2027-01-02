import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import JSZip from 'jszip';
import { Prisma } from '@prisma/client';
import {
  ApiErrorCode,
  PlanCode,
  Role,
  TenantDeletionStatus,
  computeAuditDiffs,
  type AuditFieldDiff,
  type AuditLogExportQueryInput,
  type AuditLogQueryInput,
  type CancelTenantDeletionRequestInput,
  type CreateTenantDeletionRequestInput,
  type PlanFeatures,
  type UpdateRetentionSettingsInput,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { PlanLimitsService } from '../common/platform/plan-limits.service.js';
import { TotpService } from '../auth/services/totp.service.js';

function jsonReplacer(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') {
    return Number(value);
  }
  return value;
}

function toJsonString(data: unknown): string {
  return JSON.stringify(data, jsonReplacer, 2);
}

function csvSafeCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

const DEFAULT_PLANS: Array<{
  code: string;
  name: string;
  description: string;
  monthlyPricePaisa: bigint;
  maxBranches: number;
  maxUsers: number;
  maxProducts: number;
  features: PlanFeatures;
}> = [
  {
    code: PlanCode.FREE,
    name: 'Free',
    description: 'Single-branch starter tier with core POS and inventory.',
    monthlyPricePaisa: 0n,
    maxBranches: 1,
    maxUsers: 3,
    maxProducts: 100,
    features: {
      backupExport: false,
      scheduledNotifications: false,
      dueReminders: false,
      multiBranch: false,
      advancedReports: false,
    },
  },
  {
    code: PlanCode.STARTER,
    name: 'Starter',
    description: 'Growing shop tier with multi-user POS, exports, and automated alerts.',
    monthlyPricePaisa: 99900n,
    maxBranches: 10,
    maxUsers: 50,
    maxProducts: 5000,
    features: {
      backupExport: true,
      scheduledNotifications: true,
      dueReminders: true,
      multiBranch: true,
      advancedReports: true,
    },
  },
  {
    code: PlanCode.PRO,
    name: 'Pro',
    description: 'Multi-branch retail tier with high limits and full reporting.',
    monthlyPricePaisa: 249900n,
    maxBranches: 25,
    maxUsers: 150,
    maxProducts: 25000,
    features: {
      backupExport: true,
      scheduledNotifications: true,
      dueReminders: true,
      multiBranch: true,
      advancedReports: true,
    },
  },
  {
    code: PlanCode.ENTERPRISE,
    name: 'Enterprise',
    description: 'Unlimited-scale retail chain plan with dedicated support.',
    monthlyPricePaisa: 599900n,
    maxBranches: 200,
    maxUsers: 1000,
    maxProducts: 100000,
    features: {
      backupExport: true,
      scheduledNotifications: true,
      dueReminders: true,
      multiBranch: true,
      advancedReports: true,
    },
  },
];

@Injectable()
export class PlatformService implements OnModuleInit {
  private readonly totpService: TotpService;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PlanLimitsService) private readonly planLimits: PlanLimitsService,
    @Optional() @Inject(TotpService) totpService?: TotpService,
  ) {
    this.totpService = totpService ?? new TotpService();
  }

  async onModuleInit(): Promise<void> {
    await this.ensureDefaultPlans();
  }

  async ensureDefaultPlans(): Promise<void> {
    if (!this.prisma?.plan?.upsert) {
      return;
    }

    for (const plan of DEFAULT_PLANS) {
      await this.prisma.plan.upsert({
        where: { code: plan.code },
        update: {},
        create: {
          code: plan.code,
          name: plan.name,
          description: plan.description,
          monthly_price_paisa: plan.monthlyPricePaisa,
          max_branches: plan.maxBranches,
          max_users: plan.maxUsers,
          max_products: plan.maxProducts,
          features: plan.features as Prisma.InputJsonValue,
          is_active: true,
        },
      });
    }
  }

  async getSubscriptionSummary(tenantId: string) {
    return this.planLimits.getTenantPlanAndUsage(tenantId);
  }

  private buildAuditWhere(
    tenantId: string,
    query: Omit<AuditLogQueryInput, 'page' | 'limit'>,
  ): Prisma.AuditLogWhereInput {
    const createdAtFilter: Prisma.DateTimeFilter = {};
    if (query.startDate) {
      createdAtFilter.gte = new Date(query.startDate);
    }
    if (query.endDate) {
      const end = new Date(query.endDate);
      if (query.endDate.length <= 10) {
        end.setUTCHours(23, 59, 59, 999);
      }
      createdAtFilter.lte = end;
    }

    return {
      tenant_id: tenantId,
      ...(query.userId ? { user_id: query.userId } : {}),
      ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
      ...(query.entityType
        ? { entity_type: { contains: query.entityType, mode: 'insensitive' } }
        : {}),
      ...(query.entityId ? { entity_id: query.entityId } : {}),
      ...(query.startDate || query.endDate ? { created_at: createdAtFilter } : {}),
      ...(query.search
        ? {
            OR: [
              { action: { contains: query.search, mode: 'insensitive' } },
              { entity_type: { contains: query.search, mode: 'insensitive' } },
              { entity_id: { contains: query.search, mode: 'insensitive' } },
              { user: { name: { contains: query.search, mode: 'insensitive' } } },
              { user: { email: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
  }

  private serializeAuditLog(log: any) {
    const diffs: AuditFieldDiff[] = Array.isArray(log.field_diffs)
      ? (log.field_diffs as AuditFieldDiff[])
      : computeAuditDiffs(log.old_values, log.new_values);

    return {
      id: log.id,
      tenantId: log.tenant_id,
      userId: log.user_id,
      user: log.user,
      action: log.action,
      entityType: log.entity_type,
      entityId: log.entity_id,
      oldValues: log.old_values,
      newValues: log.new_values,
      diffs,
      ipAddress: log.ip_address,
      createdAt: log.created_at,
    };
  }

  async listAuditLogs(tenantId: string, query: AuditLogQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const where = this.buildAuditWhere(tenantId, query);

    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
        orderBy: { created_at: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      items: items.map((log) => this.serializeAuditLog(log)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getAuditLogById(tenantId: string, auditLogId: string) {
    const log = await this.prisma.auditLog.findFirst({
      where: { id: auditLogId, tenant_id: tenantId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });
    if (!log) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Audit log entry not found',
      });
    }
    return this.serializeAuditLog(log);
  }

  async exportAuditLogs(tenantId: string, userId: string, query: AuditLogExportQueryInput) {
    const where = this.buildAuditWhere(tenantId, query);
    const logs = await this.prisma.auditLog.findMany({
      where,
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
      take: query.limit ?? 2000,
    });

    const serialized = logs.map((l) => this.serializeAuditLog(l));
    const dateStamp = new Date().toISOString().slice(0, 10);

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'EXPORT_AUDIT_LOGS',
        entity_type: 'AuditLog',
        entity_id: tenantId,
        new_values: { format: query.format, exportedCount: serialized.length },
      },
    });

    if (query.format === 'json') {
      const buffer = Buffer.from(toJsonString({ exportedAt: new Date().toISOString(), items: serialized }), 'utf8');
      return {
        fileName: `dokandesk-audit-logs-${dateStamp}.json`,
        contentType: 'application/json; charset=utf-8',
        buffer,
      };
    }

    const header = [
      'id',
      'createdAt',
      'actorName',
      'actorEmail',
      'actorRole',
      'action',
      'entityType',
      'entityId',
      'ipAddress',
      'changedFields',
      'diffsJson',
      'oldValuesJson',
      'newValuesJson',
    ].join(',');

    const rows = serialized.map((entry) =>
      [
        csvSafeCell(entry.id),
        csvSafeCell(new Date(entry.createdAt).toISOString()),
        csvSafeCell(entry.user?.name ?? 'System'),
        csvSafeCell(entry.user?.email ?? ''),
        csvSafeCell(entry.user?.role ?? ''),
        csvSafeCell(entry.action),
        csvSafeCell(entry.entityType),
        csvSafeCell(entry.entityId),
        csvSafeCell(entry.ipAddress ?? ''),
        csvSafeCell(entry.diffs.map((d) => `${d.field}:${d.changeType}`).join('; ')),
        csvSafeCell(JSON.stringify(entry.diffs)),
        csvSafeCell(entry.oldValues ? JSON.stringify(entry.oldValues) : ''),
        csvSafeCell(entry.newValues ? JSON.stringify(entry.newValues) : ''),
      ].join(','),
    );

    const buffer = Buffer.from([header, ...rows].join('\n'), 'utf8');
    return {
      fileName: `dokandesk-audit-logs-${dateStamp}.csv`,
      contentType: 'text/csv; charset=utf-8',
      buffer,
    };
  }

  // ================= DATA RETENTION, EXPORT & DELETION FLOW =================

  async getRetentionSettings(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    const now = new Date();
    const notificationCutoff = new Date(
      now.getTime() - tenant.notification_log_retention_days * 24 * 60 * 60 * 1000,
    );
    const sessionCutoff = new Date(
      now.getTime() - tenant.session_retention_days * 24 * 60 * 60 * 1000,
    );

    const [
      totalAuditLogs,
      totalNotificationLogs,
      purgableNotificationLogs,
      purgableSessions,
    ] = await Promise.all([
      this.prisma.auditLog.count({ where: { tenant_id: tenantId } }),
      this.prisma.notificationLog.count({ where: { tenant_id: tenantId } }),
      this.prisma.notificationLog.count({
        where: { tenant_id: tenantId, created_at: { lt: notificationCutoff } },
      }),
      this.prisma.userSession.count({
        where: {
          tenant_id: tenantId,
          OR: [{ revoked_at: { not: null } }, { expires_at: { lt: now } }],
          created_at: { lt: sessionCutoff },
        },
      }),
    ]);

    return {
      auditLogRetentionDays: tenant.audit_log_retention_days,
      notificationLogRetentionDays: tenant.notification_log_retention_days,
      sessionRetentionDays: tenant.session_retention_days,
      inactiveCustomerRetentionDays: tenant.inactive_customer_retention_days,
      lastRetentionCleanupAt: tenant.last_retention_cleanup_at,
      stats: {
        totalAuditLogs,
        totalNotificationLogs,
        purgableNotificationLogs,
        purgableSessions,
      },
    };
  }

  async updateRetentionSettings(
    tenantId: string,
    userId: string,
    dto: UpdateRetentionSettingsInput,
  ) {
    const existing = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        ...(dto.auditLogRetentionDays !== undefined
          ? { audit_log_retention_days: dto.auditLogRetentionDays }
          : {}),
        ...(dto.notificationLogRetentionDays !== undefined
          ? { notification_log_retention_days: dto.notificationLogRetentionDays }
          : {}),
        ...(dto.sessionRetentionDays !== undefined
          ? { session_retention_days: dto.sessionRetentionDays }
          : {}),
        ...(dto.inactiveCustomerRetentionDays !== undefined
          ? { inactive_customer_retention_days: dto.inactiveCustomerRetentionDays }
          : {}),
      },
    });

    const oldValues = {
      auditLogRetentionDays: existing.audit_log_retention_days,
      notificationLogRetentionDays: existing.notification_log_retention_days,
      sessionRetentionDays: existing.session_retention_days,
      inactiveCustomerRetentionDays: existing.inactive_customer_retention_days,
    };
    const newValues = {
      auditLogRetentionDays: updated.audit_log_retention_days,
      notificationLogRetentionDays: updated.notification_log_retention_days,
      sessionRetentionDays: updated.session_retention_days,
      inactiveCustomerRetentionDays: updated.inactive_customer_retention_days,
    };

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'UPDATE_RETENTION_SETTINGS',
        entity_type: 'Tenant',
        entity_id: tenantId,
        old_values: oldValues,
        new_values: newValues,
        field_diffs: computeAuditDiffs(oldValues, newValues) as unknown as Prisma.InputJsonValue,
      },
    });

    return this.getRetentionSettings(tenantId);
  }

  async runRetentionCleanup(tenantId: string, userId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    const now = new Date();
    const notificationCutoff = new Date(
      now.getTime() - tenant.notification_log_retention_days * 24 * 60 * 60 * 1000,
    );
    const sessionCutoff = new Date(
      now.getTime() - tenant.session_retention_days * 24 * 60 * 60 * 1000,
    );

    const counts = await this.prisma.$transaction(async (tx) => {
      const deletedNotifications = await tx.notificationLog.deleteMany({
        where: { tenant_id: tenantId, created_at: { lt: notificationCutoff } },
      });
      const deletedApprovalNotifs = await tx.approvalNotification.deleteMany({
        where: { tenant_id: tenantId, is_read: true, created_at: { lt: notificationCutoff } },
      });
      const deletedChallenges = await tx.twoFactorChallenge.deleteMany({
        where: {
          tenant_id: tenantId,
          OR: [{ used_at: { not: null } }, { expires_at: { lt: now } }],
          created_at: { lt: sessionCutoff },
        },
      });
      const deletedTokens = await tx.refreshToken.deleteMany({
        where: {
          tenant_id: tenantId,
          OR: [{ revoked: true }, { expires_at: { lt: now } }],
          created_at: { lt: sessionCutoff },
        },
      });
      const deletedSessions = await tx.userSession.deleteMany({
        where: {
          tenant_id: tenantId,
          OR: [{ revoked_at: { not: null } }, { expires_at: { lt: now } }],
          created_at: { lt: sessionCutoff },
        },
      });

      await tx.tenant.update({
        where: { id: tenantId },
        data: { last_retention_cleanup_at: now },
      });

      const deletedCounts = {
        notificationLogs: deletedNotifications.count,
        approvalNotifications: deletedApprovalNotifs.count,
        twoFactorChallenges: deletedChallenges.count,
        refreshTokens: deletedTokens.count,
        userSessions: deletedSessions.count,
      };

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'RETENTION_CLEANUP_RUN',
          entity_type: 'Tenant',
          entity_id: tenantId,
          new_values: deletedCounts,
        },
      });

      return deletedCounts;
    });

    return {
      executedAt: now,
      deletedCounts: counts,
    };
  }

  async listDeletionRequests(tenantId: string) {
    const requests = await this.prisma.tenantDeletionRequest.findMany({
      where: { tenant_id: tenantId },
      include: {
        requester: { select: { id: true, name: true, email: true, role: true } },
      },
      orderBy: { created_at: 'desc' },
    });

    return requests.map((r) => this.serializeDeletionRequest(r));
  }

  private serializeDeletionRequest(r: any) {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      requestedBy: r.requested_by,
      requester: r.requester ?? null,
      status: r.status,
      reason: r.reason,
      gracePeriodDays: r.grace_period_days,
      scheduledFor: r.scheduled_for,
      exportGeneratedAt: r.export_generated_at,
      cancelledBy: r.cancelled_by,
      cancelledAt: r.cancelled_at,
      cancellationReason: r.cancellation_reason,
      completedBy: r.completed_by,
      completedAt: r.completed_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  async createDeletionRequest(
    tenantId: string,
    userId: string,
    dto: CreateTenantDeletionRequestInput,
  ) {
    const [tenant, user, activeExisting] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId } }),
      this.prisma.user.findFirst({ where: { id: userId, tenant_id: tenantId } }),
      this.prisma.tenantDeletionRequest.findFirst({
        where: {
          tenant_id: tenantId,
          status: { in: [TenantDeletionStatus.PENDING, TenantDeletionStatus.SCHEDULED] },
        },
      }),
    ]);

    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }
    if (!user || user.role !== Role.OWNER) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'Only a shop Owner can request tenant deletion',
      });
    }
    if (activeExisting) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'An active deletion request is already scheduled for this shop',
      });
    }

    const expectedPhrase = `DELETE ${tenant.slug}`;
    if (dto.confirmationPhrase.trim() !== expectedPhrase) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Confirmation phrase must exactly match "${expectedPhrase}"`,
      });
    }

    if (user.totp_enabled && user.totp_secret_encrypted) {
      if (!dto.totpCode) {
        throw new UnauthorizedException({
          code: ApiErrorCode.UNAUTHORIZED,
          message: '2FA verification code is required to request tenant deletion',
        });
      }
      const secret = this.totpService.decryptSecret(user.totp_secret_encrypted);
      if (!this.totpService.verifyTotpCode(secret, dto.totpCode)) {
        throw new UnauthorizedException({
          code: ApiErrorCode.UNAUTHORIZED,
          message: 'Invalid 2FA verification code',
        });
      }
    }

    const now = new Date();
    const scheduledFor = new Date(now.getTime() + dto.gracePeriodDays * 24 * 60 * 60 * 1000);

    const created = await this.prisma.$transaction(async (tx) => {
      const req = await tx.tenantDeletionRequest.create({
        data: {
          tenant_id: tenantId,
          requested_by: userId,
          status: TenantDeletionStatus.SCHEDULED,
          reason: dto.reason,
          confirmation_phrase: dto.confirmationPhrase.trim(),
          grace_period_days: dto.gracePeriodDays,
          scheduled_for: scheduledFor,
        },
        include: {
          requester: { select: { id: true, name: true, email: true, role: true } },
        },
      });

      const newValues = {
        status: req.status,
        reason: req.reason,
        gracePeriodDays: req.grace_period_days,
        scheduledFor: req.scheduled_for.toISOString(),
      };
      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'TENANT_DELETION_REQUESTED',
          entity_type: 'TenantDeletionRequest',
          entity_id: req.id,
          new_values: newValues,
          field_diffs: computeAuditDiffs(null, newValues) as unknown as Prisma.InputJsonValue,
        },
      });

      return req;
    });

    return this.serializeDeletionRequest(created);
  }

  async cancelDeletionRequest(
    tenantId: string,
    userId: string,
    requestId: string,
    dto: CancelTenantDeletionRequestInput,
  ) {
    const existing = await this.prisma.tenantDeletionRequest.findFirst({
      where: { id: requestId, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Deletion request not found',
      });
    }
    if (
      existing.status !== TenantDeletionStatus.PENDING &&
      existing.status !== TenantDeletionStatus.SCHEDULED
    ) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Cannot cancel deletion request in status ${existing.status}`,
      });
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const req = await tx.tenantDeletionRequest.update({
        where: { id: requestId },
        data: {
          status: TenantDeletionStatus.CANCELLED,
          cancelled_by: userId,
          cancelled_at: now,
          cancellation_reason: dto.reason ?? null,
        },
        include: {
          requester: { select: { id: true, name: true, email: true, role: true } },
        },
      });

      const oldValues = { status: existing.status };
      const newValues = {
        status: req.status,
        cancellationReason: dto.reason ?? null,
      };
      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'TENANT_DELETION_CANCELLED',
          entity_type: 'TenantDeletionRequest',
          entity_id: req.id,
          old_values: oldValues,
          new_values: newValues,
          field_diffs: computeAuditDiffs(oldValues, newValues) as unknown as Prisma.InputJsonValue,
        },
      });

      return req;
    });

    return this.serializeDeletionRequest(updated);
  }

  async exportTenantBackupZip(
    tenantId: string,
    userId: string,
    options: { bypassPlanGate?: boolean } = {},
  ) {
    if (!options.bypassPlanGate) {
      await this.planLimits.assertFeatureEnabled(
        tenantId,
        'backupExport',
        'Tenant data backup export',
      );
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { plan: true },
    });

    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    const [
      branches,
      users,
      categories,
      brands,
      units,
      unitConversions,
      products,
      stockLevels,
      stockMovements,
      suppliers,
      purchaseInvoices,
      supplierLedger,
      customers,
      customerLedger,
      shifts,
      sales,
      saleItems,
      salePayments,
      saleReturns,
      moneyAccounts,
      accountTransactions,
      expenseCategories,
      expenses,
      auditLogs,
      approvalRules,
      approvalRequests,
      deletionRequests,
    ] = await Promise.all([
      this.prisma.branch.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.user.findMany({
        where: { tenant_id: tenantId },
        select: {
          id: true,
          tenant_id: true,
          email: true,
          phone: true,
          name: true,
          role: true,
          status: true,
          totp_enabled: true,
          created_at: true,
          updated_at: true,
        },
      }),
      this.prisma.category.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.brand.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.unit.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.unitConversion.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.product.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.stockLevel.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.stockMovement.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.supplier.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.purchaseInvoice.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.supplierLedger.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.customer.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.customerLedger.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.shift.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.sale.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.saleItem.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.salePayment.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.saleReturn.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.moneyAccount.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.accountTransaction.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.expenseCategory.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.expense.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.auditLog.findMany({
        where: { tenant_id: tenantId },
        orderBy: { created_at: 'desc' },
        take: 5000,
      }),
      this.prisma.approvalRule.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.approvalRequest.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.tenantDeletionRequest.findMany({ where: { tenant_id: tenantId } }),
    ]);

    const manifest = {
      exportedAt: new Date().toISOString(),
      formatVersion: '1.1',
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        currency: tenant.currency,
        planCode: tenant.plan?.code ?? null,
        retentionPolicy: {
          auditLogRetentionDays: tenant.audit_log_retention_days,
          notificationLogRetentionDays: tenant.notification_log_retention_days,
          sessionRetentionDays: tenant.session_retention_days,
          inactiveCustomerRetentionDays: tenant.inactive_customer_retention_days,
        },
      },
      counts: {
        branches: branches.length,
        users: users.length,
        categories: categories.length,
        brands: brands.length,
        units: units.length,
        products: products.length,
        stockLevels: stockLevels.length,
        stockMovements: stockMovements.length,
        suppliers: suppliers.length,
        purchaseInvoices: purchaseInvoices.length,
        customers: customers.length,
        sales: sales.length,
        moneyAccounts: moneyAccounts.length,
        expenses: expenses.length,
        auditLogs: auditLogs.length,
        approvalRules: approvalRules.length,
        approvalRequests: approvalRequests.length,
      },
    };

    const zip = new JSZip();
    zip.file('manifest.json', toJsonString(manifest));
    zip.file('tenant.json', toJsonString(tenant));
    zip.file('branches.json', toJsonString(branches));
    zip.file('users.json', toJsonString(users));
    zip.file('categories.json', toJsonString(categories));
    zip.file('brands.json', toJsonString(brands));
    zip.file('units.json', toJsonString(units));
    zip.file('unit_conversions.json', toJsonString(unitConversions));
    zip.file('products.json', toJsonString(products));
    zip.file('stock_levels.json', toJsonString(stockLevels));
    zip.file('stock_movements.json', toJsonString(stockMovements));
    zip.file('suppliers.json', toJsonString(suppliers));
    zip.file('purchase_invoices.json', toJsonString(purchaseInvoices));
    zip.file('supplier_ledger.json', toJsonString(supplierLedger));
    zip.file('customers.json', toJsonString(customers));
    zip.file('customer_ledger.json', toJsonString(customerLedger));
    zip.file('shifts.json', toJsonString(shifts));
    zip.file('sales.json', toJsonString(sales));
    zip.file('sale_items.json', toJsonString(saleItems));
    zip.file('sale_payments.json', toJsonString(salePayments));
    zip.file('sale_returns.json', toJsonString(saleReturns));
    zip.file('money_accounts.json', toJsonString(moneyAccounts));
    zip.file('account_transactions.json', toJsonString(accountTransactions));
    zip.file('expense_categories.json', toJsonString(expenseCategories));
    zip.file('expenses.json', toJsonString(expenses));
    zip.file('audit_logs.json', toJsonString(auditLogs));
    zip.file('approval_rules.json', toJsonString(approvalRules));
    zip.file('approval_requests.json', toJsonString(approvalRequests));
    zip.file('deletion_requests.json', toJsonString(deletionRequests));

    const buffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });

    const dateStamp = new Date().toISOString().slice(0, 10);
    const fileName = `dokandesk-backup-${tenant.slug}-${dateStamp}.zip`;
    const now = new Date();

    await this.prisma.tenantDeletionRequest.updateMany({
      where: {
        tenant_id: tenantId,
        status: { in: [TenantDeletionStatus.PENDING, TenantDeletionStatus.SCHEDULED] },
      },
      data: { export_generated_at: now },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: options.bypassPlanGate ? 'EXPORT_TENANT_DATA_PORTABILITY' : 'EXPORT_TENANT_BACKUP',
        entity_type: 'Tenant',
        entity_id: tenantId,
        new_values: {
          fileName,
          counts: manifest.counts,
        },
      },
    });

    return {
      fileName,
      buffer,
      manifest,
    };
  }
}
