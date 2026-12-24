import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';

export const SerialNumberStatus = {
  IN_STOCK: 'IN_STOCK',
  SOLD: 'SOLD',
  RETURNED_TO_SUPPLIER: 'RETURNED_TO_SUPPLIER',
  DAMAGED: 'DAMAGED',
  REPLACED: 'REPLACED',
  IN_CLAIM: 'IN_CLAIM',
} as const;
export type SerialNumberStatus = (typeof SerialNumberStatus)[keyof typeof SerialNumberStatus];

export const SerialHistoryEventType = {
  PURCHASE_RECEIVED: 'PURCHASE_RECEIVED',
  OPENING_STOCK: 'OPENING_STOCK',
  MANUAL_INTAKE: 'MANUAL_INTAKE',
  SOLD: 'SOLD',
  SALE_RETURNED: 'SALE_RETURNED',
  SALE_VOIDED: 'SALE_VOIDED',
  PURCHASE_RETURNED: 'PURCHASE_RETURNED',
  TRANSFERRED: 'TRANSFERRED',
  DAMAGED: 'DAMAGED',
  CLAIM_RECEIVED: 'CLAIM_RECEIVED',
  CLAIM_DIAGNOSED: 'CLAIM_DIAGNOSED',
  CLAIM_REPAIRED: 'CLAIM_REPAIRED',
  CLAIM_REPLACED: 'CLAIM_REPLACED',
  CLAIM_DELIVERED: 'CLAIM_DELIVERED',
  CLAIM_REJECTED: 'CLAIM_REJECTED',
} as const;
export type SerialHistoryEventType =
  (typeof SerialHistoryEventType)[keyof typeof SerialHistoryEventType];

export const WarrantyClaimStatus = {
  RECEIVED: 'RECEIVED',
  DIAGNOSED: 'DIAGNOSED',
  REPAIRED: 'REPAIRED',
  REPLACED: 'REPLACED',
  DELIVERED: 'DELIVERED',
  REJECTED: 'REJECTED',
} as const;
export type WarrantyClaimStatus = (typeof WarrantyClaimStatus)[keyof typeof WarrantyClaimStatus];

export const WarrantyCoverageStatus = {
  NO_WARRANTY: 'NO_WARRANTY',
  UNSOLD: 'UNSOLD',
  ACTIVE: 'ACTIVE',
  EXPIRED: 'EXPIRED',
} as const;
export type WarrantyCoverageStatus =
  (typeof WarrantyCoverageStatus)[keyof typeof WarrantyCoverageStatus];

// ================= PURE SERIAL & WARRANTY HELPERS =================

const SERIAL_HEADER_TOKENS = new Set([
  'serial',
  'serial_number',
  'serialnumber',
  'serialno',
  'imei',
  'sn',
]);

/**
 * Normalizes a serial/IMEI string for deterministic lookup and uniqueness enforcement.
 */
export function normalizeSerialNumber(raw: string): string {
  return raw.trim().replace(/^["']+|["']+$/g, '').trim().toUpperCase();
}

export interface SerialBatchParseResult {
  serials: string[];
  duplicates: string[];
  invalid: string[];
}

/**
 * Parses scanned, pasted, or CSV serial/IMEI input into deduplicated normalized serials.
 * Supports newline, comma, semicolon, and tab delimiters and ignores optional header rows.
 */
export function parseSerialInputBatch(raw: string): SerialBatchParseResult {
  const tokens = raw
    .split(/[\r\n,;\t]+/)
    .map((part) => normalizeSerialNumber(part))
    .filter((part) => part.length > 0);

  const seen = new Set<string>();
  const serials: string[] = [];
  const duplicates: string[] = [];
  const invalid: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (i === 0 && SERIAL_HEADER_TOKENS.has(token.toLowerCase())) {
      continue;
    }
    if (token.length > 128 || !/^[A-Z0-9\-_/.:+]+$/.test(token)) {
      invalid.push(token);
      continue;
    }
    if (seen.has(token)) {
      if (!duplicates.includes(token)) {
        duplicates.push(token);
      }
      continue;
    }
    seen.add(token);
    serials.push(token);
  }

  return { serials, duplicates, invalid };
}

/**
 * Computes warranty expiry date by adding `warrantyMonths` calendar months to `startDate`.
 * Clamps end-of-month dates (e.g., Jan 31 + 1 month -> Feb 28/29).
 */
export function computeWarrantyEndDate(startDate: Date, warrantyMonths: number): Date | null {
  if (!Number.isInteger(warrantyMonths) || warrantyMonths <= 0) {
    return null;
  }

  const start = new Date(startDate.getTime());
  const originalDay = start.getUTCDate();
  const targetMonthIndex = start.getUTCMonth() + warrantyMonths;

  const result = new Date(start.getTime());
  result.setUTCDate(1);
  result.setUTCMonth(targetMonthIndex);

  const lastDayOfTargetMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(originalDay, lastDayOfTargetMonth));

  return result;
}

export interface WarrantyStatusEvaluation {
  status: WarrantyCoverageStatus;
  remainingDays: number | null;
}

/**
 * Evaluates whether a serial's warranty is active, expired, unsold, or none.
 */
export function evaluateWarrantyStatus(input: {
  warrantyMonths: number;
  warrantyStartAt: Date | string | null | undefined;
  warrantyEndAt: Date | string | null | undefined;
  asOf?: Date;
}): WarrantyStatusEvaluation {
  if (!input.warrantyMonths || input.warrantyMonths <= 0) {
    return { status: WarrantyCoverageStatus.NO_WARRANTY, remainingDays: null };
  }

  if (!input.warrantyStartAt || !input.warrantyEndAt) {
    return { status: WarrantyCoverageStatus.UNSOLD, remainingDays: null };
  }

  const end =
    input.warrantyEndAt instanceof Date ? input.warrantyEndAt : new Date(input.warrantyEndAt);
  const now = input.asOf ?? new Date();
  const diffMs = end.getTime() - now.getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  if (diffMs >= 0) {
    return {
      status: WarrantyCoverageStatus.ACTIVE,
      remainingDays: Math.ceil(diffMs / dayMs),
    };
  }

  return {
    status: WarrantyCoverageStatus.EXPIRED,
    remainingDays: 0,
  };
}

// ================= ZOD SCHEMAS =================

export const serialNumberSchema = z
  .string()
  .transform((val) => normalizeSerialNumber(val))
  .refine((val) => val.length >= 1 && val.length <= 128, {
    message: 'Serial/IMEI must be between 1 and 128 characters',
  })
  .refine((val) => /^[A-Z0-9\-_/.:+]+$/.test(val), {
    message: 'Serial/IMEI may contain letters, numbers, and - _ / . : + characters',
  });

export const intakeSerialsSchema = z.object({
  branchId: z.string().uuid('Invalid branch ID'),
  productId: z.string().uuid('Invalid product ID'),
  serialNumbers: z
    .array(serialNumberSchema)
    .min(1, 'At least one serial number is required')
    .max(500, 'Cannot intake more than 500 serials at once'),
  unitCostPaisa: z.coerce.number().int().nonnegative().optional(),
  notes: z.string().trim().max(500).optional(),
});
export type IntakeSerialsInput = z.infer<typeof intakeSerialsSchema>;

export const serialQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  status: z.nativeEnum(SerialNumberStatus).optional(),
  search: z.string().trim().optional(),
});
export type SerialQueryInput = z.infer<typeof serialQuerySchema>;

export const availableSerialsQuerySchema = z.object({
  branchId: z.string().uuid('Invalid branch ID'),
  productId: z.string().uuid('Invalid product ID'),
  search: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type AvailableSerialsQueryInput = z.infer<typeof availableSerialsQuerySchema>;

export const warrantyLookupQuerySchema = offsetPaginationSchema.extend({
  serial: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  q: z.string().trim().optional(),
});
export type WarrantyLookupQueryInput = z.infer<typeof warrantyLookupQuerySchema>;

export const createWarrantyClaimSchema = z.object({
  branchId: z.string().uuid('Invalid branch ID'),
  serialNumber: serialNumberSchema,
  issueDescription: z.string().trim().min(3, 'Issue description is required').max(2000),
  customerName: z.string().trim().max(128).optional().nullable(),
  customerPhone: z.string().trim().max(32).optional().nullable(),
});
export type CreateWarrantyClaimInput = z.infer<typeof createWarrantyClaimSchema>;

export const diagnoseWarrantyClaimSchema = z.object({
  diagnosisNotes: z.string().trim().min(2, 'Diagnosis notes are required').max(2000),
  repairCostPaisa: z.coerce.number().int().nonnegative().default(0),
  partsCostPaisa: z.coerce.number().int().nonnegative().default(0),
  customerChargePaisa: z.coerce.number().int().nonnegative().default(0),
});
export type DiagnoseWarrantyClaimInput = z.infer<typeof diagnoseWarrantyClaimSchema>;

export const resolveWarrantyClaimSchema = z
  .object({
    resolutionType: z.enum(['REPAIRED', 'REPLACED']),
    resolutionNotes: z.string().trim().min(2, 'Resolution notes are required').max(2000),
    replacementSerialNumber: serialNumberSchema.optional().nullable(),
    repairCostPaisa: z.coerce.number().int().nonnegative().optional(),
    partsCostPaisa: z.coerce.number().int().nonnegative().optional(),
    customerChargePaisa: z.coerce.number().int().nonnegative().optional(),
  })
  .refine(
    (data) =>
      data.resolutionType !== 'REPLACED' || Boolean(data.replacementSerialNumber?.trim()),
    {
      message: 'Replacement serial number is required when resolving as REPLACED',
      path: ['replacementSerialNumber'],
    },
  );
export type ResolveWarrantyClaimInput = z.infer<typeof resolveWarrantyClaimSchema>;

export const deliverWarrantyClaimSchema = z.object({
  resolutionNotes: z.string().trim().max(2000).optional(),
  customerChargePaisa: z.coerce.number().int().nonnegative().optional(),
});
export type DeliverWarrantyClaimInput = z.infer<typeof deliverWarrantyClaimSchema>;

export const rejectWarrantyClaimSchema = z.object({
  resolutionNotes: z.string().trim().min(2, 'Rejection reason is required').max(2000),
});
export type RejectWarrantyClaimInput = z.infer<typeof rejectWarrantyClaimSchema>;

export const warrantyClaimQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  status: z.nativeEnum(WarrantyClaimStatus).optional(),
  search: z.string().trim().optional(),
});
export type WarrantyClaimQueryInput = z.infer<typeof warrantyClaimQuerySchema>;
