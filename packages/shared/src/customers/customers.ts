import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';
import { assertIntegerPaisa } from '../money/money.js';

export const CustomerLedgerEntryType = {
  SALE_DUE: 'SALE_DUE',
  PAYMENT: 'PAYMENT',
  RETURN: 'RETURN',
  ADJUSTMENT: 'ADJUSTMENT',
} as const;
export type CustomerLedgerEntryType =
  (typeof CustomerLedgerEntryType)[keyof typeof CustomerLedgerEntryType];

export const CustomerPaymentMethod = {
  CASH: 'CASH',
  CARD: 'CARD',
  MOBILE_MONEY: 'MOBILE_MONEY',
  BANK_TRANSFER: 'BANK_TRANSFER',
  CHEQUE: 'CHEQUE',
} as const;
export type CustomerPaymentMethod =
  (typeof CustomerPaymentMethod)[keyof typeof CustomerPaymentMethod];

// ================= CUSTOMERS CRUD =================

export const createCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(128),
  phone: z.string().trim().max(32).optional().nullable(),
  email: z.string().trim().email('Invalid email address').max(255).optional().nullable(),
  address: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  creditLimitPaisa: z.coerce
    .number()
    .int('Credit limit must be integer paisa')
    .nonnegative('Credit limit cannot be negative')
    .nullable()
    .optional(),
  openingDuePaisa: z.coerce.number().int('Opening due must be integer paisa').default(0),
  customerGroupId: z.string().uuid('Invalid customer group ID').nullable().optional(),
  creditTermsDays: z.coerce
    .number()
    .int('Credit terms days must be an integer')
    .min(0)
    .max(365)
    .nullable()
    .optional(),
});
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(128).optional(),
  phone: z.string().trim().max(32).optional().nullable(),
  email: z.string().trim().email('Invalid email address').max(255).optional().nullable(),
  address: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  creditLimitPaisa: z.coerce
    .number()
    .int('Credit limit must be integer paisa')
    .nonnegative('Credit limit cannot be negative')
    .nullable()
    .optional(),
  customerGroupId: z.string().uuid('Invalid customer group ID').nullable().optional(),
  creditTermsDays: z.coerce
    .number()
    .int('Credit terms days must be an integer')
    .min(0)
    .max(365)
    .nullable()
    .optional(),
  isActive: z.boolean().optional(),
});
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

export const customerQuerySchema = offsetPaginationSchema.extend({
  search: z.string().trim().optional(),
  customerGroupId: z.string().uuid().optional(),
  hasDue: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
});
export type CustomerQueryInput = z.infer<typeof customerQuerySchema>;

// ================= CUSTOMER PAYMENTS =================

export const collectPaymentBodySchema = z.object({
  branchId: z.string().uuid('Invalid branch ID').optional().nullable(),
  receiptNumber: z.string().trim().max(64).optional(),
  amountPaisa: z.coerce
    .number()
    .int('Payment amount must be integer paisa')
    .positive('Payment amount must be greater than 0'),
  paymentMethod: z.string().trim().min(1, 'Payment method is required').max(32),
  paymentDate: z.coerce.date().optional(),
  isAdvance: z.boolean().default(false),
  referenceNumber: z.string().trim().max(128).optional().nullable(),
  notes: z.string().trim().optional().nullable(),
});
export type CollectPaymentBodyInput = z.infer<typeof collectPaymentBodySchema>;

export const createCustomerPaymentSchema = collectPaymentBodySchema.extend({
  customerId: z.string().uuid('Invalid customer ID'),
});
export type CreateCustomerPaymentInput = z.infer<typeof createCustomerPaymentSchema>;

export const customerPaymentQuerySchema = offsetPaginationSchema.extend({
  customerId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type CustomerPaymentQueryInput = z.infer<typeof customerPaymentQuerySchema>;

// ================= CUSTOMER LEDGER & ADJUSTMENTS =================

export const customerLedgerQuerySchema = offsetPaginationSchema.extend({
  type: z.nativeEnum(CustomerLedgerEntryType).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type CustomerLedgerQueryInput = z.infer<typeof customerLedgerQuerySchema>;

export const createCustomerLedgerAdjustmentSchema = z.object({
  branchId: z.string().uuid('Invalid branch ID').optional().nullable(),
  amountPaisa: z.coerce
    .number()
    .int('Adjustment amount must be integer paisa')
    .refine((val) => val !== 0, 'Adjustment amount cannot be zero'),
  parentEntryId: z.string().uuid('Invalid parent ledger entry ID').optional().nullable(),
  notes: z.string().trim().min(1, 'Adjustment reason/notes are required').max(500),
});
export type CreateCustomerLedgerAdjustmentInput = z.infer<
  typeof createCustomerLedgerAdjustmentSchema
>;

export const customerStatementQuerySchema = z.object({
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type CustomerStatementQueryInput = z.infer<typeof customerStatementQuerySchema>;

export const customerAgingQuerySchema = z.object({
  asOfDate: z.coerce.date().optional(),
  includeZeroBalance: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
});
export type CustomerAgingQueryInput = z.infer<typeof customerAgingQuerySchema>;

// ================= PURE DOMAIN LOGIC & INVARIANT HELPERS =================

export interface CreditLimitCheckInput {
  currentDuePaisa: number;
  creditLimitPaisa: number | null | undefined;
  additionalDuePaisa: number;
}

export interface CreditLimitCheckResult {
  allowed: boolean;
  projectedDuePaisa: number;
  creditLimitPaisa: number | null;
  exceededByPaisa: number;
}

/**
 * Checks whether adding `additionalDuePaisa` keeps a customer within their credit limit.
 * A null/undefined `creditLimitPaisa` means no explicit credit cap is enforced.
 */
export function checkCustomerCreditLimit(input: CreditLimitCheckInput): CreditLimitCheckResult {
  assertIntegerPaisa(input.currentDuePaisa, 'currentDuePaisa');
  assertIntegerPaisa(input.additionalDuePaisa, 'additionalDuePaisa');

  if (input.creditLimitPaisa !== null && input.creditLimitPaisa !== undefined) {
    assertIntegerPaisa(input.creditLimitPaisa, 'creditLimitPaisa');
    if (input.creditLimitPaisa < 0) {
      throw new Error('creditLimitPaisa cannot be negative');
    }
  }

  const projectedDuePaisa = input.currentDuePaisa + input.additionalDuePaisa;
  const creditLimitPaisa = input.creditLimitPaisa ?? null;

  if (input.additionalDuePaisa <= 0 || creditLimitPaisa === null) {
    return {
      allowed: true,
      projectedDuePaisa,
      creditLimitPaisa,
      exceededByPaisa: 0,
    };
  }

  const allowed = projectedDuePaisa <= creditLimitPaisa;
  const exceededByPaisa = allowed ? 0 : projectedDuePaisa - creditLimitPaisa;

  return {
    allowed,
    projectedDuePaisa,
    creditLimitPaisa,
    exceededByPaisa,
  };
}

export interface PaymentCollectionValidationInput {
  currentDuePaisa: number;
  paymentAmountPaisa: number;
  isAdvance: boolean;
}

export interface PaymentCollectionValidationResult {
  allowed: boolean;
  balanceAfterPaisa: number;
  excessAmountPaisa: number;
  reason?: string;
}

/**
 * Enforces Invariant 5: collections cannot exceed due without an explicit `isAdvance` flag.
 */
export function validateCustomerPaymentCollection(
  input: PaymentCollectionValidationInput,
): PaymentCollectionValidationResult {
  assertIntegerPaisa(input.currentDuePaisa, 'currentDuePaisa');
  assertIntegerPaisa(input.paymentAmountPaisa, 'paymentAmountPaisa');

  if (input.paymentAmountPaisa <= 0) {
    return {
      allowed: false,
      balanceAfterPaisa: input.currentDuePaisa,
      excessAmountPaisa: 0,
      reason: 'Payment amount must be greater than zero',
    };
  }

  const collectibleDue = Math.max(0, input.currentDuePaisa);
  const excessAmountPaisa = Math.max(0, input.paymentAmountPaisa - collectibleDue);
  const balanceAfterPaisa = input.currentDuePaisa - input.paymentAmountPaisa;

  if (excessAmountPaisa > 0 && !input.isAdvance) {
    return {
      allowed: false,
      balanceAfterPaisa: input.currentDuePaisa,
      excessAmountPaisa,
      reason:
        collectibleDue === 0
          ? 'Customer has no outstanding due; set isAdvance=true to record an advance payment'
          : `Payment amount (${input.paymentAmountPaisa}) exceeds outstanding due (${collectibleDue}); set isAdvance=true to record excess as advance`,
    };
  }

  return {
    allowed: true,
    balanceAfterPaisa,
    excessAmountPaisa,
  };
}

export interface AgingLedgerEntryInput {
  amountPaisa: number;
  createdAt: Date | string;
  dueDate?: Date | string | null;
}

export interface CustomerDueAgingResult {
  days0To30Paisa: number;
  days31To60Paisa: number;
  days61PlusPaisa: number;
  notDueYetPaisa: number;
  overduePaisa: number;
  overdue1To30Paisa: number;
  overdue31To60Paisa: number;
  overdue61PlusPaisa: number;
  totalDuePaisa: number;
  advanceCreditPaisa: number;
  netBalancePaisa: number;
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;

/**
 * Calculates customer due aging (0-30, 31-60, 60+ days) and credit-terms overdue buckets
 * from append-only ledger rows using FIFO credit allocation against oldest charges first.
 */
export function calculateCustomerDueAging(
  entries: readonly AgingLedgerEntryInput[],
  asOfDate: Date = new Date(),
): CustomerDueAgingResult {
  const sorted = [...entries].sort((a, b) => {
    const timeA = new Date(a.createdAt).getTime();
    const timeB = new Date(b.createdAt).getTime();
    return timeA - timeB;
  });

  let netBalancePaisa = 0;
  const charges: Array<{ remaining: number; createdAtMs: number; dueAtMs: number }> = [];
  let totalCreditsPaisa = 0;

  for (const entry of sorted) {
    assertIntegerPaisa(entry.amountPaisa, 'ledger entry amountPaisa');
    netBalancePaisa += entry.amountPaisa;
    if (entry.amountPaisa > 0) {
      const createdAtMs = new Date(entry.createdAt).getTime();
      const dueAtMs = entry.dueDate ? new Date(entry.dueDate).getTime() : createdAtMs;
      charges.push({
        remaining: entry.amountPaisa,
        createdAtMs,
        dueAtMs,
      });
    } else if (entry.amountPaisa < 0) {
      totalCreditsPaisa += Math.abs(entry.amountPaisa);
    }
  }

  if (netBalancePaisa <= 0) {
    return {
      days0To30Paisa: 0,
      days31To60Paisa: 0,
      days61PlusPaisa: 0,
      notDueYetPaisa: 0,
      overduePaisa: 0,
      overdue1To30Paisa: 0,
      overdue31To60Paisa: 0,
      overdue61PlusPaisa: 0,
      totalDuePaisa: 0,
      advanceCreditPaisa: Math.abs(netBalancePaisa),
      netBalancePaisa,
    };
  }

  // Allocate credits FIFO to oldest charges
  let creditsRemaining = totalCreditsPaisa;
  for (const charge of charges) {
    if (creditsRemaining <= 0) break;
    const applied = Math.min(charge.remaining, creditsRemaining);
    charge.remaining -= applied;
    creditsRemaining -= applied;
  }

  const asOfMs = asOfDate.getTime();
  let days0To30Paisa = 0;
  let days31To60Paisa = 0;
  let days61PlusPaisa = 0;
  let notDueYetPaisa = 0;
  let overdue1To30Paisa = 0;
  let overdue31To60Paisa = 0;
  let overdue61PlusPaisa = 0;

  for (const charge of charges) {
    if (charge.remaining <= 0) continue;
    const ageDays = Math.max(0, Math.floor((asOfMs - charge.createdAtMs) / MS_PER_DAY));
    if (ageDays <= 30) {
      days0To30Paisa += charge.remaining;
    } else if (ageDays <= 60) {
      days31To60Paisa += charge.remaining;
    } else {
      days61PlusPaisa += charge.remaining;
    }

    const daysPastDue = Math.floor((asOfMs - charge.dueAtMs) / MS_PER_DAY);
    if (daysPastDue <= 0) {
      notDueYetPaisa += charge.remaining;
    } else if (daysPastDue <= 30) {
      overdue1To30Paisa += charge.remaining;
    } else if (daysPastDue <= 60) {
      overdue31To60Paisa += charge.remaining;
    } else {
      overdue61PlusPaisa += charge.remaining;
    }
  }

  const overduePaisa = overdue1To30Paisa + overdue31To60Paisa + overdue61PlusPaisa;

  return {
    days0To30Paisa,
    days31To60Paisa,
    days61PlusPaisa,
    notDueYetPaisa,
    overduePaisa,
    overdue1To30Paisa,
    overdue31To60Paisa,
    overdue61PlusPaisa,
    totalDuePaisa: days0To30Paisa + days31To60Paisa + days61PlusPaisa,
    advanceCreditPaisa: 0,
    netBalancePaisa,
  };
}
