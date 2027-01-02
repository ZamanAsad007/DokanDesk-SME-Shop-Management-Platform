import { Inject, Injectable } from '@nestjs/common';
import {
  ApprovalActionType as PrismaApprovalActionType,
  ApprovalRequestStatus as PrismaApprovalRequestStatus,
  Prisma,
} from '@prisma/client';
import {
  ApprovalActionType,
  ApprovalThresholdOperator,
  Role,
  computeAuditDiffs,
  doesValueTriggerRule,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';

type PrismaLike = PrismaService | Prisma.TransactionClient;

export interface CreatePendingApprovalInput {
  tenantId: string;
  rule?: {
    id: string;
    threshold_value: Prisma.Decimal | number;
    approver_roles: unknown;
  } | null;
  branchId?: string | null;
  actionType: ApprovalActionType;
  entityType: string;
  entityId?: string | null;
  title: string;
  reason?: string | null;
  metricValue: number;
  payload: Record<string, unknown>;
  beforeSnapshot?: Record<string, unknown> | null;
  requestedBy: string;
}

@Injectable()
export class ApprovalsCoreService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findMatchingRule(
    tenantId: string,
    actionType: ApprovalActionType,
    metricValue: number,
    client: PrismaLike = this.prisma,
  ) {
    if (!client.approvalRule?.findMany) {
      return null;
    }

    const rules = await client.approvalRule.findMany({
      where: {
        tenant_id: tenantId,
        action_type: actionType as PrismaApprovalActionType,
        is_enabled: true,
      },
      orderBy: [{ threshold_value: 'asc' }, { created_at: 'asc' }],
    });

    for (const rule of rules) {
      if (
        doesValueTriggerRule(
          metricValue,
          Number(rule.threshold_value),
          rule.threshold_operator as ApprovalThresholdOperator,
        )
      ) {
        return rule;
      }
    }
    return null;
  }

  async createPendingRequest(
    input: CreatePendingApprovalInput,
    client?: Prisma.TransactionClient,
  ) {
    const run = async (tx: Prisma.TransactionClient) => {
      const thresholdValue = input.rule ? Number(input.rule.threshold_value) : 0;

      const created = await tx.approvalRequest.create({
        data: {
          tenant_id: input.tenantId,
          rule_id: input.rule?.id ?? null,
          branch_id: input.branchId ?? null,
          action_type: input.actionType as PrismaApprovalActionType,
          status: PrismaApprovalRequestStatus.PENDING,
          entity_type: input.entityType,
          entity_id: input.entityId ?? null,
          title: input.title,
          reason: input.reason ?? null,
          metric_value: new Prisma.Decimal(input.metricValue),
          threshold_value: new Prisma.Decimal(thresholdValue),
          payload: input.payload as Prisma.InputJsonValue,
          ...(input.beforeSnapshot
            ? { before_snapshot: input.beforeSnapshot as Prisma.InputJsonValue }
            : {}),
          requested_by: input.requestedBy,
        },
        include: {
          requester: { select: { id: true, name: true, email: true, role: true } },
          rule: { select: { id: true, name: true, threshold_value: true, threshold_operator: true } },
        },
      });

      const approverRoles = Array.isArray(input.rule?.approver_roles) &&
        input.rule!.approver_roles.length > 0
        ? (input.rule!.approver_roles as string[])
        : [Role.OWNER, Role.MANAGER, Role.ACCOUNTANT];

      const reviewers = await tx.user.findMany({
        where: {
          tenant_id: input.tenantId,
          status: 'ACTIVE',
          role: { in: approverRoles as any },
          id: { not: input.requestedBy },
        },
        select: { id: true },
      });

      if (reviewers.length > 0) {
        await tx.approvalNotification.createMany({
          data: reviewers.map((rev) => ({
            tenant_id: input.tenantId,
            user_id: rev.id,
            approval_request_id: created.id,
            type: 'APPROVAL_REQUESTED',
            title: `Approval needed: ${input.title}`,
            message: `${created.requester.name} requested ${input.actionType.replace(/_/g, ' ').toLowerCase()} approval (${input.title}).`,
          })),
        });
      }

      const newValues = {
        actionType: created.action_type,
        status: created.status,
        title: created.title,
        metricValue: Number(created.metric_value),
        thresholdValue: Number(created.threshold_value),
        entityType: created.entity_type,
        entityId: created.entity_id,
      };

      await tx.auditLog.create({
        data: {
          tenant_id: input.tenantId,
          user_id: input.requestedBy,
          action: 'APPROVAL_REQUEST_CREATED',
          entity_type: 'ApprovalRequest',
          entity_id: created.id,
          new_values: newValues,
          field_diffs: computeAuditDiffs(null, newValues) as unknown as Prisma.InputJsonValue,
        },
      });

      return this.serializeRequest(created);
    };

    if (client) {
      return run(client);
    }
    return this.prisma.$transaction(run);
  }

  serializeRequest(req: any) {
    return {
      id: req.id,
      tenantId: req.tenant_id,
      ruleId: req.rule_id,
      rule: req.rule
        ? {
            id: req.rule.id,
            name: req.rule.name,
            thresholdValue: Number(req.rule.threshold_value),
            thresholdOperator: req.rule.threshold_operator,
          }
        : null,
      branchId: req.branch_id,
      actionType: req.action_type,
      status: req.status,
      entityType: req.entity_type,
      entityId: req.entity_id,
      title: req.title,
      reason: req.reason,
      metricValue: Number(req.metric_value),
      thresholdValue: Number(req.threshold_value),
      payload: req.payload,
      beforeSnapshot: req.before_snapshot ?? null,
      requestedBy: req.requested_by,
      requester: req.requester ?? null,
      requestedAt: req.requested_at,
      reviewedBy: req.reviewed_by ?? null,
      reviewer: req.reviewer ?? null,
      reviewedAt: req.reviewed_at ?? null,
      reviewNote: req.review_note ?? null,
      executedAt: req.executed_at ?? null,
      executionResult: req.execution_result ?? null,
      createdAt: req.created_at,
      updatedAt: req.updated_at,
    };
  }
}
