import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';
import { assertIntegerPaisa } from '../money/money.js';

// ================= ENUMS =================

export const MessagingChannel = {
  SMS: 'SMS',
  WHATSAPP: 'WHATSAPP',
} as const;
export type MessagingChannel = (typeof MessagingChannel)[keyof typeof MessagingChannel];

export const MessagingPurpose = {
  RECEIPT: 'RECEIPT',
  DUE_REMINDER: 'DUE_REMINDER',
  ORDER_UPDATE: 'ORDER_UPDATE',
} as const;
export type MessagingPurpose = (typeof MessagingPurpose)[keyof typeof MessagingPurpose];

export const PendingCollectionStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;
export type PendingCollectionStatus =
  (typeof PendingCollectionStatus)[keyof typeof PendingCollectionStatus];

export const PublicDuePaymentMethod = {
  MOBILE_MONEY: 'MOBILE_MONEY',
  BANK: 'BANK',
  CARD: 'CARD',
} as const;
export type PublicDuePaymentMethod =
  (typeof PublicDuePaymentMethod)[keyof typeof PublicDuePaymentMethod];

// ================= SCHEMAS =================

export const createPublicLinkSchema = z.object({
  expiresInDays: z.coerce.number().int().min(1).max(365).default(30),
});
export type CreatePublicLinkInput = z.infer<typeof createPublicLinkSchema>;

export const sendReceiptMessageSchema = z.object({
  channel: z.enum([MessagingChannel.SMS, MessagingChannel.WHATSAPP]).default(MessagingChannel.SMS),
  recipientPhone: z
    .string()
    .trim()
    .min(6)
    .max(32)
    .regex(/^[0-9+\-\s()]+$/, 'Invalid phone number format')
    .optional(),
  expiresInDays: z.coerce.number().int().min(1).max(365).default(30),
});
export type SendReceiptMessageInput = z.infer<typeof sendReceiptMessageSchema>;

export const submitReceiptFeedbackSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .nullable()
    .transform((v) => (v === '' ? null : (v ?? null))),
});
export type SubmitReceiptFeedbackInput = z.infer<typeof submitReceiptFeedbackSchema>;

export const customerFeedbackQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  cashierId: z.string().uuid().optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  search: z.string().trim().max(100).optional(),
});
export type CustomerFeedbackQueryInput = z.infer<typeof customerFeedbackQuerySchema>;

export const satisfactionReportQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type SatisfactionReportQueryInput = z.infer<typeof satisfactionReportQuerySchema>;

export const publicStatementQuerySchema = z.object({
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type PublicStatementQueryInput = z.infer<typeof publicStatementQuerySchema>;

export const sendCustomerReminderSchema = z.object({
  channel: z.enum([MessagingChannel.SMS, MessagingChannel.WHATSAPP]).default(MessagingChannel.SMS),
  includeStatementLink: z.boolean().default(true),
  expiresInDays: z.coerce.number().int().min(1).max(365).default(30),
});
export type SendCustomerReminderInput = z.infer<typeof sendCustomerReminderSchema>;

export const sendOrderUpdateMessageSchema = z.object({
  channel: z
    .enum([MessagingChannel.SMS, MessagingChannel.WHATSAPP])
    .default(MessagingChannel.WHATSAPP),
  customMessage: z.string().trim().max(400).optional(),
});
export type SendOrderUpdateMessageInput = z.infer<typeof sendOrderUpdateMessageSchema>;

export const createMessagingOptOutSchema = z
  .object({
    channel: z.enum([MessagingChannel.SMS, MessagingChannel.WHATSAPP]),
    customerId: z.string().uuid().optional(),
    phone: z
      .string()
      .trim()
      .min(6)
      .max(32)
      .regex(/^[0-9+\-\s()]+$/, 'Invalid phone number format')
      .optional(),
    reason: z.string().trim().max(255).optional().nullable(),
  })
  .refine((data) => Boolean(data.customerId || data.phone), {
    message: 'Either customerId or phone is required',
  });
export type CreateMessagingOptOutInput = z.infer<typeof createMessagingOptOutSchema>;

export const messagingOptOutQuerySchema = offsetPaginationSchema.extend({
  channel: z.enum([MessagingChannel.SMS, MessagingChannel.WHATSAPP]).optional(),
  search: z.string().trim().max(100).optional(),
  activeOnly: z
    .preprocess((val) => {
      if (val === 'true' || val === true) return true;
      if (val === 'false' || val === false) return false;
      return true;
    }, z.boolean())
    .default(true),
});
export type MessagingOptOutQueryInput = z.infer<typeof messagingOptOutQuerySchema>;

export const publicOptOutToggleSchema = z.object({
  channel: z.enum([MessagingChannel.SMS, MessagingChannel.WHATSAPP]),
  optedOut: z.boolean(),
  reason: z.string().trim().max(255).optional().nullable(),
});
export type PublicOptOutToggleInput = z.infer<typeof publicOptOutToggleSchema>;

export const submitPublicDuePaymentSchema = z.object({
  amountPaisa: z.coerce
    .number()
    .int('Payment amount must be an integer in paisa')
    .positive('Payment amount must be greater than zero')
    .max(1_000_000_000),
  paymentMethod: z.enum([
    PublicDuePaymentMethod.MOBILE_MONEY,
    PublicDuePaymentMethod.BANK,
    PublicDuePaymentMethod.CARD,
  ]),
  providerName: z.string().trim().min(2).max(64).optional().nullable(),
  payerReference: z.string().trim().min(2).max(128).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  website: z.string().max(200).optional().nullable(),
});
export type SubmitPublicDuePaymentInput = z.infer<typeof submitPublicDuePaymentSchema>;

export const pendingCollectionQuerySchema = offsetPaginationSchema.extend({
  status: z
    .enum([
      PendingCollectionStatus.PENDING,
      PendingCollectionStatus.APPROVED,
      PendingCollectionStatus.REJECTED,
    ])
    .optional(),
  customerId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
});
export type PendingCollectionQueryInput = z.infer<typeof pendingCollectionQuerySchema>;

export const approvePendingCollectionSchema = z.object({
  branchId: z.string().uuid().optional(),
  reviewNotes: z.string().trim().max(500).optional().nullable(),
});
export type ApprovePendingCollectionInput = z.infer<typeof approvePendingCollectionSchema>;

export const rejectPendingCollectionSchema = z.object({
  reviewNotes: z.string().trim().min(2, 'Rejection reason is required').max(500),
});
export type RejectPendingCollectionInput = z.infer<typeof rejectPendingCollectionSchema>;

// ================= HELPERS =================

/**
 * Normalizes a phone number for consistent opt-out matching.
 */
export function normalizePhoneForOptOut(phone: string): string {
  const trimmed = phone.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : digits;
}

export interface SatisfactionInputRow {
  rating: number;
  createdAt: Date;
  branchId?: string;
  branchName?: string;
  cashierId?: string | null;
  cashierName?: string | null;
}

export interface SatisfactionMetrics {
  totalResponses: number;
  averageRating: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  positivePercent: number;
  neutralPercent: number;
  negativePercent: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  byBranch: Array<{
    branchId: string;
    branchName: string;
    count: number;
    averageRating: number;
  }>;
  byCashier: Array<{
    cashierId: string;
    cashierName: string;
    count: number;
    averageRating: number;
  }>;
}

/**
 * Computes reproducible customer satisfaction report metrics from feedback rows.
 */
export function calculateSatisfactionMetrics(rows: SatisfactionInputRow[]): SatisfactionMetrics {
  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let ratingSum = 0;
  let positiveCount = 0;
  let neutralCount = 0;
  let negativeCount = 0;

  const branchMap = new Map<string, { name: string; count: number; sum: number }>();
  const cashierMap = new Map<string, { name: string; count: number; sum: number }>();

  for (const row of rows) {
    const rating = Math.min(5, Math.max(1, Math.round(row.rating))) as 1 | 2 | 3 | 4 | 5;
    distribution[rating] += 1;
    ratingSum += rating;

    if (rating >= 4) positiveCount += 1;
    else if (rating === 3) neutralCount += 1;
    else negativeCount += 1;

    if (row.branchId) {
      const prev = branchMap.get(row.branchId) ?? {
        name: row.branchName ?? row.branchId,
        count: 0,
        sum: 0,
      };
      prev.count += 1;
      prev.sum += rating;
      branchMap.set(row.branchId, prev);
    }

    if (row.cashierId) {
      const prev = cashierMap.get(row.cashierId) ?? {
        name: row.cashierName ?? row.cashierId,
        count: 0,
        sum: 0,
      };
      prev.count += 1;
      prev.sum += rating;
      cashierMap.set(row.cashierId, prev);
    }
  }

  const totalResponses = rows.length;
  const pct = (count: number) =>
    totalResponses === 0 ? 0 : Math.round((count / totalResponses) * 1000) / 10;

  return {
    totalResponses,
    averageRating: totalResponses === 0 ? 0 : Math.round((ratingSum / totalResponses) * 100) / 100,
    positiveCount,
    neutralCount,
    negativeCount,
    positivePercent: pct(positiveCount),
    neutralPercent: pct(neutralCount),
    negativePercent: pct(negativeCount),
    distribution,
    byBranch: Array.from(branchMap.entries())
      .map(([branchId, b]) => ({
        branchId,
        branchName: b.name,
        count: b.count,
        averageRating: Math.round((b.sum / b.count) * 100) / 100,
      }))
      .sort((a, b) => b.count - a.count || b.averageRating - a.averageRating),
    byCashier: Array.from(cashierMap.entries())
      .map(([cashierId, c]) => ({
        cashierId,
        cashierName: c.name,
        count: c.count,
        averageRating: Math.round((c.sum / c.count) * 100) / 100,
      }))
      .sort((a, b) => b.count - a.count || b.averageRating - a.averageRating),
  };
}

/**
 * Validates that a public due payment submission is a positive integer paisa value
 * and does not exceed the customer's outstanding due balance.
 */
export function validatePublicDuePaymentAmount(
  amountPaisa: number,
  currentDuePaisa: number,
): void {
  assertIntegerPaisa(amountPaisa, 'amountPaisa');
  assertIntegerPaisa(currentDuePaisa, 'currentDuePaisa');
  if (amountPaisa <= 0) {
    throw new Error('Payment amount must be greater than zero');
  }
  if (currentDuePaisa <= 0) {
    throw new Error('Customer has no outstanding due balance');
  }
  if (amountPaisa > currentDuePaisa) {
    throw new Error('Payment amount cannot exceed current outstanding due balance');
  }
}
