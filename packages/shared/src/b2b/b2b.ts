import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';
import {
  assertIntegerPaisa,
  calculateVatAmount,
  multiplyPaisaByQty,
} from '../money/money.js';
import { salePaymentInputSchema } from '../sales/sales.js';

export const QuotationStatus = {
  DRAFT: 'DRAFT',
  SENT: 'SENT',
  ACCEPTED: 'ACCEPTED',
  CONVERTED: 'CONVERTED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
} as const;
export type QuotationStatus = (typeof QuotationStatus)[keyof typeof QuotationStatus];

export const SalesOrderStatus = {
  DRAFT: 'DRAFT',
  CONFIRMED: 'CONFIRMED',
  PARTIALLY_DELIVERED: 'PARTIALLY_DELIVERED',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
} as const;
export type SalesOrderStatus = (typeof SalesOrderStatus)[keyof typeof SalesOrderStatus];

export const DeliveryChallanStatus = {
  DISPATCHED: 'DISPATCHED',
  PARTIALLY_INVOICED: 'PARTIALLY_INVOICED',
  INVOICED: 'INVOICED',
  CANCELLED: 'CANCELLED',
} as const;
export type DeliveryChallanStatus =
  (typeof DeliveryChallanStatus)[keyof typeof DeliveryChallanStatus];

// ================= CUSTOMER GROUPS =================

export const createCustomerGroupSchema = z.object({
  name: z.string().trim().min(1, 'Group name is required').max(64),
  code: z
    .string()
    .trim()
    .min(1, 'Group code is required')
    .max(32)
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9_-]/g, '_')),
  description: z.string().trim().max(500).optional().nullable(),
  defaultCreditTermsDays: z.coerce.number().int().min(0).max(365).default(0),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export type CreateCustomerGroupInput = z.infer<typeof createCustomerGroupSchema>;

export const updateCustomerGroupSchema = createCustomerGroupSchema.partial();
export type UpdateCustomerGroupInput = z.infer<typeof updateCustomerGroupSchema>;

export const customerGroupQuerySchema = offsetPaginationSchema.extend({
  search: z.string().trim().optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type CustomerGroupQueryInput = z.infer<typeof customerGroupQuerySchema>;

// ================= PRICE LISTS & TIERS =================

export const priceListItemInputSchema = z.object({
  productId: z.string().uuid('Invalid product ID'),
  variantId: z.string().uuid('Invalid variant ID').optional().nullable(),
  minQty: z.coerce.number().positive('Minimum quantity must be positive').default(1),
  unitPricePaisa: z.coerce
    .number()
    .int('Unit price must be integer paisa')
    .nonnegative('Unit price cannot be negative'),
});
export type PriceListItemInput = z.infer<typeof priceListItemInputSchema>;

export const createPriceListSchema = z.object({
  name: z.string().trim().min(1, 'Price list name is required').max(128),
  customerGroupId: z.string().uuid('Invalid customer group ID').optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  priority: z.coerce.number().int().min(-1000).max(1000).default(0),
  validFrom: z.coerce.date().optional().nullable(),
  validTo: z.coerce.date().optional().nullable(),
  isActive: z.boolean().default(true),
  items: z.array(priceListItemInputSchema).default([]),
});
export type CreatePriceListInput = z.infer<typeof createPriceListSchema>;

export const updatePriceListSchema = z.object({
  name: z.string().trim().min(1).max(128).optional(),
  customerGroupId: z.string().uuid().optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  priority: z.coerce.number().int().min(-1000).max(1000).optional(),
  validFrom: z.coerce.date().optional().nullable(),
  validTo: z.coerce.date().optional().nullable(),
  isActive: z.boolean().optional(),
});
export type UpdatePriceListInput = z.infer<typeof updatePriceListSchema>;

export const upsertPriceListItemsSchema = z.object({
  items: z.array(priceListItemInputSchema).min(1, 'At least one price tier is required'),
  replaceAll: z.boolean().default(false),
});
export type UpsertPriceListItemsInput = z.infer<typeof upsertPriceListItemsSchema>;

export const priceListQuerySchema = offsetPaginationSchema.extend({
  customerGroupId: z.string().uuid().optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  search: z.string().trim().optional(),
});
export type PriceListQueryInput = z.infer<typeof priceListQuerySchema>;

export const resolvePriceItemInputSchema = z.object({
  productId: z.string().uuid('Invalid product ID'),
  variantId: z.string().uuid('Invalid variant ID').optional().nullable(),
  quantity: z.coerce.number().positive('Quantity must be greater than 0'),
});

export const resolvePricesSchema = z.object({
  customerId: z.string().uuid('Invalid customer ID').optional().nullable(),
  customerGroupId: z.string().uuid('Invalid customer group ID').optional().nullable(),
  items: z.array(resolvePriceItemInputSchema).min(1, 'At least one item is required'),
});
export type ResolvePricesInput = z.infer<typeof resolvePricesSchema>;

// ================= QUOTATIONS & SALES ORDERS =================

export const b2bLineItemInputSchema = z
  .object({
    productId: z.string().uuid('Invalid product ID'),
    variantId: z.string().uuid('Invalid variant ID').optional().nullable(),
    quantity: z.coerce.number().positive('Quantity must be greater than 0'),
    unitPricePaisa: z.coerce.number().int().nonnegative().optional(),
    discountPaisa: z.coerce.number().int().nonnegative().optional(),
    discountPercent: z.coerce.number().min(0).max(100).optional(),
  })
  .refine((data) => !(data.discountPaisa !== undefined && data.discountPercent !== undefined), {
    message: 'Specify either discountPaisa or discountPercent per line item, not both',
  });
export type B2bLineItemInput = z.infer<typeof b2bLineItemInputSchema>;

export const createQuotationSchema = z
  .object({
    branchId: z.string().uuid('Invalid branch ID'),
    customerId: z.string().uuid('Invalid customer ID'),
    validUntil: z.coerce.date().optional().nullable(),
    creditTermsDays: z.coerce.number().int().min(0).max(365).optional().nullable(),
    items: z.array(b2bLineItemInputSchema).min(1, 'Quotation must include at least one item'),
    orderDiscountPaisa: z.coerce.number().int().nonnegative().optional(),
    orderDiscountPercent: z.coerce.number().min(0).max(100).optional(),
    notes: z.string().trim().max(1000).optional().nullable(),
    termsAndConditions: z.string().trim().max(2000).optional().nullable(),
  })
  .refine(
    (data) => !(data.orderDiscountPaisa !== undefined && data.orderDiscountPercent !== undefined),
    {
      message: 'Specify either orderDiscountPaisa or orderDiscountPercent, not both',
    },
  );
export type CreateQuotationInput = z.infer<typeof createQuotationSchema>;

export const updateQuotationSchema = z
  .object({
    validUntil: z.coerce.date().optional().nullable(),
    creditTermsDays: z.coerce.number().int().min(0).max(365).optional().nullable(),
    items: z.array(b2bLineItemInputSchema).min(1).optional(),
    orderDiscountPaisa: z.coerce.number().int().nonnegative().optional(),
    orderDiscountPercent: z.coerce.number().min(0).max(100).optional(),
    notes: z.string().trim().max(1000).optional().nullable(),
    termsAndConditions: z.string().trim().max(2000).optional().nullable(),
  })
  .refine(
    (data) => !(data.orderDiscountPaisa !== undefined && data.orderDiscountPercent !== undefined),
    {
      message: 'Specify either orderDiscountPaisa or orderDiscountPercent, not both',
    },
  );
export type UpdateQuotationInput = z.infer<typeof updateQuotationSchema>;

export const quotationQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  status: z.nativeEnum(QuotationStatus).optional(),
  search: z.string().trim().optional(),
});
export type QuotationQueryInput = z.infer<typeof quotationQuerySchema>;

export const sendQuotationSchema = z.object({
  sendEmail: z.boolean().default(false),
  recipientEmail: z.string().trim().email().optional(),
});
export type SendQuotationInput = z.infer<typeof sendQuotationSchema>;

export const convertQuotationSchema = z.object({
  expectedDeliveryDate: z.coerce.date().optional().nullable(),
  creditTermsDays: z.coerce.number().int().min(0).max(365).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});
export type ConvertQuotationInput = z.infer<typeof convertQuotationSchema>;

export const createSalesOrderSchema = z
  .object({
    branchId: z.string().uuid('Invalid branch ID'),
    customerId: z.string().uuid('Invalid customer ID'),
    expectedDeliveryDate: z.coerce.date().optional().nullable(),
    creditTermsDays: z.coerce.number().int().min(0).max(365).optional().nullable(),
    saveAsDraft: z.boolean().default(false),
    items: z.array(b2bLineItemInputSchema).min(1, 'Sales order must include at least one item'),
    orderDiscountPaisa: z.coerce.number().int().nonnegative().optional(),
    orderDiscountPercent: z.coerce.number().min(0).max(100).optional(),
    notes: z.string().trim().max(1000).optional().nullable(),
  })
  .refine(
    (data) => !(data.orderDiscountPaisa !== undefined && data.orderDiscountPercent !== undefined),
    {
      message: 'Specify either orderDiscountPaisa or orderDiscountPercent, not both',
    },
  );
export type CreateSalesOrderInput = z.infer<typeof createSalesOrderSchema>;

export const salesOrderQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  status: z.nativeEnum(SalesOrderStatus).optional(),
  search: z.string().trim().optional(),
});
export type SalesOrderQueryInput = z.infer<typeof salesOrderQuerySchema>;

export const cancelSalesOrderSchema = z.object({
  reason: z.string().trim().min(1, 'Cancellation reason is required').max(255),
});
export type CancelSalesOrderInput = z.infer<typeof cancelSalesOrderSchema>;

// ================= DELIVERY CHALLANS & INVOICE FROM CHALLANS =================

export const deliveryChallanItemInputSchema = z.object({
  salesOrderItemId: z.string().uuid('Invalid sales order item ID'),
  quantity: z.coerce.number().positive('Delivered quantity must be greater than 0'),
});
export type DeliveryChallanItemInput = z.infer<typeof deliveryChallanItemInputSchema>;

export const createDeliveryChallanSchema = z.object({
  items: z
    .array(deliveryChallanItemInputSchema)
    .min(1, 'Delivery challan must include at least one item'),
  deliveryAddress: z.string().trim().max(500).optional().nullable(),
  driverName: z.string().trim().max(128).optional().nullable(),
  vehicleNumber: z.string().trim().max(64).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});
export type CreateDeliveryChallanInput = z.infer<typeof createDeliveryChallanSchema>;

export const deliveryChallanQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  salesOrderId: z.string().uuid().optional(),
  status: z.nativeEnum(DeliveryChallanStatus).optional(),
  search: z.string().trim().optional(),
});
export type DeliveryChallanQueryInput = z.infer<typeof deliveryChallanQuerySchema>;

export const invoiceChallanItemInputSchema = z.object({
  deliveryChallanItemId: z.string().uuid('Invalid delivery challan item ID'),
  quantity: z.coerce.number().positive('Invoiced quantity must be greater than 0'),
});
export type InvoiceChallanItemInput = z.infer<typeof invoiceChallanItemInputSchema>;

export const createInvoiceFromChallansSchema = z
  .object({
    challanIds: z.array(z.string().uuid('Invalid delivery challan ID')).optional(),
    items: z.array(invoiceChallanItemInputSchema).optional(),
    creditTermsDays: z.coerce.number().int().min(0).max(365).optional().nullable(),
    payments: z.array(salePaymentInputSchema).optional(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .refine(
    (data) =>
      (data.challanIds && data.challanIds.length > 0) || (data.items && data.items.length > 0),
    {
      message: 'Provide either challanIds or explicit challan items to invoice',
    },
  );
export type CreateInvoiceFromChallansInput = z.infer<typeof createInvoiceFromChallansSchema>;

// ================= PURE B2B DOMAIN LOGIC & INVARIANT HELPERS =================

export interface TieredPriceListItemInput {
  productId: string;
  variantId?: string | null;
  minQty: number;
  unitPricePaisa: number;
}

export interface TieredPriceListInput {
  id: string;
  name?: string;
  customerGroupId: string | null;
  priority: number;
  isActive: boolean;
  validFrom?: Date | string | null;
  validTo?: Date | string | null;
  items: readonly TieredPriceListItemInput[];
}

export interface ResolveTieredUnitPriceInput {
  baseUnitPricePaisa: number;
  productId: string;
  variantId?: string | null;
  quantity: number;
  customerGroupId?: string | null;
  priceLists: readonly TieredPriceListInput[];
  asOf?: Date;
}

export type TieredPriceSource = 'GROUP_PRICE_LIST' | 'GENERAL_PRICE_LIST' | 'BASE_PRICE';

export interface ResolveTieredUnitPriceResult {
  unitPricePaisa: number;
  baseUnitPricePaisa: number;
  appliedPriceListId: string | null;
  appliedPriceListName: string | null;
  appliedMinQty: number | null;
  source: TieredPriceSource;
}

/**
 * Deterministically resolves the unit price for a product/variant and quantity:
 * 1. Active & currently valid customer-group price lists (highest priority first)
 * 2. Active & currently valid general price lists (customerGroupId = null, highest priority first)
 * 3. Fallback to product/variant base selling price.
 * Within a matching list, variant-specific tiers take precedence over product-wide tiers,
 * and the highest `minQty <= quantity` tier wins.
 */
export function resolveTieredUnitPrice(
  input: ResolveTieredUnitPriceInput,
): ResolveTieredUnitPriceResult {
  assertIntegerPaisa(input.baseUnitPricePaisa, 'baseUnitPricePaisa');
  if (input.baseUnitPricePaisa < 0) {
    throw new Error('baseUnitPricePaisa cannot be negative');
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new Error('quantity must be positive');
  }

  const nowMs = (input.asOf ?? new Date()).getTime();
  const activeLists = input.priceLists.filter((list) => {
    if (!list.isActive) return false;
    if (list.validFrom && new Date(list.validFrom).getTime() > nowMs) return false;
    if (list.validTo && new Date(list.validTo).getTime() < nowMs) return false;
    return true;
  });

  const pickBestTierFromList = (list: TieredPriceListInput): TieredPriceListItemInput | null => {
    const productItems = list.items.filter(
      (item) => item.productId === input.productId && item.minQty <= input.quantity + 1e-9,
    );
    if (productItems.length === 0) return null;

    const variantItems = input.variantId
      ? productItems.filter((item) => item.variantId === input.variantId)
      : [];
    const candidates =
      variantItems.length > 0 ? variantItems : productItems.filter((item) => !item.variantId);

    if (candidates.length === 0) return null;

    const sorted = [...candidates].sort((a, b) => {
      if (b.minQty !== a.minQty) return b.minQty - a.minQty;
      return a.unitPricePaisa - b.unitPricePaisa;
    });
    return sorted[0];
  };

  if (input.customerGroupId) {
    const groupLists = activeLists
      .filter((l) => l.customerGroupId === input.customerGroupId)
      .sort((a, b) => b.priority - a.priority);

    for (const list of groupLists) {
      const matched = pickBestTierFromList(list);
      if (matched) {
        assertIntegerPaisa(matched.unitPricePaisa, 'matched unitPricePaisa');
        return {
          unitPricePaisa: matched.unitPricePaisa,
          baseUnitPricePaisa: input.baseUnitPricePaisa,
          appliedPriceListId: list.id,
          appliedPriceListName: list.name ?? null,
          appliedMinQty: matched.minQty,
          source: 'GROUP_PRICE_LIST',
        };
      }
    }
  }

  const generalLists = activeLists
    .filter((l) => l.customerGroupId === null)
    .sort((a, b) => b.priority - a.priority);

  for (const list of generalLists) {
    const matched = pickBestTierFromList(list);
    if (matched) {
      assertIntegerPaisa(matched.unitPricePaisa, 'matched unitPricePaisa');
      return {
        unitPricePaisa: matched.unitPricePaisa,
        baseUnitPricePaisa: input.baseUnitPricePaisa,
        appliedPriceListId: list.id,
        appliedPriceListName: list.name ?? null,
        appliedMinQty: matched.minQty,
        source: 'GENERAL_PRICE_LIST',
      };
    }
  }

  return {
    unitPricePaisa: input.baseUnitPricePaisa,
    baseUnitPricePaisa: input.baseUnitPricePaisa,
    appliedPriceListId: null,
    appliedPriceListName: null,
    appliedMinQty: null,
    source: 'BASE_PRICE',
  };
}

export interface OrderDeliveryLineState {
  salesOrderItemId: string;
  orderedQuantity: number;
  deliveredQuantity: number;
  reservedQuantity: number;
}

export interface DeliveryAllocationItemResult {
  salesOrderItemId: string;
  deliverQuantity: number;
  newDeliveredQuantity: number;
  remainingToDeliverQuantity: number;
  reservationReleasedQuantity: number;
  newReservedQuantity: number;
}

export interface DeliveryAllocationPlan {
  lines: DeliveryAllocationItemResult[];
  orderCompleted: boolean;
}

function toMilliQty(qty: number): number {
  return Math.round(qty * 1000);
}

function fromMilliQty(milli: number): number {
  return Number((milli / 1000).toFixed(3));
}

/**
 * Validates partial or full delivery quantities against ordered quantities (Invariant 5),
 * computes reservation release per item, and determines whether the order is fully delivered.
 */
export function planDeliveryChallanAllocation(
  orderLines: readonly OrderDeliveryLineState[],
  requestedDeliveries: readonly { salesOrderItemId: string; quantity: number }[],
): DeliveryAllocationPlan {
  if (requestedDeliveries.length === 0) {
    throw new Error('Delivery challan must include at least one item');
  }

  const lineMap = new Map(orderLines.map((l) => [l.salesOrderItemId, l]));
  const requestedMilliByItem = new Map<string, number>();

  for (const req of requestedDeliveries) {
    if (!Number.isFinite(req.quantity) || req.quantity <= 0) {
      throw new Error('Delivery quantity must be greater than zero');
    }
    const existingMilli = requestedMilliByItem.get(req.salesOrderItemId) ?? 0;
    requestedMilliByItem.set(req.salesOrderItemId, existingMilli + toMilliQty(req.quantity));
  }

  const results: DeliveryAllocationItemResult[] = [];
  for (const [salesOrderItemId, deliverMilli] of requestedMilliByItem.entries()) {
    const deliverQuantity = fromMilliQty(deliverMilli);
    const orderLine = lineMap.get(salesOrderItemId);
    if (!orderLine) {
      throw new Error(`Sales order item ${salesOrderItemId} does not belong to this order`);
    }

    const orderedMilli = toMilliQty(orderLine.orderedQuantity);
    const deliveredMilli = toMilliQty(orderLine.deliveredQuantity);
    const remainingMilli = orderedMilli - deliveredMilli;

    if (deliverMilli > remainingMilli) {
      throw new Error(
        `Delivery quantity (${deliverQuantity}) exceeds remaining ordered quantity (${fromMilliQty(remainingMilli)})`,
      );
    }

    const newDeliveredMilli = deliveredMilli + deliverMilli;
    const reservedMilli = toMilliQty(orderLine.reservedQuantity);
    const releasedMilli = Math.min(reservedMilli, deliverMilli);
    const newReservedMilli = reservedMilli - releasedMilli;

    results.push({
      salesOrderItemId,
      deliverQuantity: fromMilliQty(deliverMilli),
      newDeliveredQuantity: fromMilliQty(newDeliveredMilli),
      remainingToDeliverQuantity: fromMilliQty(orderedMilli - newDeliveredMilli),
      reservationReleasedQuantity: fromMilliQty(releasedMilli),
      newReservedQuantity: fromMilliQty(newReservedMilli),
    });
  }

  const resultMap = new Map(results.map((r) => [r.salesOrderItemId, r]));
  const orderCompleted = orderLines.every((line) => {
    const updated = resultMap.get(line.salesOrderItemId);
    const finalDeliveredMilli = updated
      ? toMilliQty(updated.newDeliveredQuantity)
      : toMilliQty(line.deliveredQuantity);
    return finalDeliveredMilli >= toMilliQty(line.orderedQuantity);
  });

  return {
    lines: results,
    orderCompleted,
  };
}

export interface ChallanBillingLineInput {
  deliveryChallanItemId: string;
  deliveredQuantity: number;
  alreadyInvoicedQuantity: number;
  requestedBillingQuantity: number;
  unitPricePaisa: number;
  orderLineOrderedQuantity: number;
  orderLineTotalDiscountPaisa: number;
  alreadyInvoicedOrderDiscountPaisa?: number;
  vatRatePercent: number;
}

export interface ComputedChallanBillingLine {
  deliveryChallanItemId: string;
  quantity: number;
  unitPricePaisa: number;
  grossPaisa: number;
  discountPaisa: number;
  vatRatePercent: number;
  vatPaisa: number;
  lineTotalPaisa: number;
  newChallanItemInvoicedQuantity: number;
  challanItemFullyInvoiced: boolean;
}

export interface ChallanBillingSummary {
  lines: ComputedChallanBillingLine[];
  subtotalPaisa: number;
  discountPaisa: number;
  vatPaisa: number;
  totalPaisa: number;
}

/**
 * Computes partial or full invoice totals from delivery challan lines in integer paisa.
 */
export function calculateChallanInvoiceBilling(
  items: readonly ChallanBillingLineInput[],
): ChallanBillingSummary {
  if (items.length === 0) {
    throw new Error('Cannot calculate billing for empty challan item list');
  }

  const computedLines: ComputedChallanBillingLine[] = items.map((item) => {
    assertIntegerPaisa(item.unitPricePaisa, 'unitPricePaisa');
    assertIntegerPaisa(item.orderLineTotalDiscountPaisa, 'orderLineTotalDiscountPaisa');
    if (!Number.isFinite(item.requestedBillingQuantity) || item.requestedBillingQuantity <= 0) {
      throw new Error('Billing quantity must be positive');
    }

    const deliveredMilli = toMilliQty(item.deliveredQuantity);
    const invoicedMilli = toMilliQty(item.alreadyInvoicedQuantity);
    const billMilli = toMilliQty(item.requestedBillingQuantity);
    const remainingMilli = deliveredMilli - invoicedMilli;

    if (billMilli > remainingMilli) {
      throw new Error(
        `Invoiced quantity (${item.requestedBillingQuantity}) exceeds unbilled delivered quantity (${fromMilliQty(remainingMilli)})`,
      );
    }

    const grossPaisa = multiplyPaisaByQty(item.unitPricePaisa, item.requestedBillingQuantity);
    const orderedMilli = toMilliQty(item.orderLineOrderedQuantity);
    const priorDiscount = item.alreadyInvoicedOrderDiscountPaisa ?? 0;
    const remainingOrderDiscount = Math.max(0, item.orderLineTotalDiscountPaisa - priorDiscount);

    let discountPaisa = 0;
    if (item.orderLineTotalDiscountPaisa > 0 && orderedMilli > 0) {
      const proportional = Math.round(
        (item.orderLineTotalDiscountPaisa * billMilli) / orderedMilli,
      );
      discountPaisa = Math.min(grossPaisa, remainingOrderDiscount, proportional);
    }

    const taxablePaisa = grossPaisa - discountPaisa;
    const vatPaisa = calculateVatAmount(taxablePaisa, item.vatRatePercent);
    const lineTotalPaisa = taxablePaisa + vatPaisa;
    const newInvoicedMilli = invoicedMilli + billMilli;

    return {
      deliveryChallanItemId: item.deliveryChallanItemId,
      quantity: fromMilliQty(billMilli),
      unitPricePaisa: item.unitPricePaisa,
      grossPaisa,
      discountPaisa,
      vatRatePercent: item.vatRatePercent,
      vatPaisa,
      lineTotalPaisa,
      newChallanItemInvoicedQuantity: fromMilliQty(newInvoicedMilli),
      challanItemFullyInvoiced: newInvoicedMilli >= deliveredMilli,
    };
  });

  const subtotalPaisa = computedLines.reduce((s, l) => s + l.grossPaisa, 0);
  const discountPaisa = computedLines.reduce((s, l) => s + l.discountPaisa, 0);
  const vatPaisa = computedLines.reduce((s, l) => s + l.vatPaisa, 0);
  const totalPaisa = computedLines.reduce((s, l) => s + l.lineTotalPaisa, 0);

  return {
    lines: computedLines,
    subtotalPaisa,
    discountPaisa,
    vatPaisa,
    totalPaisa,
  };
}

/**
 * Adds credit terms days to an invoice date to compute the due date.
 */
export function calculateCreditTermsDueDate(invoiceDate: Date, creditTermsDays: number): Date {
  if (!Number.isInteger(creditTermsDays) || creditTermsDays < 0) {
    throw new Error('creditTermsDays must be a non-negative integer');
  }
  const due = new Date(invoiceDate.getTime() + creditTermsDays * 24 * 60 * 60 * 1000);
  return due;
}
