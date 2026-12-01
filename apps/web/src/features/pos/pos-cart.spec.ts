import { describe, expect, it } from 'vitest';
import { SalePaymentMethod } from '@dokandesk/shared';
import type { ProductListItem } from '@/lib/types';
import {
  computePosCartSummary,
  evaluatePosPayments,
  findExactBarcodeOrSkuMatch,
  generateIdempotencyKey,
  productToCartItem,
  upsertProductInCart,
} from './pos-cart';

const mockRice: ProductListItem = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Basmati Rice 5kg',
  sku: 'RICE-5KG',
  barcode: '8901234567890',
  description: null,
  costPricePaisa: 45000,
  sellingPricePaisa: 55000,
  mrpPaisa: 60000,
  vatRatePercent: 5,
  reorderLevel: 5,
  imageUrl: null,
  isActive: true,
  category: null,
  brand: null,
  unit: { id: 'u-1', name: 'Bag', code: 'bag' },
  variantsCount: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const mockOil: ProductListItem = {
  ...mockRice,
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Soybean Oil 1L',
  sku: 'OIL-1L',
  barcode: '8909998887776',
  sellingPricePaisa: 18000,
  vatRatePercent: 0,
  unit: { id: 'u-2', name: 'Bottle', code: 'btl' },
};

describe('POS cart pure helpers', () => {
  it('upserts products and increments quantity cleanly', () => {
    let cart = upsertProductInCart([], mockRice, 1);
    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(1);

    cart = upsertProductInCart(cart, mockRice, 2);
    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(3);

    cart = upsertProductInCart(cart, mockOil, 1);
    expect(cart).toHaveLength(2);
  });

  it('computes integer paisa totals with line discount, order discount, and VAT fallback', () => {
    const riceItem = {
      ...productToCartItem(mockRice, 2), // 2 * 550.00 = 1100.00 (110000 paisa), 5% VAT
      discount: { mode: 'AMOUNT' as const, value: 50 }, // -50.00 (5000 paisa)
    };
    const oilItem = {
      ...productToCartItem(mockOil, 1), // 180.00 (18000 paisa), 0% product VAT -> tenant 10% VAT
      discount: { mode: 'NONE' as const, value: 0 },
    };

    const summary = computePosCartSummary(
      [riceItem, oilItem],
      { mode: 'PERCENT', value: 10 }, // 10% order discount on net 1230.00 = 123.00 (12300 paisa)
      10,
    );

    expect(summary).not.toBeNull();
    expect(summary!.subtotalPaisa).toBe(128000);
    expect(summary!.lineDiscountPaisa).toBe(5000);
    expect(summary!.orderDiscountPaisa).toBe(12300);
    expect(summary!.totalDiscountPaisa).toBe(17300);
    expect(summary!.taxableSubtotalPaisa).toBe(110700);
    expect(summary!.totalPaisa).toBe(summary!.taxableSubtotalPaisa + summary!.vatPaisa);
  });

  it('evaluates split payments, cash change, and customer credit limit warning', () => {
    const result = evaluatePosPayments({
      totalPaisa: 100000, // 1000.00
      rows: [
        { id: '1', method: SalePaymentMethod.CASH, amountInput: '400', referenceNumber: '' },
        { id: '2', method: SalePaymentMethod.CARD, amountInput: '300', referenceNumber: 'TX-99' },
        { id: '3', method: SalePaymentMethod.DUE, amountInput: '300', referenceNumber: '' },
      ],
      tenderedCashInput: '500',
      customerCurrentDuePaisa: 80000,
      customerCreditLimitPaisa: 100000,
    });

    expect(result.isExactMatch).toBe(true);
    expect(result.cashTotalPaisa).toBe(40000);
    expect(result.changePaisa).toBe(10000);
    expect(result.dueTotalPaisa).toBe(30000);
    expect(result.creditLimitCheck?.allowed).toBe(false);
    expect(result.creditLimitCheck?.exceededByPaisa).toBe(10000);
  });

  it('matches active products by exact barcode or SKU (case-insensitive)', () => {
    expect(findExactBarcodeOrSkuMatch([mockRice, mockOil], '8901234567890')?.id).toBe(mockRice.id);
    expect(findExactBarcodeOrSkuMatch([mockRice, mockOil], 'oil-1l')?.id).toBe(mockOil.id);
    expect(findExactBarcodeOrSkuMatch([mockRice, mockOil], 'Basmati')).toBeUndefined();
  });

  it('generates unique idempotency keys', () => {
    const k1 = generateIdempotencyKey();
    const k2 = generateIdempotencyKey();
    expect(k1).toMatch(/^pos-/);
    expect(k1).not.toBe(k2);
  });
});
