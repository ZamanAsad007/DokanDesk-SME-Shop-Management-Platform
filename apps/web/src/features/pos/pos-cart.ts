import {
  SalePaymentMethod,
  calculateSaleTotals,
  checkCustomerCreditLimit,
  toPaisa,
  validateSalePaymentSum,
  type CheckoutItemInput,
  type CreditLimitCheckResult,
  type SaleCalculationResult,
  type SalePaymentInput,
} from '@dokandesk/shared';
import type { ProductListItem } from '@/lib/types';

export type DiscountMode = 'NONE' | 'AMOUNT' | 'PERCENT';

export interface PosDiscountConfig {
  mode: DiscountMode;
  /** Major currency amount (e.g. 50 for 50 BDT) when mode='AMOUNT', or 0..100 when mode='PERCENT'. */
  value: number;
}

export interface PosCartItem {
  productId: string;
  variantId?: string | null;
  name: string;
  sku: string;
  barcode?: string | null;
  unitCode: string;
  baseUnitPricePaisa?: number;
  unitPricePaisa: number;
  appliedPriceListName?: string | null;
  promoDiscountPaisa?: number;
  isBundle?: boolean;
  isSerialTracked?: boolean;
  warrantyMonths?: number;
  serialNumbers?: string[];
  productVatRatePercent: number;
  quantity: number;
  discount: PosDiscountConfig;
}

export interface PosPaymentRow {
  id: string;
  method: SalePaymentMethod;
  amountInput: string;
  referenceNumber: string;
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pos-${crypto.randomUUID()}`;
  }
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function resolveEffectiveVatRate(
  productVatRatePercent: number,
  tenantVatRatePercent: number,
): number {
  return productVatRatePercent > 0 ? productVatRatePercent : tenantVatRatePercent;
}

export function productToCartItem(product: ProductListItem, quantity = 1): PosCartItem {
  return {
    productId: product.id,
    variantId: null,
    name: product.name,
    sku: product.sku,
    barcode: product.barcode,
    unitCode: product.unit.code,
    baseUnitPricePaisa: product.sellingPricePaisa,
    unitPricePaisa: product.sellingPricePaisa,
    appliedPriceListName: null,
    promoDiscountPaisa: 0,
    isBundle: Boolean(product.isBundle),
    isSerialTracked: Boolean(product.isSerialTracked),
    warrantyMonths: product.warrantyMonths ?? 0,
    serialNumbers: [],
    productVatRatePercent: product.vatRatePercent,
    quantity,
    discount: { mode: 'NONE', value: 0 },
  };
}

export function upsertProductInCart(
  items: PosCartItem[],
  product: ProductListItem,
  incrementQty = 1,
): PosCartItem[] {
  const idx = items.findIndex((i) => i.productId === product.id && !i.variantId);
  if (idx === -1) {
    return [...items, productToCartItem(product, incrementQty)];
  }
  return items.map((item, i) =>
    i === idx
      ? {
          ...item,
          quantity: Number((item.quantity + incrementQty).toFixed(3)),
        }
      : item,
  );
}

export function discountConfigToDtoFields(discount: PosDiscountConfig): {
  discountPaisa?: number;
  discountPercent?: number;
} {
  if (discount.mode === 'NONE' || !Number.isFinite(discount.value) || discount.value <= 0) {
    return {};
  }
  if (discount.mode === 'AMOUNT') {
    return { discountPaisa: Math.max(0, toPaisa(discount.value)) };
  }
  return { discountPercent: Math.min(100, Math.max(0, Number(discount.value.toFixed(2)))) };
}

export function toCheckoutItems(items: PosCartItem[]): CheckoutItemInput[] {
  return items.map((item) => ({
    productId: item.productId,
    ...(item.variantId ? { variantId: item.variantId } : {}),
    quantity: item.quantity,
    ...(item.serialNumbers && item.serialNumbers.length > 0
      ? { serialNumbers: item.serialNumbers }
      : {}),
    ...discountConfigToDtoFields(item.discount),
  }));
}

export function computePosCartSummary(
  items: PosCartItem[],
  orderDiscount: PosDiscountConfig,
  tenantVatRatePercent: number,
): SaleCalculationResult | null {
  if (items.length === 0) return null;

  const orderDisc = discountConfigToDtoFields(orderDiscount);

  return calculateSaleTotals({
    lines: items.map((item) => {
      const lineDisc = discountConfigToDtoFields(item.discount);
      return {
        quantity: item.quantity,
        unitPricePaisa: item.unitPricePaisa,
        vatRatePercent: resolveEffectiveVatRate(item.productVatRatePercent, tenantVatRatePercent),
        promoDiscountPaisa: item.promoDiscountPaisa ?? 0,
        ...(lineDisc.discountPaisa !== undefined ? { discountPaisa: lineDisc.discountPaisa } : {}),
        ...(lineDisc.discountPercent !== undefined
          ? { discountPercent: lineDisc.discountPercent }
          : {}),
      };
    }),
    ...(orderDisc.discountPaisa !== undefined ? { orderDiscountPaisa: orderDisc.discountPaisa } : {}),
    ...(orderDisc.discountPercent !== undefined
      ? { orderDiscountPercent: orderDisc.discountPercent }
      : {}),
  });
}

export function findExactBarcodeOrSkuMatch(
  products: readonly ProductListItem[],
  query: string,
): ProductListItem | undefined {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return undefined;

  const byBarcode = products.find(
    (p) => p.isActive && p.barcode && p.barcode.trim().toLowerCase() === normalized,
  );
  if (byBarcode) return byBarcode;

  return products.find((p) => p.isActive && p.sku.trim().toLowerCase() === normalized);
}

export function parseCurrencyInputToPaisa(input: string): number {
  const trimmed = input.trim();
  if (!trimmed) return 0;
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  try {
    return toPaisa(numeric);
  } catch {
    return 0;
  }
}

export function buildSalePaymentsPayload(rows: readonly PosPaymentRow[]): SalePaymentInput[] {
  return rows
    .map((row) => ({
      method: row.method,
      amountPaisa: parseCurrencyInputToPaisa(row.amountInput),
      ...(row.referenceNumber.trim() ? { referenceNumber: row.referenceNumber.trim() } : {}),
    }))
    .filter((p) => p.amountPaisa > 0);
}

export interface PaymentEvaluation {
  payments: SalePaymentInput[];
  sumPaisa: number;
  remainingPaisa: number;
  excessPaisa: number;
  isExactMatch: boolean;
  cashTotalPaisa: number;
  dueTotalPaisa: number;
  paidNonDuePaisa: number;
  tenderedCashPaisa: number | undefined;
  changePaisa: number;
  creditLimitCheck: CreditLimitCheckResult | null;
}

export function evaluatePosPayments(params: {
  totalPaisa: number;
  rows: readonly PosPaymentRow[];
  tenderedCashInput: string;
  customerCurrentDuePaisa?: number;
  customerCreditLimitPaisa?: number | null;
}): PaymentEvaluation {
  const rawPayments = params.rows.map((row) => ({
    method: row.method,
    amountPaisa: parseCurrencyInputToPaisa(row.amountInput),
    ...(row.referenceNumber.trim() ? { referenceNumber: row.referenceNumber.trim() } : {}),
  }));

  const validation = validateSalePaymentSum(params.totalPaisa, rawPayments);
  const cashTotalPaisa = rawPayments
    .filter((p) => p.method === SalePaymentMethod.CASH)
    .reduce((sum, p) => sum + p.amountPaisa, 0);

  const parsedTendered = params.tenderedCashInput.trim()
    ? parseCurrencyInputToPaisa(params.tenderedCashInput)
    : undefined;

  const tenderedCashPaisa =
    cashTotalPaisa > 0 && parsedTendered !== undefined ? parsedTendered : undefined;
  const changePaisa =
    tenderedCashPaisa !== undefined && tenderedCashPaisa >= cashTotalPaisa
      ? tenderedCashPaisa - cashTotalPaisa
      : 0;

  const creditLimitCheck =
    validation.duePaisa > 0 && params.customerCurrentDuePaisa !== undefined
      ? checkCustomerCreditLimit({
          currentDuePaisa: params.customerCurrentDuePaisa,
          creditLimitPaisa: params.customerCreditLimitPaisa,
          additionalDuePaisa: validation.duePaisa,
        })
      : null;

  const nonZeroPayments =
    params.totalPaisa === 0
      ? [{ method: SalePaymentMethod.CASH, amountPaisa: 0 }]
      : rawPayments.filter((p) => p.amountPaisa > 0);

  return {
    payments: nonZeroPayments,
    sumPaisa: validation.sumPaisa,
    remainingPaisa: Math.max(0, params.totalPaisa - validation.sumPaisa),
    excessPaisa: Math.max(0, validation.sumPaisa - params.totalPaisa),
    isExactMatch: validation.valid,
    cashTotalPaisa,
    dueTotalPaisa: validation.duePaisa,
    paidNonDuePaisa: validation.paidNonDuePaisa,
    tenderedCashPaisa,
    changePaisa,
    creditLimitCheck,
  };
}
