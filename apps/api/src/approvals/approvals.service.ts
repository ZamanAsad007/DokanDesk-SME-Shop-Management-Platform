import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ApprovalActionType as PrismaApprovalActionType,
  ApprovalRequestStatus as PrismaApprovalRequestStatus,
  ApprovalThresholdOperator as PrismaApprovalThresholdOperator,
  Prisma,
  StockMovementType,
} from '@prisma/client';
import {
  ApiErrorCode,
  ApprovalActionType,
  Permission,
  Role,
  computeAuditDiffs,
  hasPermission,
  type ApprovalRequestsQueryInput,
  type CreateApprovalRequestInput,
  type CreateApprovalRuleInput,
  type ReviewApprovalRequestInput,
  type UpdateApprovalRuleInput,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ApprovalsCoreService } from './approvals-core.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { SalesService } from '../sales/sales.service.js';

@Injectable()
export class ApprovalsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsCoreService) private readonly core: ApprovalsCoreService,
    @Inject(InventoryService) private readonly inventoryService: InventoryService,
    @Inject(AccountsService) private readonly accountsService: AccountsService,
    @Inject(CatalogService) private readonly catalogService: CatalogService,
    @Inject(SalesService) private readonly salesService: SalesService,
  ) {}

  private serializeRule(rule: any) {
    return {
      id: rule.id,
      tenantId: rule.tenant_id,
      name: rule.name,
      actionType: rule.action_type,
      isEnabled: rule.is_enabled,
      thresholdValue: Number(rule.threshold_value),
      thresholdOperator: rule.threshold_operator,
      approverRoles: Array.isArray(rule.approver_roles)
        ? rule.approver_roles
        : [Role.OWNER, Role.MANAGER, Role.ACCOUNTANT],
      description: rule.description,
      createdBy: rule.created_by,
      createdAt: rule.created_at,
      updatedAt: rule.updated_at,
    };
  }

  // ================= APPROVAL RULES =================

  async listRules(tenantId: string) {
    const rules = await this.prisma.approvalRule.findMany({
      where: { tenant_id: tenantId },
      orderBy: [{ action_type: 'asc' }, { threshold_value: 'asc' }, { created_at: 'desc' }],
    });
    return rules.map((r) => this.serializeRule(r));
  }

  async createRule(tenantId: string, userId: string, dto: CreateApprovalRuleInput) {
    const created = await this.prisma.$transaction(async (tx) => {
      const rule = await tx.approvalRule.create({
        data: {
          tenant_id: tenantId,
          name: dto.name,
          action_type: dto.actionType as PrismaApprovalActionType,
          is_enabled: dto.isEnabled,
          threshold_value: new Prisma.Decimal(dto.thresholdValue),
          threshold_operator: dto.thresholdOperator as PrismaApprovalThresholdOperator,
          approver_roles: dto.approverRoles as Prisma.InputJsonValue,
          description: dto.description ?? null,
          created_by: userId,
        },
      });

      const newValues = {
        name: rule.name,
        actionType: rule.action_type,
        isEnabled: rule.is_enabled,
        thresholdValue: Number(rule.threshold_value),
        thresholdOperator: rule.threshold_operator,
        approverRoles: dto.approverRoles,
      };

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'APPROVAL_RULE_CREATED',
          entity_type: 'ApprovalRule',
          entity_id: rule.id,
          new_values: newValues,
          field_diffs: computeAuditDiffs(null, newValues) as unknown as Prisma.InputJsonValue,
        },
      });

      return rule;
    });

    return this.serializeRule(created);
  }

  async updateRule(tenantId: string, userId: string, ruleId: string, dto: UpdateApprovalRuleInput) {
    const existing = await this.prisma.approvalRule.findFirst({
      where: { id: ruleId, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Approval rule not found',
      });
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const rule = await tx.approvalRule.update({
        where: { id: ruleId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.isEnabled !== undefined ? { is_enabled: dto.isEnabled } : {}),
          ...(dto.thresholdValue !== undefined
            ? { threshold_value: new Prisma.Decimal(dto.thresholdValue) }
            : {}),
          ...(dto.thresholdOperator !== undefined
            ? { threshold_operator: dto.thresholdOperator as PrismaApprovalThresholdOperator }
            : {}),
          ...(dto.approverRoles !== undefined
            ? { approver_roles: dto.approverRoles as Prisma.InputJsonValue }
            : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
        },
      });

      const oldValues = {
        name: existing.name,
        isEnabled: existing.is_enabled,
        thresholdValue: Number(existing.threshold_value),
        thresholdOperator: existing.threshold_operator,
        approverRoles: existing.approver_roles,
        description: existing.description,
      };
      const newValues = {
        name: rule.name,
        isEnabled: rule.is_enabled,
        thresholdValue: Number(rule.threshold_value),
        thresholdOperator: rule.threshold_operator,
        approverRoles: rule.approver_roles,
        description: rule.description,
      };

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'APPROVAL_RULE_UPDATED',
          entity_type: 'ApprovalRule',
          entity_id: rule.id,
          old_values: oldValues as Prisma.InputJsonValue,
          new_values: newValues as Prisma.InputJsonValue,
          field_diffs: computeAuditDiffs(oldValues, newValues) as unknown as Prisma.InputJsonValue,
        },
      });

      return rule;
    });

    return this.serializeRule(updated);
  }

  async deleteRule(tenantId: string, userId: string, ruleId: string) {
    const existing = await this.prisma.approvalRule.findFirst({
      where: { id: ruleId, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Approval rule not found',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.approvalRule.delete({ where: { id: ruleId } });
      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'APPROVAL_RULE_DELETED',
          entity_type: 'ApprovalRule',
          entity_id: ruleId,
          old_values: {
            name: existing.name,
            actionType: existing.action_type,
            thresholdValue: Number(existing.threshold_value),
          },
        },
      });
    });

    return { deleted: true, id: ruleId };
  }

  // ================= APPROVAL REQUESTS & INBOX =================

  async listRequests(
    tenantId: string,
    user: AuthTokenPayload,
    query: ApprovalRequestsQueryInput,
  ) {
    const canViewAll = hasPermission(user.role as Role, Permission.APPROVALS_VIEW);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.ApprovalRequestWhereInput = {
      tenant_id: tenantId,
      ...(query.status ? { status: query.status as PrismaApprovalRequestStatus } : {}),
      ...(query.actionType ? { action_type: query.actionType as PrismaApprovalActionType } : {}),
      ...(!canViewAll || query.mine ? { requested_by: user.sub } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.approvalRequest.findMany({
        where,
        include: {
          requester: { select: { id: true, name: true, email: true, role: true } },
          reviewer: { select: { id: true, name: true, email: true, role: true } },
          rule: { select: { id: true, name: true, threshold_value: true, threshold_operator: true } },
        },
        orderBy: [{ status: 'asc' }, { created_at: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.approvalRequest.count({ where }),
    ]);

    return {
      items: items.map((r) => this.core.serializeRequest(r)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getRequestById(tenantId: string, user: AuthTokenPayload, requestId: string) {
    const req = await this.prisma.approvalRequest.findFirst({
      where: { id: requestId, tenant_id: tenantId },
      include: {
        requester: { select: { id: true, name: true, email: true, role: true } },
        reviewer: { select: { id: true, name: true, email: true, role: true } },
        rule: { select: { id: true, name: true, threshold_value: true, threshold_operator: true } },
      },
    });
    if (!req) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Approval request not found',
      });
    }

    const canViewAll = hasPermission(user.role as Role, Permission.APPROVALS_VIEW);
    if (!canViewAll && req.requested_by !== user.sub) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'You do not have permission to view this approval request',
      });
    }

    return this.core.serializeRequest(req);
  }

  async submitRequest(
    tenantId: string,
    user: AuthTokenPayload,
    dto: CreateApprovalRequestInput,
  ) {
    const rule = await this.core.findMatchingRule(tenantId, dto.actionType, dto.metricValue);
    const entityTypeDefault =
      dto.entityType ??
      (dto.actionType === ApprovalActionType.STOCK_ADJUSTMENT
        ? 'Product'
        : dto.actionType === ApprovalActionType.EXPENSE
          ? 'Expense'
          : dto.actionType === ApprovalActionType.PRICE_CHANGE
            ? 'Product'
            : 'Sale');

    return this.core.createPendingRequest({
      tenantId,
      rule,
      branchId: dto.branchId ?? null,
      actionType: dto.actionType,
      entityType: entityTypeDefault,
      entityId: dto.entityId ?? null,
      title: dto.title,
      reason: dto.reason ?? null,
      metricValue: dto.metricValue,
      payload: dto.payload,
      requestedBy: user.sub,
    });
  }

  async approveRequest(
    tenantId: string,
    reviewer: AuthTokenPayload,
    requestId: string,
    dto: ReviewApprovalRequestInput,
  ) {
    const postCommitLowStockAlerts: Array<{
      branchId: string;
      productId: string;
      productName: string;
      sku: string;
      previousQuantity: number;
      currentQuantity: number;
      reorderPoint: number;
      quantityDelta: number;
      movementType: StockMovementType;
    }> = [];

    const outcome = await this.prisma.$transaction(
      async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM approval_requests
          WHERE id = ${requestId}::uuid AND tenant_id = ${tenantId}::uuid
          FOR UPDATE
        `;
        if (!locked) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Approval request not found',
          });
        }

        const req = await tx.approvalRequest.findFirst({
          where: { id: requestId, tenant_id: tenantId },
          include: {
            requester: { select: { id: true, name: true, email: true, role: true } },
            reviewer: { select: { id: true, name: true, email: true, role: true } },
            rule: true,
          },
        });

        if (!req) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Approval request not found',
          });
        }

        // Maker-checker invariant: requester cannot self-approve
        if (req.requested_by === reviewer.sub) {
          throw new ForbiddenException({
            code: ApiErrorCode.FORBIDDEN,
            message: 'Requesters cannot self-approve their own approval request',
          });
        }

        // Idempotent no-op if already approved (double-approve is a no-op)
        if (req.status === PrismaApprovalRequestStatus.APPROVED) {
          return {
            request: this.core.serializeRequest(req),
            alreadyProcessed: true,
            executed: false,
          };
        }

        if (req.status !== PrismaApprovalRequestStatus.PENDING) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Cannot approve request in status ${req.status}`,
          });
        }

        if (req.rule && Array.isArray(req.rule.approver_roles) && req.rule.approver_roles.length > 0) {
          const allowedRoles = req.rule.approver_roles as string[];
          if (!allowedRoles.includes(reviewer.role)) {
            throw new ForbiddenException({
              code: ApiErrorCode.FORBIDDEN,
              message: `Role ${reviewer.role} is not authorized to approve this rule`,
            });
          }
        }

        const payload = (req.payload ?? {}) as Record<string, any>;
        let executionResult: Record<string, unknown> = {};

        switch (req.action_type) {
          case PrismaApprovalActionType.STOCK_ADJUSTMENT: {
            const adjDto = payload.dto ?? payload;
            const adjOut = await this.inventoryService.executeApprovedAdjustmentInTx(
              tx,
              tenantId,
              req.requested_by,
              reviewer.sub,
              adjDto,
            );
            executionResult = {
              adjustmentId: adjOut.adjustment.id,
              movementId: adjOut.result.movement.id,
              newQuantity: adjOut.result.newQty,
            };
            postCommitLowStockAlerts.push({
              branchId: adjDto.branchId,
              productId: adjDto.productId,
              productName: adjOut.result.product.name,
              sku: adjOut.result.product.sku,
              previousQuantity: adjOut.result.currentQty,
              currentQuantity: adjOut.result.newQty,
              reorderPoint: Number(adjOut.result.stockLevel.reorder_point),
              quantityDelta: adjDto.quantityDelta,
              movementType: StockMovementType.ADJUSTMENT,
            });
            break;
          }

          case PrismaApprovalActionType.EXPENSE: {
            const expDto = payload.dto ?? payload;
            const expense = await this.accountsService.executeApprovedExpenseInTx(
              tx,
              tenantId,
              req.requested_by,
              expDto,
            );
            executionResult = {
              expenseId: expense.id,
              expenseNumber: expense.expense_number,
              amountPaisa: Number(expense.amount_paisa),
            };
            break;
          }

          case PrismaApprovalActionType.PRICE_CHANGE: {
            const productId = payload.productId ?? req.entity_id;
            const updateDto = payload.dto ?? payload;
            if (!productId) {
              throw new BadRequestException({
                code: ApiErrorCode.BAD_REQUEST,
                message: 'Product ID missing from price change approval payload',
              });
            }
            const updatedProduct = await this.catalogService.executeApprovedPriceChangeInTx(
              tx,
              tenantId,
              req.requested_by,
              productId,
              updateDto,
            );
            executionResult = {
              productId: updatedProduct.id,
              costPricePaisa: Number(updatedProduct.cost_price),
              sellingPricePaisa: Number(updatedProduct.selling_price),
              mrpPaisa: updatedProduct.mrp ? Number(updatedProduct.mrp) : null,
            };
            break;
          }

          case PrismaApprovalActionType.DISCOUNT_OVERRIDE: {
            if (payload.dto && Array.isArray(payload.dto.items)) {
              const requesterUser: AuthTokenPayload = payload.requesterUser ?? {
                sub: req.requested_by,
                tenantId,
                role: req.requester?.role ?? Role.CASHIER,
                email: req.requester?.email ?? '',
                name: req.requester?.name ?? 'Staff',
                branchId: req.branch_id ?? undefined,
              };
              const saleOut = await this.salesService.executeApprovedCheckoutInTx(
                tx,
                tenantId,
                requesterUser,
                payload.dto,
                payload.idempotencyKey ?? null,
                reviewer.sub,
              );
              for (const alert of saleOut.lowStockAlerts) {
                postCommitLowStockAlerts.push({
                  ...alert,
                  movementType: StockMovementType.SALE,
                });
              }
              executionResult = {
                saleId: saleOut.sale.id,
                invoiceNumber: saleOut.sale.invoice_number,
                totalPaisa: Number(saleOut.sale.total_paisa),
                discountPaisa: Number(saleOut.sale.discount_paisa),
              };
            } else {
              executionResult = {
                approvedDiscountPercent: Number(req.metric_value),
                approvedBy: reviewer.sub,
              };
            }
            break;
          }
        }

        const now = new Date();
        const updatedReq = await tx.approvalRequest.update({
          where: { id: req.id },
          data: {
            status: PrismaApprovalRequestStatus.APPROVED,
            reviewed_by: reviewer.sub,
            reviewed_at: now,
            review_note: dto.note ?? null,
            executed_at: now,
            execution_result: executionResult as Prisma.InputJsonValue,
          },
          include: {
            requester: { select: { id: true, name: true, email: true, role: true } },
            reviewer: { select: { id: true, name: true, email: true, role: true } },
            rule: {
              select: { id: true, name: true, threshold_value: true, threshold_operator: true },
            },
          },
        });

        await tx.approvalNotification.updateMany({
          where: {
            tenant_id: tenantId,
            approval_request_id: req.id,
            type: 'APPROVAL_REQUESTED',
            is_read: false,
          },
          data: { is_read: true, read_at: now },
        });

        await tx.approvalNotification.create({
          data: {
            tenant_id: tenantId,
            user_id: req.requested_by,
            approval_request_id: req.id,
            type: 'APPROVAL_APPROVED',
            title: `Approved: ${req.title}`,
            message: `${reviewer.name} approved your request${dto.note ? ` (${dto.note})` : ''}.`,
          },
        });

        const oldValues = { status: req.status };
        const newValues = {
          status: updatedReq.status,
          reviewedBy: reviewer.sub,
          reviewNote: dto.note ?? null,
          executionResult,
        };

        await tx.auditLog.create({
          data: {
            tenant_id: tenantId,
            user_id: reviewer.sub,
            action: 'APPROVAL_REQUEST_APPROVED',
            entity_type: 'ApprovalRequest',
            entity_id: req.id,
            old_values: oldValues,
            new_values: newValues as Prisma.InputJsonValue,
            field_diffs: computeAuditDiffs(oldValues, newValues) as unknown as Prisma.InputJsonValue,
          },
        });

        return {
          request: this.core.serializeRequest(updatedReq),
          alreadyProcessed: false,
          executed: true,
        };
      },
      { timeout: 30000, maxWait: 30000 },
    );

    for (const alert of postCommitLowStockAlerts) {
      await this.inventoryService.emitLowStockIfTriggered({
        tenantId,
        ...alert,
      });
    }

    return outcome;
  }

  async rejectRequest(
    tenantId: string,
    reviewer: AuthTokenPayload,
    requestId: string,
    dto: ReviewApprovalRequestInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM approval_requests
        WHERE id = ${requestId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!locked) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Approval request not found',
        });
      }

      const req = await tx.approvalRequest.findFirst({
        where: { id: requestId, tenant_id: tenantId },
      });
      if (!req) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Approval request not found',
        });
      }

      if (req.requested_by === reviewer.sub) {
        throw new ForbiddenException({
          code: ApiErrorCode.FORBIDDEN,
          message: 'Requesters cannot review their own request; use cancel instead',
        });
      }

      if (req.status !== PrismaApprovalRequestStatus.PENDING) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot reject request in status ${req.status}`,
        });
      }

      const now = new Date();
      const updated = await tx.approvalRequest.update({
        where: { id: req.id },
        data: {
          status: PrismaApprovalRequestStatus.REJECTED,
          reviewed_by: reviewer.sub,
          reviewed_at: now,
          review_note: dto.note ?? null,
        },
        include: {
          requester: { select: { id: true, name: true, email: true, role: true } },
          reviewer: { select: { id: true, name: true, email: true, role: true } },
          rule: { select: { id: true, name: true, threshold_value: true, threshold_operator: true } },
        },
      });

      await tx.approvalNotification.updateMany({
        where: {
          tenant_id: tenantId,
          approval_request_id: req.id,
          type: 'APPROVAL_REQUESTED',
          is_read: false,
        },
        data: { is_read: true, read_at: now },
      });

      await tx.approvalNotification.create({
        data: {
          tenant_id: tenantId,
          user_id: req.requested_by,
          approval_request_id: req.id,
          type: 'APPROVAL_REJECTED',
          title: `Rejected: ${req.title}`,
          message: `${reviewer.name} rejected your request${dto.note ? `: ${dto.note}` : '.'}`,
        },
      });

      const oldValues = { status: req.status };
      const newValues = {
        status: updated.status,
        reviewedBy: reviewer.sub,
        reviewNote: dto.note ?? null,
      };
      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: reviewer.sub,
          action: 'APPROVAL_REQUEST_REJECTED',
          entity_type: 'ApprovalRequest',
          entity_id: req.id,
          old_values: oldValues,
          new_values: newValues,
          field_diffs: computeAuditDiffs(oldValues, newValues) as unknown as Prisma.InputJsonValue,
        },
      });

      return this.core.serializeRequest(updated);
    });
  }

  async cancelRequest(tenantId: string, user: AuthTokenPayload, requestId: string) {
    return this.prisma.$transaction(async (tx) => {
      const req = await tx.approvalRequest.findFirst({
        where: { id: requestId, tenant_id: tenantId },
      });
      if (!req) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Approval request not found',
        });
      }
      if (req.requested_by !== user.sub) {
        throw new ForbiddenException({
          code: ApiErrorCode.FORBIDDEN,
          message: 'Only the requester can cancel a pending approval request',
        });
      }
      if (req.status !== PrismaApprovalRequestStatus.PENDING) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot cancel request in status ${req.status}`,
        });
      }

      const now = new Date();
      const updated = await tx.approvalRequest.update({
        where: { id: req.id },
        data: { status: PrismaApprovalRequestStatus.CANCELLED },
        include: {
          requester: { select: { id: true, name: true, email: true, role: true } },
          reviewer: { select: { id: true, name: true, email: true, role: true } },
          rule: { select: { id: true, name: true, threshold_value: true, threshold_operator: true } },
        },
      });

      await tx.approvalNotification.updateMany({
        where: {
          tenant_id: tenantId,
          approval_request_id: req.id,
          is_read: false,
        },
        data: { is_read: true, read_at: now },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.sub,
          action: 'APPROVAL_REQUEST_CANCELLED',
          entity_type: 'ApprovalRequest',
          entity_id: req.id,
          old_values: { status: req.status },
          new_values: { status: updated.status },
          field_diffs: computeAuditDiffs(
            { status: req.status },
            { status: updated.status },
          ) as unknown as Prisma.InputJsonValue,
        },
      });

      return this.core.serializeRequest(updated);
    });
  }

  // ================= INBOX NOTIFICATIONS =================

  async listNotifications(tenantId: string, userId: string, unreadOnly = false) {
    const [items, unreadCount] = await Promise.all([
      this.prisma.approvalNotification.findMany({
        where: {
          tenant_id: tenantId,
          user_id: userId,
          ...(unreadOnly ? { is_read: false } : {}),
        },
        include: {
          approval_request: {
            select: {
              id: true,
              action_type: true,
              status: true,
              title: true,
              metric_value: true,
            },
          },
        },
        orderBy: { created_at: 'desc' },
        take: 50,
      }),
      this.prisma.approvalNotification.count({
        where: { tenant_id: tenantId, user_id: userId, is_read: false },
      }),
    ]);

    return {
      items: items.map((n) => ({
        id: n.id,
        approvalRequestId: n.approval_request_id,
        type: n.type,
        title: n.title,
        message: n.message,
        isRead: n.is_read,
        readAt: n.read_at,
        createdAt: n.created_at,
        approvalRequest: n.approval_request
          ? {
              id: n.approval_request.id,
              actionType: n.approval_request.action_type,
              status: n.approval_request.status,
              title: n.approval_request.title,
              metricValue: Number(n.approval_request.metric_value),
            }
          : null,
      })),
      unreadCount,
    };
  }

  async markNotificationRead(tenantId: string, userId: string, notificationId: string) {
    const existing = await this.prisma.approvalNotification.findFirst({
      where: { id: notificationId, tenant_id: tenantId, user_id: userId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Notification not found',
      });
    }

    const updated = await this.prisma.approvalNotification.update({
      where: { id: notificationId },
      data: { is_read: true, read_at: existing.read_at ?? new Date() },
    });

    return { id: updated.id, isRead: updated.is_read, readAt: updated.read_at };
  }

  async markAllNotificationsRead(tenantId: string, userId: string) {
    const res = await this.prisma.approvalNotification.updateMany({
      where: { tenant_id: tenantId, user_id: userId, is_read: false },
      data: { is_read: true, read_at: new Date() },
    });
    return { updatedCount: res.count };
  }
}
