import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ApiErrorCode,
  DEFAULT_PLAN_FEATURES,
  TenantDeletionStatus,
  planFeaturesSchema,
  type CreatePlanInput,
  type SuperAdminTenantsQueryInput,
  type UpdatePlanInput,
  type UpdateTenantPlanInput,
  type UpdateTenantStatusInput,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';

@Injectable()
export class SuperAdminService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private serializePlan(plan: any) {
    const parsedFeatures = planFeaturesSchema.safeParse(plan.features);
    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      monthlyPricePaisa: Number(plan.monthly_price_paisa),
      maxBranches: plan.max_branches,
      maxUsers: plan.max_users,
      maxProducts: plan.max_products,
      features: parsedFeatures.success ? parsedFeatures.data : DEFAULT_PLAN_FEATURES,
      isActive: plan.is_active,
      tenantCount: plan._count?.tenants ?? undefined,
      createdAt: plan.created_at,
      updatedAt: plan.updated_at,
    };
  }

  async getOverview() {
    const [
      totalTenants,
      activeTenants,
      suspendedTenants,
      totalUsers,
      totalProducts,
      salesAgg,
      plans,
    ] = await Promise.all([
      this.prisma.tenant.count(),
      this.prisma.tenant.count({ where: { status: 'ACTIVE' } }),
      this.prisma.tenant.count({ where: { status: 'SUSPENDED' } }),
      this.prisma.user.count(),
      this.prisma.product.count(),
      this.prisma.sale.aggregate({
        where: { status: { not: 'VOIDED' } },
        _count: { _all: true },
        _sum: { total_paisa: true },
      }),
      this.prisma.plan.findMany({
        include: { _count: { select: { tenants: true } } },
        orderBy: { monthly_price_paisa: 'asc' },
      }),
    ]);

    return {
      totalTenants,
      activeTenants,
      suspendedTenants,
      totalUsers,
      totalProducts,
      totalSalesCount: salesAgg._count._all,
      totalSalesVolumePaisa: Number(salesAgg._sum.total_paisa ?? 0n),
      plans: plans.map((p) => this.serializePlan(p)),
    };
  }

  async listTenants(query: SuperAdminTenantsQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.TenantWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.planId ? { plan_id: query.planId } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [tenants, total] = await Promise.all([
      this.prisma.tenant.findMany({
        where,
        include: {
          plan: true,
          _count: {
            select: {
              branches: true,
              users: true,
              products: true,
              sales: true,
              customers: true,
            },
          },
        },
        orderBy: { created_at: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.tenant.count({ where }),
    ]);

    return {
      items: tenants.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        status: t.status,
        currency: t.currency,
        suspendedAt: t.suspended_at,
        suspensionReason: t.suspension_reason,
        plan: t.plan ? this.serializePlan(t.plan) : null,
        usage: {
          branches: t._count.branches,
          users: t._count.users,
          products: t._count.products,
          sales: t._count.sales,
          customers: t._count.customers,
        },
        createdAt: t.created_at,
        updatedAt: t.updated_at,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getTenantDetail(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: {
        plan: true,
        _count: {
          select: {
            branches: true,
            users: true,
            products: true,
            sales: true,
            customers: true,
            suppliers: true,
          },
        },
      },
    });

    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    const [salesAgg, recentReconciliations, recentAuditLogs] = await Promise.all([
      this.prisma.sale.aggregate({
        where: { tenant_id: tenantId, status: { not: 'VOIDED' } },
        _sum: { total_paisa: true },
      }),
      this.prisma.reconciliationRun.findMany({
        where: { tenant_id: tenantId },
        orderBy: { started_at: 'desc' },
        take: 5,
      }),
      this.prisma.auditLog.findMany({
        where: { tenant_id: tenantId },
        orderBy: { created_at: 'desc' },
        take: 10,
      }),
    ]);

    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      currency: tenant.currency,
      suspendedAt: tenant.suspended_at,
      suspensionReason: tenant.suspension_reason,
      plan: tenant.plan ? this.serializePlan(tenant.plan) : null,
      usage: {
        branches: tenant._count.branches,
        users: tenant._count.users,
        products: tenant._count.products,
        sales: tenant._count.sales,
        customers: tenant._count.customers,
        suppliers: tenant._count.suppliers,
        grossSalesPaisa: Number(salesAgg._sum.total_paisa ?? 0n),
      },
      recentReconciliations,
      recentAuditLogs,
      createdAt: tenant.created_at,
      updatedAt: tenant.updated_at,
    };
  }

  async updateTenantPlan(tenantId: string, dto: UpdateTenantPlanInput, actorEmail: string) {
    const [tenant, plan] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, include: { plan: true } }),
      this.prisma.plan.findUnique({ where: { id: dto.planId } }),
    ]);

    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    if (!plan) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Plan not found',
      });
    }

    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { plan_id: plan.id },
      include: { plan: true },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        action: 'SUPER_ADMIN_UPDATE_PLAN',
        entity_type: 'Tenant',
        entity_id: tenantId,
        old_values: { planCode: tenant.plan?.code ?? null },
        new_values: { planCode: plan.code, updatedBy: actorEmail },
      },
    });

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      status: updated.status,
      plan: updated.plan ? this.serializePlan(updated.plan) : null,
    };
  }

  async updateTenantStatus(tenantId: string, dto: UpdateTenantStatusInput, actorEmail: string) {
    const existing = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    const isSuspending = dto.status === 'SUSPENDED';

    const updated = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.update({
        where: { id: tenantId },
        data: {
          status: dto.status,
          suspended_at: isSuspending ? new Date() : null,
          suspension_reason: isSuspending ? (dto.reason || 'Suspended by platform admin') : null,
        },
      });

      if (isSuspending) {
        await tx.refreshToken.updateMany({
          where: { tenant_id: tenantId, revoked: false },
          data: { revoked: true },
        });
      }

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          action: isSuspending ? 'SUPER_ADMIN_SUSPEND_TENANT' : 'SUPER_ADMIN_ACTIVATE_TENANT',
          entity_type: 'Tenant',
          entity_id: tenantId,
          old_values: { status: existing.status },
          new_values: {
            status: tenant.status,
            reason: tenant.suspension_reason,
            updatedBy: actorEmail,
          },
        },
      });

      return tenant;
    });

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      status: updated.status,
      suspendedAt: updated.suspended_at,
      suspensionReason: updated.suspension_reason,
    };
  }

  async listPlans() {
    const plans = await this.prisma.plan.findMany({
      include: { _count: { select: { tenants: true } } },
      orderBy: { monthly_price_paisa: 'asc' },
    });

    return plans.map((p) => this.serializePlan(p));
  }

  async createPlan(dto: CreatePlanInput) {
    const existing = await this.prisma.plan.findUnique({ where: { code: dto.code } });
    if (existing) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Plan code '${dto.code}' already exists`,
      });
    }

    const created = await this.prisma.plan.create({
      data: {
        code: dto.code,
        name: dto.name,
        description: dto.description,
        monthly_price_paisa: BigInt(dto.monthlyPricePaisa),
        max_branches: dto.maxBranches,
        max_users: dto.maxUsers,
        max_products: dto.maxProducts,
        features: dto.features as Prisma.InputJsonValue,
        is_active: dto.isActive,
      },
      include: { _count: { select: { tenants: true } } },
    });

    return this.serializePlan(created);
  }

  async updatePlan(planId: string, dto: UpdatePlanInput) {
    const existing = await this.prisma.plan.findUnique({ where: { id: planId } });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Plan not found',
      });
    }

    const currentFeatures = planFeaturesSchema.safeParse(existing.features);
    const mergedFeatures = {
      ...(currentFeatures.success ? currentFeatures.data : DEFAULT_PLAN_FEATURES),
      ...(dto.features ?? {}),
    };

    const updated = await this.prisma.plan.update({
      where: { id: planId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.monthlyPricePaisa !== undefined
          ? { monthly_price_paisa: BigInt(dto.monthlyPricePaisa) }
          : {}),
        ...(dto.maxBranches !== undefined ? { max_branches: dto.maxBranches } : {}),
        ...(dto.maxUsers !== undefined ? { max_users: dto.maxUsers } : {}),
        ...(dto.maxProducts !== undefined ? { max_products: dto.maxProducts } : {}),
        ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
        ...(dto.features !== undefined ? { features: mergedFeatures as Prisma.InputJsonValue } : {}),
      },
      include: { _count: { select: { tenants: true } } },
    });

    return this.serializePlan(updated);
  }

  async completeDeletionRequest(tenantId: string, requestId: string, actorEmail: string) {
    const req = await this.prisma.tenantDeletionRequest.findFirst({
      where: { id: requestId, tenant_id: tenantId },
    });
    if (!req) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Deletion request not found',
      });
    }
    if (
      req.status !== TenantDeletionStatus.PENDING &&
      req.status !== TenantDeletionStatus.SCHEDULED
    ) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Deletion request is already in status ${req.status}`,
      });
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const completed = await tx.tenantDeletionRequest.update({
        where: { id: requestId },
        data: {
          status: TenantDeletionStatus.COMPLETED,
          completed_at: now,
        },
      });

      await tx.tenant.update({
        where: { id: tenantId },
        data: {
          status: 'SUSPENDED',
          suspended_at: now,
          suspension_reason: 'Tenant deletion request completed',
        },
      });

      await tx.userSession.updateMany({
        where: { tenant_id: tenantId, revoked_at: null },
        data: { revoked_at: now, revoked_reason: 'TENANT_DELETED' },
      });

      await tx.refreshToken.updateMany({
        where: { tenant_id: tenantId, revoked: false },
        data: { revoked: true },
      });

      await tx.apiKey.updateMany({
        where: { tenant_id: tenantId, revoked_at: null },
        data: { revoked_at: now },
      });

      await tx.webhookEndpoint.updateMany({
        where: { tenant_id: tenantId, is_active: true },
        data: { is_active: false },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          action: 'TENANT_DELETION_COMPLETED',
          entity_type: 'TenantDeletionRequest',
          entity_id: requestId,
          old_values: { status: req.status },
          new_values: { status: completed.status, completedBy: actorEmail },
        },
      });

      return completed;
    });

    return {
      id: updated.id,
      tenantId: updated.tenant_id,
      status: updated.status,
      completedAt: updated.completed_at,
    };
  }
}
