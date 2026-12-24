import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';
import { serialNumberSchema } from '../warranty/warranty.js';
import {
  assertIntegerPaisa,
  calculatePercentageDiscount,
  calculateVatAmount,
  multiplyPaisaByQty,
} from '../money/money.js';

export const SaleStatus = {
  COMPLETED: 'COMPLETED',
  VOIDED: 'VOIDED',
  PARTIAL_RETURNED: 'PARTIAL_RETURNED',
  RETURNED: 'RETURNED',
} as const;
export type SaleStatus = (typeof SaleStatus)[keyof typeof SaleStatus];

export const SalePaymentMethod = {
  CASH: 'CASH',
  CARD: 'CARD',
  MOBILE_MONEY: 'MOBILE_MONEY',
  BANK_TRANSFER: 'BANK_TRANSFER',
  DUE: 'DUE',
} as const;
export type SalePaymentMethod = (typeof SalePaymentMethod)[keyof typeof SalePaymentMethod];

export const ShiftStatus = {
  OPEN: 'OPEN',
  CLOSED: 'CLOSED',
} as const;
export type ShiftStatus = (typeof ShiftStatus)[keyof typeof ShiftStatus];

export const ShiftCashMovementType = {
  CASH_IN: 'CASH_IN',
  CASH_OUT: 'CASH_OUT',
} as const;
export type ShiftCashMovementType =
  (typeof ShiftCashMovementType)[keyof typeof ShiftCashMovementType];

// ================= CHECKOUT & SALES SCHEMAS =================

export const checkoutItemSchema = z
  .object({
    productId: z.string().uuid('Invalid product ID'),
    variantId: z.string().uuid('Invalid variant ID').optional().nullable(),
    quantity: z.coerce.number().positive('Quantity must be greater than 0'),
    discountPaisa: z.coerce.number().int().nonnegative().optional(),
    discountPercent: z.coerce.number().min(0).max(100).optional(),
    serialNumbers: z.array(serialNumberSchema).optional(),
  })
  .refine((data) => !(data.discountPaisa !== undefined && data.discountPercent !== undefined), {
    message: 'Specify either discountPaisa or discountPercent per line item, not both',
  });
export type CheckoutItemInput = z.infer<typeof checkoutItemSchema>;

export const salePaymentInputSchema = z.object({
  method: z.nativeEnum(SalePaymentMethod),
  amountPaisa: z.coerce.number().int().nonnegative('Payment amount cannot be negative'),
  referenceNumber: z.string().trim().max(128).optional().nullable(),
});
export type SalePaymentInput = z.infer<typeof salePaymentInputSchema>;

export const createSaleSchema = z
  .object({
    branchId: z.string().uuid('Invalid branch ID'),
    customerId: z.string().uuid('Invalid customer ID').optional().nullable(),
    shiftId: z.string().uuid('Invalid shift ID').optional().nullable(),
    heldCartId: z.string().uuid('Invalid held cart ID').optional().nullable(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
    items: z.array(checkoutItemSchema).min(1, 'Cart must contain at least one item'),
    orderDiscountPaisa: z.coerce.number().int().nonnegative().optional(),
    orderDiscountPercent: z.coerce.number().min(0).max(100).optional(),
    payments: z.array(salePaymentInputSchema).default([]),
    tenderedCashPaisa: z.coerce.number().int().nonnegative().optional(),
    creditTermsDays: z.coerce.number().int().min(0).max(365).nullable().optional(),
    managerPin: z.string().trim().min(4).max(16).optional(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .refine(
    (data) => !(data.orderDiscountPaisa !== undefined && data.orderDiscountPercent !== undefined),
    {
      message: 'Specify either orderDiscountPaisa or orderDiscountPercent, not both',
    },
  );
export type CreateSaleInput = z.infer<typeof createSaleSchema>;

export const saleQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  cashierId: z.string().uuid().optional(),
  status: z.nativeEnum(SaleStatus).optional(),
  search: z.string().trim().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type SaleQueryInput = z.infer<typeof saleQuerySchema>;

// ================= HELD CARTS =================

export const createHeldCartSchema = z.object({
  branchId: z.string().uuid('Invalid branch ID'),
  customerId: z.string().uuid('Invalid customer ID').optional().nullable(),
  referenceNote: z.string().trim().max(128).optional().nullable(),
  items: z.array(checkoutItemSchema).min(1, 'Held cart must contain at least one item'),
  orderDiscountPaisa: z.coerce.number().int().nonnegative().optional(),
  orderDiscountPercent: z.coerce.number().min(0).max(100).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});
export type CreateHeldCartInput = z.infer<typeof createHeldCartSchema>;

export const heldCartQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
});
export type HeldCartQueryInput = z.infer<typeof heldCartQuerySchema>;

// ================= RETURNS & VOIDS =================

export const saleReturnItemInputSchema = z.object({
  saleItemId: z.string().uuid('Invalid sale item ID'),
  quantity: z.coerce.number().positive('Return quantity must be greater than 0'),
  serialNumbers: z.array(serialNumberSchema).optional(),
});
export type SaleReturnItemInput = z.infer<typeof saleReturnItemInputSchema>;

export const createSaleReturnSchema = z.object({
  items: z.array(saleReturnItemInputSchema).min(1, 'Return must include at least one item'),
  reason: z.string().trim().min(1, 'Return reason is required').max(255),
  refundMethod: z.enum(['AUTO', 'CASH', 'CARD', 'MOBILE_MONEY', 'DUE_REVERSAL']).default('AUTO'),
});
export type CreateSaleReturnInput = z.infer<typeof createSaleReturnSchema>;

export const voidSaleSchema = z.object({
  reason: z.string().trim().min(1, 'Void reason is required').max(255),
  managerPin: z.string().trim().min(4, 'Manager PIN is required').max(16),
});
export type VoidSaleInput = z.infer<typeof voidSaleSchema>;

// ================= SHIFTS (P1) =================

export const openShiftSchema = z.object({
  branchId: z.string().uuid('Invalid branch ID'),
  openingFloatPaisa: z.coerce.number().int().nonnegative('Opening float cannot be negative'),
  notes: z.string().trim().max(500).optional().nullable(),
});
export type OpenShiftInput = z.infer<typeof openShiftSchema>;

export const closeShiftSchema = z.object({
  countedCashPaisa: z.coerce.number().int().nonnegative('Counted cash cannot be negative'),
  notes: z.string().trim().max(500).optional().nullable(),
});
export type CloseShiftInput = z.infer<typeof closeShiftSchema>;

export const shiftCashMovementSchema = z.object({
  type: z.nativeEnum(ShiftCashMovementType),
  amountPaisa: z.coerce.number().int().positive('Cash movement amount must be positive'),
  reason: z.string().trim().min(1, 'Reason is required').max(255),
});
export type ShiftCashMovementInput = z.infer<typeof shiftCashMovementSchema>;

export const shiftQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  status: z.nativeEnum(ShiftStatus).optional(),
});
export type ShiftQueryInput = z.infer<typeof shiftQuerySchema>;

// ================= PURE SERVER-SIDE PRICING & INVARIANT HELPERS =================

export interface SaleLineCalculationInput {
  quantity: number;
  unitPricePaisa: number;
  vatRatePercent: number;
  promoDiscountPaisa?: number;
  discountPaisa?: number;
  discountPercent?: number;
}

export interface SaleCalculationInput {
  lines: SaleLineCalculationInput[];
  orderDiscountPaisa?: number;
  orderDiscountPercent?: number;
}

export interface ComputedSaleLine {
  quantity: number;
  unitPricePaisa: number;
  grossPaisa: number;
  promoDiscountPaisa: number;
  manualLineDiscountPaisa: number;
  lineDiscountPaisa: number;
  netBeforeOrderDiscountPaisa: number;
  allocatedOrderDiscountPaisa: number;
  taxablePaisa: number;
  vatRatePercent: number;
  vatPaisa: number;
  lineTotalPaisa: number;
}

export interface SaleCalculationResult {
  lines: ComputedSaleLine[];
  subtotalPaisa: number;
  totalPromoDiscountPaisa: number;
  manualLineDiscountPaisa: number;
  lineDiscountPaisa: number;
  orderDiscountPaisa: number;
  totalDiscountPaisa: number;
  taxableSubtotalPaisa: number;
  vatPaisa: number;
  totalPaisa: number;
  effectiveDiscountPercent: number;
  effectiveManualDiscountPercent: number;
}

/**
 * Pure server-side sale pricing calculation (Invariant 3):
 * `totalPaisa = subtotalPaisa - totalDiscountPaisa + vatPaisa`
 * All monetary arithmetic runs strictly in integer paisa.
 */
export function calculateSaleTotals(input: SaleCalculationInput): SaleCalculationResult {
  if (input.lines.length === 0) {
    throw new Error('Cannot calculate sale totals for empty cart');
  }

  // 1. Compute line gross amounts and line-level discounts
  const preliminaryLines = input.lines.map((line) => {
    assertIntegerPaisa(line.unitPricePaisa, 'unitPricePaisa');
    if (line.unitPricePaisa < 0) {
      throw new Error('unitPricePaisa cannot be negative');
    }
    if (line.quantity <= 0 || !Number.isFinite(line.quantity)) {
      throw new Error('quantity must be positive');
    }

    const grossPaisa = multiplyPaisaByQty(line.unitPricePaisa, line.quantity);
    let promoDiscountPaisa = 0;
    if (line.promoDiscountPaisa !== undefined) {
      assertIntegerPaisa(line.promoDiscountPaisa, 'line promoDiscountPaisa');
      if (line.promoDiscountPaisa < 0) {
        throw new Error('line promoDiscountPaisa cannot be negative');
      }
      promoDiscountPaisa = Math.min(grossPaisa, line.promoDiscountPaisa);
    }

    const remainingAfterPromoPaisa = grossPaisa - promoDiscountPaisa;
    let manualLineDiscountPaisa = 0;

    if (line.discountPaisa !== undefined) {
      assertIntegerPaisa(line.discountPaisa, 'line discountPaisa');
      if (line.discountPaisa < 0) {
        throw new Error('line discountPaisa cannot be negative');
      }
      manualLineDiscountPaisa = Math.min(remainingAfterPromoPaisa, line.discountPaisa);
    } else if (line.discountPercent !== undefined) {
      manualLineDiscountPaisa = calculatePercentageDiscount(
        remainingAfterPromoPaisa,
        line.discountPercent,
      );
    }

    const lineDiscountPaisa = promoDiscountPaisa + manualLineDiscountPaisa;
    const netBeforeOrderDiscountPaisa = grossPaisa - lineDiscountPaisa;
    return {
      ...line,
      grossPaisa,
      promoDiscountPaisa,
      manualLineDiscountPaisa,
      lineDiscountPaisa,
      netBeforeOrderDiscountPaisa,
    };
  });

  const subtotalPaisa = preliminaryLines.reduce((sum, l) => sum + l.grossPaisa, 0);
  const totalPromoDiscountPaisa = preliminaryLines.reduce(
    (sum, l) => sum + l.promoDiscountPaisa,
    0,
  );
  const manualLineDiscountPaisa = preliminaryLines.reduce(
    (sum, l) => sum + l.manualLineDiscountPaisa,
    0,
  );
  const totalLineDiscountPaisa = preliminaryLines.reduce((sum, l) => sum + l.lineDiscountPaisa, 0);
  const netAfterLineDiscounts = subtotalPaisa - totalLineDiscountPaisa;

  // 2. Compute order-level discount capped at remaining net amount
  let orderDiscountPaisa = 0;
  if (input.orderDiscountPaisa !== undefined) {
    assertIntegerPaisa(input.orderDiscountPaisa, 'orderDiscountPaisa');
    if (input.orderDiscountPaisa < 0) {
      throw new Error('orderDiscountPaisa cannot be negative');
    }
    orderDiscountPaisa = Math.min(netAfterLineDiscounts, input.orderDiscountPaisa);
  } else if (input.orderDiscountPercent !== undefined) {
    orderDiscountPaisa = calculatePercentageDiscount(
      netAfterLineDiscounts,
      input.orderDiscountPercent,
    );
  }

  // 3. Allocate order discount proportionally across lines so per-line VAT sums accurately
  let remainingOrderDiscount = orderDiscountPaisa;
  let remainingNetBase = netAfterLineDiscounts;

  const computedLines: ComputedSaleLine[] = preliminaryLines.map((line, idx) => {
    let allocatedOrderDiscountPaisa = 0;
    if (orderDiscountPaisa > 0 && remainingNetBase > 0) {
      if (idx === preliminaryLines.length - 1) {
        allocatedOrderDiscountPaisa = Math.min(
          line.netBeforeOrderDiscountPaisa,
          remainingOrderDiscount,
        );
      } else {
        allocatedOrderDiscountPaisa = Math.min(
          line.netBeforeOrderDiscountPaisa,
          Math.round(
            (remainingOrderDiscount * line.netBeforeOrderDiscountPaisa) / remainingNetBase,
          ),
        );
      }
      remainingOrderDiscount -= allocatedOrderDiscountPaisa;
      remainingNetBase -= line.netBeforeOrderDiscountPaisa;
    }

    const taxablePaisa = line.netBeforeOrderDiscountPaisa - allocatedOrderDiscountPaisa;
    const vatPaisa = calculateVatAmount(taxablePaisa, line.vatRatePercent);
    const lineTotalPaisa = taxablePaisa + vatPaisa;

    return {
      quantity: line.quantity,
      unitPricePaisa: line.unitPricePaisa,
      grossPaisa: line.grossPaisa,
      promoDiscountPaisa: line.promoDiscountPaisa,
      manualLineDiscountPaisa: line.manualLineDiscountPaisa,
      lineDiscountPaisa: line.lineDiscountPaisa,
      netBeforeOrderDiscountPaisa: line.netBeforeOrderDiscountPaisa,
      allocatedOrderDiscountPaisa,
      taxablePaisa,
      vatRatePercent: line.vatRatePercent,
      vatPaisa,
      lineTotalPaisa,
    };
  });

  const totalDiscountPaisa = totalLineDiscountPaisa + orderDiscountPaisa;
  const totalManualDiscountPaisa = manualLineDiscountPaisa + orderDiscountPaisa;
  const taxableSubtotalPaisa = subtotalPaisa - totalDiscountPaisa;
  const vatPaisa = computedLines.reduce((sum, l) => sum + l.vatPaisa, 0);
  const totalPaisa = taxableSubtotalPaisa + vatPaisa;
  const effectiveDiscountPercent =
    subtotalPaisa > 0 ? Number(((totalDiscountPaisa / subtotalPaisa) * 100).toFixed(4)) : 0;
  const effectiveManualDiscountPercent =
    subtotalPaisa > 0 ? Number(((totalManualDiscountPaisa / subtotalPaisa) * 100).toFixed(4)) : 0;

  return {
    lines: computedLines,
    subtotalPaisa,
    totalPromoDiscountPaisa,
    manualLineDiscountPaisa,
    lineDiscountPaisa: totalLineDiscountPaisa,
    orderDiscountPaisa,
    totalDiscountPaisa,
    taxableSubtotalPaisa,
    vatPaisa,
    totalPaisa,
    effectiveDiscountPercent,
    effectiveManualDiscountPercent,
  };
}

/**
 * Validates Invariant 4: payments on a sale sum exactly to the sale total.
 */
export function validateSalePaymentSum(
  totalPaisa: number,
  payments: ReadonlyArray<{ method: SalePaymentMethod; amountPaisa: number }>,
): { valid: boolean; sumPaisa: number; duePaisa: number; paidNonDuePaisa: number } {
  assertIntegerPaisa(totalPaisa, 'totalPaisa');

  let sumPaisa = 0;
  let duePaisa = 0;
  let paidNonDuePaisa = 0;

  for (const p of payments) {
    assertIntegerPaisa(p.amountPaisa, 'payment amountPaisa');
    if (p.amountPaisa < 0) {
      throw new Error('Payment amount cannot be negative');
    }
    sumPaisa += p.amountPaisa;
    if (p.method === SalePaymentMethod.DUE) {
      duePaisa += p.amountPaisa;
    } else {
      paidNonDuePaisa += p.amountPaisa;
    }
  }

  return {
    valid: sumPaisa === totalPaisa,
    sumPaisa,
    duePaisa,
    paidNonDuePaisa,
  };
}

/**
 * Formats sequential branch invoice number (Invariant 6).
 */
export function formatBranchInvoiceNumber(branchCode: string, sequenceNumber: number): string {
  const cleanCode = branchCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  return `${cleanCode}-${String(sequenceNumber).padStart(6, '0')}`;
}
