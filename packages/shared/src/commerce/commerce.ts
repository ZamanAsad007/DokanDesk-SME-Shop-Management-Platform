import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';
import { assertIntegerPaisa, calculateVatAmount, multiplyPaisaByQty } from '../money/money.js';
import { salePaymentInputSchema } from '../sales/sales.js';

// ================= ENUMS =================

export const OnlineOrderSource = {
  PUBLIC_CATALOG: 'PUBLIC_CATALOG',
  PUBLIC_API: 'PUBLIC_API',
  FACEBOOK: 'FACEBOOK',
  INSTAGRAM: 'INSTAGRAM',
  WHATSAPP: 'WHATSAPP',
  PHONE: 'PHONE',
  OTHER: 'OTHER',
} as const;
export type OnlineOrderSource = (typeof OnlineOrderSource)[keyof typeof OnlineOrderSource];

export const OnlineOrderStatus = {
  PENDING: 'PENDING',
  CONFIRMED: 'CONFIRMED',
  INVOICED: 'INVOICED',
  CANCELLED: 'CANCELLED',
} as const;
export type OnlineOrderStatus = (typeof OnlineOrderStatus)[keyof typeof OnlineOrderStatus];

export const ShipmentStatus = {
  PENDING: 'PENDING',
  PICKED: 'PICKED',
  IN_TRANSIT: 'IN_TRANSIT',
  DELIVERED: 'DELIVERED',
  RETURNED: 'RETURNED',
} as const;
export type ShipmentStatus = (typeof ShipmentStatus)[keyof typeof ShipmentStatus];

export const CodStatus = {
  NOT_APPLICABLE: 'NOT_APPLICABLE',
  PENDING_COLLECTION: 'PENDING_COLLECTION',
  COLLECTED: 'COLLECTED',
  PARTIALLY_REMITTED: 'PARTIALLY_REMITTED',
  REMITTED: 'REMITTED',
  DISPUTED: 'DISPUTED',
  CANCELLED: 'CANCELLED',
} as const;
export type CodStatus = (typeof CodStatus)[keyof typeof CodStatus];

export const CodDisputeStatus = {
  NONE: 'NONE',
  OPEN: 'OPEN',
  RESOLVED: 'RESOLVED',
} as const;
export type CodDisputeStatus = (typeof CodDisputeStatus)[keyof typeof CodDisputeStatus];

export const CourierProviderCode = {
  STEADFAST_MOCK: 'STEADFAST_MOCK',
  PATHAO_MOCK: 'PATHAO_MOCK',
  SELF_DELIVERY: 'SELF_DELIVERY',
} as const;
export type CourierProviderCode = (typeof CourierProviderCode)[keyof typeof CourierProviderCode];

// ================= PUBLIC CATALOG & ORDER REQUEST SCHEMAS =================

export const publicCatalogQuerySchema = offsetPaginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  categoryId: z.string().uuid('Invalid category ID').optional(),
});
export type PublicCatalogQueryInput = z.infer<typeof publicCatalogQuerySchema>;

export const publicOrderItemInputSchema = z.object({
  productId: z.string().uuid('Invalid product ID'),
  variantId: z.string().uuid('Invalid variant ID').optional().nullable(),
  quantity: z.coerce.number().positive('Quantity must be greater than 0').max(1000),
});
export type PublicOrderItemInput = z.infer<typeof publicOrderItemInputSchema>;

export const submitPublicOrderSchema = z.object({
  branchId: z.string().uuid('Invalid branch ID').optional().nullable(),
  customerName: z.string().trim().min(1, 'Customer name is required').max(128),
  customerPhone: z
    .string()
    .trim()
    .min(6, 'Valid phone number is required')
    .max(32)
    .regex(/^[0-9+\-\s()]+$/, 'Invalid phone number format'),
  customerEmail: z
    .string()
    .trim()
    .email('Invalid email address')
    .max(191)
    .optional()
    .nullable()
    .or(z.literal(''))
    .transform((v) => (v === '' ? null : v)),
  deliveryAddress: z.string().trim().min(3, 'Delivery address is required').max(500),
  deliveryArea: z.string().trim().max(128).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(publicOrderItemInputSchema)
    .min(1, 'Please add at least one product')
    .max(50, 'Maximum 50 line items per online order'),
  // CAPTCHA-style honeypot fields: bots auto-fill hidden fields; humans leave them blank.
  website: z.string().max(200).optional().nullable(),
  honeypot: z.string().max(200).optional().nullable(),
});
export type SubmitPublicOrderInput = z.infer<typeof submitPublicOrderSchema>;

// ================= ONLINE ORDERS INBOX SCHEMAS =================

export const onlineOrderItemInputSchema = z.object({
  productId: z.string().uuid('Invalid product ID'),
  variantId: z.string().uuid('Invalid variant ID').optional().nullable(),
  quantity: z.coerce.number().positive('Quantity must be positive').max(10000),
  unitPricePaisa: z.coerce.number().int().nonnegative().optional(),
  discountPaisa: z.coerce.number().int().nonnegative().default(0),
});
export type OnlineOrderItemInput = z.infer<typeof onlineOrderItemInputSchema>;

export const createOnlineOrderSchema = z.object({
  branchId: z.string().uuid('Invalid branch ID').optional().nullable(),
  customerId: z.string().uuid('Invalid customer ID').optional().nullable(),
  source: z.nativeEnum(OnlineOrderSource).default(OnlineOrderSource.FACEBOOK),
  customerName: z.string().trim().min(1, 'Customer name is required').max(128),
  customerPhone: z.string().trim().min(6, 'Valid phone number is required').max(32),
  customerEmail: z
    .string()
    .trim()
    .email('Invalid email address')
    .max(191)
    .optional()
    .nullable()
    .or(z.literal(''))
    .transform((v) => (v === '' ? null : v)),
  deliveryAddress: z.string().trim().min(3, 'Delivery address is required').max(500),
  deliveryArea: z.string().trim().max(128).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  isCod: z.boolean().default(true),
  discountPaisa: z.coerce.number().int().nonnegative().default(0),
  deliveryChargePaisa: z.coerce.number().int().nonnegative().default(0),
  items: z.array(onlineOrderItemInputSchema).min(1, 'At least one item is required').max(100),
});
export type CreateOnlineOrderInput = z.infer<typeof createOnlineOrderSchema>;

export const updateOnlineOrderSchema = z.object({
  branchId: z.string().uuid('Invalid branch ID').optional(),
  customerId: z.string().uuid('Invalid customer ID').optional().nullable(),
  source: z.nativeEnum(OnlineOrderSource).optional(),
  customerName: z.string().trim().min(1).max(128).optional(),
  customerPhone: z.string().trim().min(6).max(32).optional(),
  customerEmail: z
    .string()
    .trim()
    .email()
    .max(191)
    .optional()
    .nullable()
    .or(z.literal(''))
    .transform((v) => (v === '' ? null : v)),
  deliveryAddress: z.string().trim().min(3).max(500).optional(),
  deliveryArea: z.string().trim().max(128).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  isCod: z.boolean().optional(),
  discountPaisa: z.coerce.number().int().nonnegative().optional(),
  deliveryChargePaisa: z.coerce.number().int().nonnegative().optional(),
  items: z.array(onlineOrderItemInputSchema).min(1).max(100).optional(),
});
export type UpdateOnlineOrderInput = z.infer<typeof updateOnlineOrderSchema>;

export const onlineOrderQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  status: z.nativeEnum(OnlineOrderStatus).optional(),
  source: z.nativeEnum(OnlineOrderSource).optional(),
  isCod: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  search: z.string().trim().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type OnlineOrderQueryInput = z.infer<typeof onlineOrderQuerySchema>;

export const cancelOnlineOrderSchema = z.object({
  reason: z.string().trim().min(1, 'Cancellation reason is required').max(255),
});
export type CancelOnlineOrderInput = z.infer<typeof cancelOnlineOrderSchema>;

export const convertOnlineOrderToInvoiceSchema = z.object({
  branchId: z.string().uuid('Invalid branch ID').optional(),
  shiftId: z.string().uuid('Invalid shift ID').optional().nullable(),
  payments: z.array(salePaymentInputSchema).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});
export type ConvertOnlineOrderToInvoiceInput = z.infer<typeof convertOnlineOrderToInvoiceSchema>;

// ================= COURIER & SHIPMENT SCHEMAS =================

export const upsertCourierProviderConfigSchema = z.object({
  providerCode: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9_-]/g, '_')),
  displayName: z.string().trim().min(1).max(64),
  isActive: z.boolean().default(true),
  defaultChargePaisa: z.coerce.number().int().nonnegative().default(0),
  webhookSecret: z.string().trim().max(128).optional().nullable(),
});
export type UpsertCourierProviderConfigInput = z.infer<typeof upsertCourierProviderConfigSchema>;

export const createShipmentSchema = z
  .object({
    onlineOrderId: z.string().uuid('Invalid online order ID').optional().nullable(),
    saleId: z.string().uuid('Invalid sale ID').optional().nullable(),
    branchId: z.string().uuid('Invalid branch ID').optional().nullable(),
    providerCode: z
      .string()
      .trim()
      .min(2)
      .max(32)
      .default(CourierProviderCode.STEADFAST_MOCK)
      .transform((v) => v.toUpperCase()),
    recipientName: z.string().trim().min(1).max(128).optional(),
    recipientPhone: z.string().trim().min(6).max(32).optional(),
    deliveryAddress: z.string().trim().min(3).max(500).optional(),
    deliveryArea: z.string().trim().max(128).optional().nullable(),
    codExpectedPaisa: z.coerce.number().int().nonnegative().optional(),
    courierFeePaisa: z.coerce.number().int().nonnegative().optional(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .refine((data) => Boolean(data.onlineOrderId || data.saleId), {
    message: 'Either onlineOrderId or saleId must be provided',
  });
export type CreateShipmentInput = z.infer<typeof createShipmentSchema>;

export const shipmentQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  providerCode: z.string().trim().optional(),
  status: z.nativeEnum(ShipmentStatus).optional(),
  codStatus: z.nativeEnum(CodStatus).optional(),
  disputeStatus: z.nativeEnum(CodDisputeStatus).optional(),
  search: z.string().trim().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type ShipmentQueryInput = z.infer<typeof shipmentQuerySchema>;

export const simulateCourierWebhookSchema = z.object({
  status: z.nativeEnum(ShipmentStatus),
  codCollectedPaisa: z.coerce.number().int().nonnegative().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  eventTime: z.coerce.date().optional(),
});
export type SimulateCourierWebhookInput = z.infer<typeof simulateCourierWebhookSchema>;

export const courierWebhookPayloadSchema = z.object({
  trackingCode: z.string().trim().min(1, 'Tracking code is required').max(128),
  status: z.string().trim().min(1, 'Status is required').max(64),
  codCollectedPaisa: z.coerce.number().int().nonnegative().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  eventTime: z.string().optional(),
});
export type CourierWebhookPayloadInput = z.infer<typeof courierWebhookPayloadSchema>;

// ================= COD RECONCILIATION & DISPUTES SCHEMAS =================

export const codReconciliationQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  providerCode: z.string().trim().optional(),
  codStatus: z.nativeEnum(CodStatus).optional(),
  disputeStatus: z.nativeEnum(CodDisputeStatus).optional(),
  onlyMismatches: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  search: z.string().trim().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type CodReconciliationQueryInput = z.infer<typeof codReconciliationQuerySchema>;

export const codRemittanceItemInputSchema = z.object({
  shipmentId: z.string().uuid('Invalid shipment ID'),
  remittedPaisa: z.coerce.number().int().positive('Remitted amount must be positive'),
  courierFeePaisa: z.coerce.number().int().nonnegative().default(0),
});
export type CodRemittanceItemInput = z.infer<typeof codRemittanceItemInputSchema>;

export const createCodRemittanceSchema = z.object({
  providerCode: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .transform((v) => v.toUpperCase()),
  moneyAccountId: z.string().uuid('Invalid money account ID'),
  branchId: z.string().uuid('Invalid branch ID').optional().nullable(),
  referenceNumber: z.string().trim().max(128).optional().nullable(),
  remittedAt: z.coerce.date().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  items: z.array(codRemittanceItemInputSchema).min(1, 'Select at least one shipment').max(200),
});
export type CreateCodRemittanceInput = z.infer<typeof createCodRemittanceSchema>;

export const codRemittanceQuerySchema = offsetPaginationSchema.extend({
  providerCode: z.string().trim().optional(),
  branchId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type CodRemittanceQueryInput = z.infer<typeof codRemittanceQuerySchema>;

export const openCodDisputeSchema = z.object({
  reason: z.string().trim().min(3, 'Dispute reason is required').max(500),
  expectedPaisa: z.coerce.number().int().nonnegative().optional(),
  actualPaisa: z.coerce.number().int().nonnegative().optional(),
});
export type OpenCodDisputeInput = z.infer<typeof openCodDisputeSchema>;

export const resolveCodDisputeSchema = z.object({
  resolution: z.string().trim().min(3, 'Resolution notes are required').max(500),
  adjustedCollectedPaisa: z.coerce.number().int().nonnegative().optional(),
  markAsRemitted: z.boolean().default(false),
});
export type ResolveCodDisputeInput = z.infer<typeof resolveCodDisputeSchema>;

// ================= PURE DOMAIN HELPERS =================

export interface OnlineOrderLineCalculationInput {
  quantity: number;
  unitPricePaisa: number;
  discountPaisa?: number;
  vatRatePercent?: number;
}

export interface OnlineOrderCalculationResult {
  subtotalPaisa: number;
  lineDiscountPaisa: number;
  orderDiscountPaisa: number;
  totalDiscountPaisa: number;
  vatPaisa: number;
  deliveryChargePaisa: number;
  totalPaisa: number;
  lines: Array<{
    grossPaisa: number;
    discountPaisa: number;
    vatPaisa: number;
    lineTotalPaisa: number;
  }>;
}

export function calculateOnlineOrderTotals(input: {
  lines: OnlineOrderLineCalculationInput[];
  orderDiscountPaisa?: number;
  deliveryChargePaisa?: number;
}): OnlineOrderCalculationResult {
  if (input.lines.length === 0) {
    throw new Error('Order must contain at least one line item');
  }

  let subtotalPaisa = 0;
  let lineDiscountPaisa = 0;

  const computedLines = input.lines.map((line) => {
    if (line.quantity <= 0) {
      throw new Error('Quantity must be positive');
    }
    assertIntegerPaisa(line.unitPricePaisa, 'unitPricePaisa');
    const grossPaisa = multiplyPaisaByQty(line.unitPricePaisa, line.quantity);
    const discountPaisa = line.discountPaisa ?? 0;
    assertIntegerPaisa(discountPaisa, 'discountPaisa');
    if (discountPaisa < 0 || discountPaisa > grossPaisa) {
      throw new Error('Line discount cannot be negative or exceed line subtotal');
    }

    const netBeforeOrderDiscount = grossPaisa - discountPaisa;
    subtotalPaisa += grossPaisa;
    lineDiscountPaisa += discountPaisa;

    return {
      grossPaisa,
      discountPaisa,
      netBeforeOrderDiscount,
      vatRatePercent: line.vatRatePercent ?? 0,
    };
  });

  const netSubtotalAfterLines = subtotalPaisa - lineDiscountPaisa;
  const orderDiscountPaisa = input.orderDiscountPaisa ?? 0;
  assertIntegerPaisa(orderDiscountPaisa, 'orderDiscountPaisa');
  if (orderDiscountPaisa < 0 || orderDiscountPaisa > netSubtotalAfterLines) {
    throw new Error('Order discount cannot be negative or exceed net subtotal');
  }

  const deliveryChargePaisa = input.deliveryChargePaisa ?? 0;
  assertIntegerPaisa(deliveryChargePaisa, 'deliveryChargePaisa');
  if (deliveryChargePaisa < 0) {
    throw new Error('Delivery charge cannot be negative');
  }

  let remainingOrderDiscount = orderDiscountPaisa;
  let totalVatPaisa = 0;

  const finalLines = computedLines.map((line, index) => {
    let allocatedOrderDiscount = 0;
    if (orderDiscountPaisa > 0 && netSubtotalAfterLines > 0) {
      if (index === computedLines.length - 1) {
        allocatedOrderDiscount = remainingOrderDiscount;
      } else {
        allocatedOrderDiscount = Math.round(
          (orderDiscountPaisa * line.netBeforeOrderDiscount) / netSubtotalAfterLines,
        );
        remainingOrderDiscount -= allocatedOrderDiscount;
      }
    }

    const taxableBase = Math.max(0, line.netBeforeOrderDiscount - allocatedOrderDiscount);
    const vatPaisa = calculateVatAmount(taxableBase, line.vatRatePercent);
    totalVatPaisa += vatPaisa;

    return {
      grossPaisa: line.grossPaisa,
      discountPaisa: line.discountPaisa + allocatedOrderDiscount,
      vatPaisa,
      lineTotalPaisa: taxableBase + vatPaisa,
    };
  });

  const totalDiscountPaisa = lineDiscountPaisa + orderDiscountPaisa;
  const goodsTotalPaisa = subtotalPaisa - totalDiscountPaisa + totalVatPaisa;
  const totalPaisa = goodsTotalPaisa + deliveryChargePaisa;

  return {
    subtotalPaisa,
    lineDiscountPaisa,
    orderDiscountPaisa,
    totalDiscountPaisa,
    vatPaisa: totalVatPaisa,
    deliveryChargePaisa,
    totalPaisa,
    lines: finalLines,
  };
}

const VALID_SHIPMENT_TRANSITIONS: Record<ShipmentStatus, readonly ShipmentStatus[]> = {
  [ShipmentStatus.PENDING]: [
    ShipmentStatus.PICKED,
    ShipmentStatus.IN_TRANSIT,
    ShipmentStatus.DELIVERED,
    ShipmentStatus.RETURNED,
  ],
  [ShipmentStatus.PICKED]: [
    ShipmentStatus.IN_TRANSIT,
    ShipmentStatus.DELIVERED,
    ShipmentStatus.RETURNED,
  ],
  [ShipmentStatus.IN_TRANSIT]: [ShipmentStatus.DELIVERED, ShipmentStatus.RETURNED],
  [ShipmentStatus.DELIVERED]: [],
  [ShipmentStatus.RETURNED]: [],
};

export function canTransitionShipmentStatus(from: ShipmentStatus, to: ShipmentStatus): boolean {
  if (from === to) return true;
  return VALID_SHIPMENT_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Checks whether a CAPTCHA-style honeypot field was populated (indicating automated bot submission).
 */
export function isHoneypotTriggered(
  website?: string | null,
  honeypot?: string | null,
): boolean {
  return Boolean((website && website.trim().length > 0) || (honeypot && honeypot.trim().length > 0));
}

export interface CodShipmentMetricsInput {
  status: ShipmentStatus;
  codStatus: CodStatus;
  disputeStatus: CodDisputeStatus;
  codExpectedPaisa: number;
  codCollectedPaisa: number;
  codRemittedPaisa: number;
  courierFeePaisa: number;
}

export interface CodShipmentMetrics {
  pendingCollectionPaisa: number;
  pendingRemittancePaisa: number;
  collectionVariancePaisa: number;
  remittanceVariancePaisa: number;
  hasMismatch: boolean;
}

export function calculateCodShipmentMetrics(input: CodShipmentMetricsInput): CodShipmentMetrics {
  const isReturned = input.status === ShipmentStatus.RETURNED || input.codStatus === CodStatus.CANCELLED;
  const isDelivered = input.status === ShipmentStatus.DELIVERED;

  const pendingCollectionPaisa =
    !isReturned && !isDelivered && input.codExpectedPaisa > 0
      ? Math.max(0, input.codExpectedPaisa - input.codCollectedPaisa)
      : 0;

  const pendingRemittancePaisa =
    !isReturned && input.codCollectedPaisa > input.codRemittedPaisa
      ? input.codCollectedPaisa - input.codRemittedPaisa
      : 0;

  const collectionVariancePaisa = isDelivered
    ? input.codExpectedPaisa - input.codCollectedPaisa
    : 0;

  const remittanceVariancePaisa =
    input.codStatus === CodStatus.REMITTED
      ? input.codCollectedPaisa - input.codRemittedPaisa
      : 0;

  const hasMismatch =
    input.disputeStatus === CodDisputeStatus.OPEN ||
    collectionVariancePaisa !== 0 ||
    remittanceVariancePaisa !== 0;

  return {
    pendingCollectionPaisa,
    pendingRemittancePaisa,
    collectionVariancePaisa,
    remittanceVariancePaisa,
    hasMismatch,
  };
}
