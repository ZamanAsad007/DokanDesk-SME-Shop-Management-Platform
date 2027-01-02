import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';

export const PlanCode = {
  FREE: 'FREE',
  STARTER: 'STARTER',
  PRO: 'PRO',
  ENTERPRISE: 'ENTERPRISE',
} as const;

export type PlanCode = (typeof PlanCode)[keyof typeof PlanCode];

export const planFeaturesSchema = z.object({
  backupExport: z.boolean().default(true),
  scheduledNotifications: z.boolean().default(true),
  dueReminders: z.boolean().default(true),
  multiBranch: z.boolean().default(true),
  advancedReports: z.boolean().default(true),
});

export type PlanFeatures = z.infer<typeof planFeaturesSchema>;

export const DEFAULT_PLAN_FEATURES: PlanFeatures = {
  backupExport: true,
  scheduledNotifications: true,
  dueReminders: true,
  multiBranch: true,
  advancedReports: true,
};

export const createPlanSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(32)
    .regex(/^[A-Z0-9_-]+$/, 'Plan code must be uppercase alphanumeric'),
  name: z.string().trim().min(2).max(64),
  description: z.string().trim().max(500).optional(),
  monthlyPricePaisa: z.number().int().min(0).default(0),
  maxBranches: z.number().int().min(1).max(1000).default(5),
  maxUsers: z.number().int().min(1).max(5000).default(20),
  maxProducts: z.number().int().min(1).max(100000).default(2000),
  features: planFeaturesSchema.default(DEFAULT_PLAN_FEATURES),
  isActive: z.boolean().default(true),
});

export type CreatePlanInput = z.infer<typeof createPlanSchema>;

export const updatePlanSchema = z.object({
  name: z.string().trim().min(2).max(64).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  monthlyPricePaisa: z.number().int().min(0).optional(),
  maxBranches: z.number().int().min(1).max(1000).optional(),
  maxUsers: z.number().int().min(1).max(5000).optional(),
  maxProducts: z.number().int().min(1).max(100000).optional(),
  features: planFeaturesSchema.partial().optional(),
  isActive: z.boolean().optional(),
});

export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;

export const updateTenantPlanSchema = z.object({
  planId: z.string().uuid(),
});

export type UpdateTenantPlanInput = z.infer<typeof updateTenantPlanSchema>;

export const updateTenantStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().max(255).optional(),
});

export type UpdateTenantStatusInput = z.infer<typeof updateTenantStatusSchema>;

export const auditLogQuerySchema = offsetPaginationSchema.extend({
  userId: z.string().uuid().optional(),
  action: z.string().trim().max(64).optional(),
  entityType: z.string().trim().max(64).optional(),
  entityId: z.string().trim().max(128).optional(),
  search: z.string().trim().max(100).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type AuditLogQueryInput = z.infer<typeof auditLogQuerySchema>;

export const auditLogExportQuerySchema = auditLogQuerySchema.omit({ page: true, limit: true }).extend({
  format: z.enum(['csv', 'json']).default('csv'),
  limit: z.coerce.number().int().min(1).max(10000).default(2000),
});

export type AuditLogExportQueryInput = z.infer<typeof auditLogExportQuerySchema>;

export const superAdminTenantsQuerySchema = offsetPaginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  planId: z.string().uuid().optional(),
});

export type SuperAdminTenantsQueryInput = z.infer<typeof superAdminTenantsQuerySchema>;

export const JobType = {
  DAILY_SUMMARY_EMAIL: 'DAILY_SUMMARY_EMAIL',
  LOW_STOCK_DIGEST: 'LOW_STOCK_DIGEST',
  DUE_REMINDERS: 'DUE_REMINDERS',
  RECONCILIATION: 'RECONCILIATION',
  WEEKLY_INSIGHTS_DIGEST: 'WEEKLY_INSIGHTS_DIGEST',
} as const;

export type JobType = (typeof JobType)[keyof typeof JobType];

export const triggerJobSchema = z.object({
  jobType: z.enum([
    JobType.DAILY_SUMMARY_EMAIL,
    JobType.LOW_STOCK_DIGEST,
    JobType.DUE_REMINDERS,
    JobType.RECONCILIATION,
    JobType.WEEKLY_INSIGHTS_DIGEST,
  ]),
  tenantId: z.string().uuid().optional(),
  minDueDays: z.coerce.number().int().min(0).max(365).default(0),
});

export type TriggerJobInput = z.infer<typeof triggerJobSchema>;

export const NotificationChannel = {
  EMAIL: 'EMAIL',
  SMS: 'SMS',
  WHATSAPP: 'WHATSAPP',
} as const;

export type NotificationChannel =
  (typeof NotificationChannel)[keyof typeof NotificationChannel];

export const NotificationStatus = {
  SENT: 'SENT',
  FAILED: 'FAILED',
  SKIPPED: 'SKIPPED',
} as const;

export type NotificationStatus =
  (typeof NotificationStatus)[keyof typeof NotificationStatus];

export const notificationLogsQuerySchema = offsetPaginationSchema.extend({
  channel: z
    .enum([NotificationChannel.EMAIL, NotificationChannel.SMS, NotificationChannel.WHATSAPP])
    .optional(),
  type: z.string().trim().max(64).optional(),
});

export type NotificationLogsQueryInput = z.infer<typeof notificationLogsQuerySchema>;

export const ReconciliationStatus = {
  HEALTHY: 'HEALTHY',
  DISCREPANCY_FOUND: 'DISCREPANCY_FOUND',
  FAILED: 'FAILED',
} as const;

export type ReconciliationStatus =
  (typeof ReconciliationStatus)[keyof typeof ReconciliationStatus];

/**
 * Masks a phone number so full numbers are never exposed in logs or notification records.
 * Example: "+8801712345678" -> "+88017****78"
 */
export function maskPhoneNumber(phone: string): string {
  const cleaned = phone.trim();
  if (cleaned.length <= 4) {
    return '****';
  }
  const prefix = cleaned.slice(0, Math.min(4, cleaned.length - 2));
  const suffix = cleaned.slice(-2);
  return `${prefix}****${suffix}`;
}
