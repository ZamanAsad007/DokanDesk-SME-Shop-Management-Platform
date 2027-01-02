import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';
import { Role } from '../permissions/permissions.js';

// ================= 2FA & SESSIONS =================

export const TOTP_ELIGIBLE_ROLES: readonly Role[] = [
  Role.OWNER,
  Role.MANAGER,
  Role.ACCOUNTANT,
];

export function isTotpEligibleRole(role: string): boolean {
  return (TOTP_ELIGIBLE_ROLES as readonly string[]).includes(role);
}

export const verifyTotpCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(6, 'Verification code must be at least 6 characters')
    .max(32),
});

export type VerifyTotpCodeInput = z.infer<typeof verifyTotpCodeSchema>;

export const verifyTwoFactorLoginSchema = z.object({
  challengeToken: z.string().trim().min(10, 'Challenge token is required'),
  code: z
    .string()
    .trim()
    .min(6, 'Authentication or recovery code is required')
    .max(32),
});

export type VerifyTwoFactorLoginInput = z.infer<typeof verifyTwoFactorLoginSchema>;

export const disableTwoFactorSchema = z.object({
  password: z.string().min(1, 'Current password is required'),
  code: z
    .string()
    .trim()
    .min(6, 'Current 2FA or recovery code is required')
    .max(32),
});

export type DisableTwoFactorInput = z.infer<typeof disableTwoFactorSchema>;

// ================= MAKER-CHECKER APPROVALS =================

export const ApprovalActionType = {
  STOCK_ADJUSTMENT: 'STOCK_ADJUSTMENT',
  DISCOUNT_OVERRIDE: 'DISCOUNT_OVERRIDE',
  EXPENSE: 'EXPENSE',
  PRICE_CHANGE: 'PRICE_CHANGE',
} as const;

export type ApprovalActionType =
  (typeof ApprovalActionType)[keyof typeof ApprovalActionType];

export const ApprovalRequestStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
} as const;

export type ApprovalRequestStatus =
  (typeof ApprovalRequestStatus)[keyof typeof ApprovalRequestStatus];

export const ApprovalThresholdOperator = {
  GT: 'GT',
  GTE: 'GTE',
} as const;

export type ApprovalThresholdOperator =
  (typeof ApprovalThresholdOperator)[keyof typeof ApprovalThresholdOperator];

export const approvalActionTypeSchema = z.enum([
  ApprovalActionType.STOCK_ADJUSTMENT,
  ApprovalActionType.DISCOUNT_OVERRIDE,
  ApprovalActionType.EXPENSE,
  ApprovalActionType.PRICE_CHANGE,
]);

export const approvalRequestStatusSchema = z.enum([
  ApprovalRequestStatus.PENDING,
  ApprovalRequestStatus.APPROVED,
  ApprovalRequestStatus.REJECTED,
  ApprovalRequestStatus.CANCELLED,
]);

export const approverRoleSchema = z.enum([
  Role.OWNER,
  Role.MANAGER,
  Role.ACCOUNTANT,
]);

export const createApprovalRuleSchema = z.object({
  name: z.string().trim().min(2).max(128),
  actionType: approvalActionTypeSchema,
  isEnabled: z.boolean().default(true),
  thresholdValue: z.coerce.number().min(0).default(0),
  thresholdOperator: z
    .enum([ApprovalThresholdOperator.GT, ApprovalThresholdOperator.GTE])
    .default(ApprovalThresholdOperator.GT),
  approverRoles: z
    .array(approverRoleSchema)
    .min(1)
    .default([Role.OWNER, Role.MANAGER, Role.ACCOUNTANT]),
  description: z.string().trim().max(500).optional(),
});

export type CreateApprovalRuleInput = z.infer<typeof createApprovalRuleSchema>;

export const updateApprovalRuleSchema = z.object({
  name: z.string().trim().min(2).max(128).optional(),
  isEnabled: z.boolean().optional(),
  thresholdValue: z.coerce.number().min(0).optional(),
  thresholdOperator: z
    .enum([ApprovalThresholdOperator.GT, ApprovalThresholdOperator.GTE])
    .optional(),
  approverRoles: z.array(approverRoleSchema).min(1).optional(),
  description: z.string().trim().max(500).nullable().optional(),
});

export type UpdateApprovalRuleInput = z.infer<typeof updateApprovalRuleSchema>;

export const createApprovalRequestSchema = z.object({
  actionType: approvalActionTypeSchema,
  branchId: z.string().uuid().optional(),
  entityType: z.string().trim().min(1).max(64).optional(),
  entityId: z.string().trim().max(128).optional(),
  title: z.string().trim().min(2).max(255),
  reason: z.string().trim().max(500).optional(),
  metricValue: z.coerce.number().min(0).default(0),
  payload: z.record(z.unknown()),
});

export type CreateApprovalRequestInput = z.infer<typeof createApprovalRequestSchema>;

export const approvalRequestsQuerySchema = offsetPaginationSchema.extend({
  status: approvalRequestStatusSchema.optional(),
  actionType: approvalActionTypeSchema.optional(),
  mine: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((v) => v === true || v === 'true')
    .optional(),
});

export type ApprovalRequestsQueryInput = z.infer<typeof approvalRequestsQuerySchema>;

export const reviewApprovalRequestSchema = z.object({
  note: z.string().trim().max(500).optional(),
});

export type ReviewApprovalRequestInput = z.infer<typeof reviewApprovalRequestSchema>;

export function doesValueTriggerRule(
  metricValue: number,
  thresholdValue: number,
  operator: ApprovalThresholdOperator,
): boolean {
  if (operator === ApprovalThresholdOperator.GTE) {
    return metricValue >= thresholdValue;
  }
  return metricValue > thresholdValue;
}

// ================= FIELD-LEVEL AUDIT DIFFS =================

export type AuditDiffChangeType = 'ADDED' | 'REMOVED' | 'MODIFIED';

export interface AuditFieldDiff {
  field: string;
  before: unknown;
  after: unknown;
  changeType: AuditDiffChangeType;
}

function normalizeAuditValue(value: unknown): unknown {
  if (typeof value === 'bigint') {
    return Number(value);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeAuditValue(item));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = normalizeAuditValue((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

function areAuditValuesEqual(a: unknown, b: unknown): boolean {
  const na = normalizeAuditValue(a);
  const nb = normalizeAuditValue(b);
  if (na === nb) return true;
  if (na === null || nb === null || na === undefined || nb === undefined) {
    return na === nb;
  }
  if (typeof na !== typeof nb) return false;
  if (typeof na === 'object') {
    return JSON.stringify(na) === JSON.stringify(nb);
  }
  return false;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !(value instanceof Date)
  );
}

/**
 * Computes structured field-level before/after diffs between two snapshots.
 */
export function computeAuditDiffs(
  oldValues: unknown,
  newValues: unknown,
  prefix = '',
): AuditFieldDiff[] {
  const oldObj = isPlainObject(oldValues) ? oldValues : null;
  const newObj = isPlainObject(newValues) ? newValues : null;

  if (!oldObj && !newObj) {
    if (oldValues === undefined && newValues === undefined) return [];
    if (areAuditValuesEqual(oldValues, newValues)) return [];
    return [
      {
        field: prefix || 'value',
        before: normalizeAuditValue(oldValues ?? null),
        after: normalizeAuditValue(newValues ?? null),
        changeType:
          oldValues === undefined || oldValues === null
            ? 'ADDED'
            : newValues === undefined || newValues === null
              ? 'REMOVED'
              : 'MODIFIED',
      },
    ];
  }

  const keys = new Set<string>([
    ...Object.keys(oldObj ?? {}),
    ...Object.keys(newObj ?? {}),
  ]);

  const diffs: AuditFieldDiff[] = [];
  for (const key of Array.from(keys).sort()) {
    const fieldPath = prefix ? `${prefix}.${key}` : key;
    const hasOld = oldObj ? key in oldObj && oldObj[key] !== undefined : false;
    const hasNew = newObj ? key in newObj && newObj[key] !== undefined : false;
    const oldVal = hasOld ? oldObj![key] : undefined;
    const newVal = hasNew ? newObj![key] : undefined;

    if (!hasOld && hasNew) {
      diffs.push({
        field: fieldPath,
        before: null,
        after: normalizeAuditValue(newVal),
        changeType: 'ADDED',
      });
      continue;
    }

    if (hasOld && !hasNew) {
      diffs.push({
        field: fieldPath,
        before: normalizeAuditValue(oldVal),
        after: null,
        changeType: 'REMOVED',
      });
      continue;
    }

    if (isPlainObject(oldVal) && isPlainObject(newVal)) {
      diffs.push(...computeAuditDiffs(oldVal, newVal, fieldPath));
      continue;
    }

    if (!areAuditValuesEqual(oldVal, newVal)) {
      diffs.push({
        field: fieldPath,
        before: normalizeAuditValue(oldVal),
        after: normalizeAuditValue(newVal),
        changeType: 'MODIFIED',
      });
    }
  }

  return diffs;
}

// ================= DATA RETENTION & DELETION FLOW =================

export const updateRetentionSettingsSchema = z.object({
  auditLogRetentionDays: z.coerce.number().int().min(30).max(3650).optional(),
  notificationLogRetentionDays: z.coerce.number().int().min(7).max(3650).optional(),
  sessionRetentionDays: z.coerce.number().int().min(7).max(365).optional(),
  inactiveCustomerRetentionDays: z.coerce
    .number()
    .int()
    .min(30)
    .max(3650)
    .nullable()
    .optional(),
});

export type UpdateRetentionSettingsInput = z.infer<
  typeof updateRetentionSettingsSchema
>;

export const TenantDeletionStatus = {
  PENDING: 'PENDING',
  SCHEDULED: 'SCHEDULED',
  CANCELLED: 'CANCELLED',
  COMPLETED: 'COMPLETED',
} as const;

export type TenantDeletionStatus =
  (typeof TenantDeletionStatus)[keyof typeof TenantDeletionStatus];

export const createTenantDeletionRequestSchema = z.object({
  reason: z.string().trim().min(5, 'Please provide a reason for deletion').max(500),
  confirmationPhrase: z.string().trim().min(3).max(128),
  gracePeriodDays: z.coerce.number().int().min(1).max(90).default(14),
  totpCode: z.string().trim().min(6).max(32).optional(),
});

export type CreateTenantDeletionRequestInput = z.infer<
  typeof createTenantDeletionRequestSchema
>;

export const cancelTenantDeletionRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export type CancelTenantDeletionRequestInput = z.infer<
  typeof cancelTenantDeletionRequestSchema
>;
