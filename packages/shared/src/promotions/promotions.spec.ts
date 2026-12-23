import { describe, it, expect } from 'vitest';
import {
  applyPromotions,
  calculateBundleAvailableStock,
  isPromotionActiveAt,
  PromotionScope,
  PromotionType,
  type PromotionCartInput,
  type PromotionRule,
} from './promotions.js';
import { calculateSaleTotals } from '../sales/sales.js';

const CAT_DRINKS = '11111111-1111-4111-8111-111111111111';
const CAT_SNACKS = '22222222-2222-4222-8222-222222222222';
const BRAND_A = '33333333-3333-4333-8333-333333333333';
const PROD_1 = '44444444-4444-4444-8444-444444444441';
const PROD_2 = '44444444-4444-4444-8444-444444444442';
const PROD_3 = '44444444-4444-4444-8444-444444444443';

describe('Phase 24 Promotions Engine & Bundles', () => {
  it('applies percentage, amount, category/brand, and min-cart promotions accurately', () => {
    const cart: PromotionCartInput = {
      lines: [
        {
          productId: PROD_1,
          categoryId: CAT_DRINKS,
          brandId: BRAND_A,
          quantity: 2,
          unitPricePaisa: 10000, // 20,000
        },
        {
          productId: PROD_2,
          categoryId: CAT_SNACKS,
          brandId: null,
          quantity: 1,
          unitPricePaisa: 15000, // 15,000
        },
      ],
    };

    const promos: PromotionRule[] = [
      {
        id: 'promo-cat',
        name: '10% Off Drinks',
        type: PromotionType.PERCENTAGE_OFF,
        scope: PromotionScope.CATEGORY,
        conditions: { categoryIds: [CAT_DRINKS], discountPercent: 10 },
        priority: 1,
        stackable: true,
        minCartPaisa: 0,
        isActive: true,
      },
      {
        id: 'promo-cart-min',
        name: '50 BDT Off Above 300',
        type: PromotionType.AMOUNT_OFF,
        scope: PromotionScope.CART,
        conditions: { discountAmountPaisa: 5000 },
        priority: 2,
        stackable: true,
        minCartPaisa: 30000,
        isActive: true,
      },
    ];

    const res = applyPromotions(cart, promos);
    // Line 1: 20,000 -> -2,000 (10%) = 18,000. Line 2: 15,000. Remaining = 33,000.
    // Cart 5,000 allocated across 18,000 and 15,000 -> total promo discount = 7,000
    expect(res.subtotalPaisa).toBe(35000);
    expect(res.totalPromoDiscountPaisa).toBe(7000);
    expect(res.finalNetBeforeVatPaisa).toBe(28000);
    expect(res.appliedPromotions).toHaveLength(2);
  });

  it('evaluates Buy X Get Y (same pool and cross-product) deterministically', () => {
    const samePoolCart: PromotionCartInput = {
      lines: [
        {
          productId: PROD_1,
          categoryId: CAT_DRINKS,
          quantity: 4,
          unitPricePaisa: 5000, // 20,000
        },
        {
          productId: PROD_2,
          categoryId: CAT_DRINKS,
          quantity: 2,
          unitPricePaisa: 3000, // 6,000
        },
      ],
    };

    const bogoPromo: PromotionRule = {
      id: 'bogo-drinks',
      name: 'Buy 2 Get 1 Free Drinks',
      type: PromotionType.BUY_X_GET_Y,
      scope: PromotionScope.CATEGORY,
      conditions: {
        categoryIds: [CAT_DRINKS],
        buyQty: 2,
        getQty: 1,
        getDiscountPercent: 100,
      },
      priority: 1,
      stackable: true,
      minCartPaisa: 0,
      isActive: true,
    };

    // Total 6 drinks -> 2 free drinks -> cheapest 2 are PROD_2 (2 x 3,000 = 6,000)
    const sameRes = applyPromotions(samePoolCart, [bogoPromo]);
    expect(sameRes.totalPromoDiscountPaisa).toBe(6000);
    expect(sameRes.lines[1].promoDiscountPaisa).toBe(6000);

    // Cross-product: Buy 2 PROD_1 get 1 PROD_3 at 50% off
    const crossCart: PromotionCartInput = {
      lines: [
        { productId: PROD_1, quantity: 2, unitPricePaisa: 10000 },
        { productId: PROD_3, quantity: 1, unitPricePaisa: 8000 },
      ],
    };
    const crossPromo: PromotionRule = {
      id: 'bogo-cross',
      name: 'Buy 2 Item1 Get Item3 50% Off',
      type: PromotionType.BUY_X_GET_Y,
      scope: PromotionScope.PRODUCT,
      conditions: {
        productIds: [PROD_1],
        buyQty: 2,
        getQty: 1,
        getDiscountPercent: 50,
        rewardProductIds: [PROD_3],
      },
      priority: 1,
      stackable: true,
      minCartPaisa: 0,
      isActive: true,
    };

    const crossRes = applyPromotions(crossCart, [crossPromo]);
    expect(crossRes.totalPromoDiscountPaisa).toBe(4000);
    expect(crossRes.lines[1].promoDiscountPaisa).toBe(4000);
  });

  it('enforces happy hour time-window, day-of-week, and usage/customer limits', () => {
    const promo: PromotionRule = {
      id: 'happy-hour',
      name: 'Afternoon Happy Hour',
      type: PromotionType.PERCENTAGE_OFF,
      scope: PromotionScope.CART,
      conditions: { discountPercent: 20 },
      priority: 1,
      stackable: true,
      happyHourStart: '14:00',
      happyHourEnd: '17:00',
      happyHourDays: [1, 3, 5], // Mon, Wed, Fri
      minCartPaisa: 0,
      usageLimit: 10,
      perCustomerLimit: 1,
      redemptionCount: 5,
      customerRedemptionCount: 0,
      isActive: true,
    };

    // Monday 15:30 UTC
    const insideWindow = new Date('2026-12-21T15:30:00Z'); // Dec 21 2026 is Monday (day 1)
    expect(isPromotionActiveAt(promo, insideWindow, 0)).toBe(true);

    // Monday 18:00 UTC (outside time)
    expect(isPromotionActiveAt(promo, new Date('2026-12-21T18:00:00Z'), 0)).toBe(false);

    // Tuesday 15:30 UTC (wrong day)
    expect(isPromotionActiveAt(promo, new Date('2026-12-22T15:30:00Z'), 0)).toBe(false);

    const cart: PromotionCartInput = {
      customerId: 'cust-1',
      lines: [{ productId: PROD_1, quantity: 1, unitPricePaisa: 10000 }],
    };

    expect(
      applyPromotions(cart, [promo], { asOf: insideWindow }).totalPromoDiscountPaisa,
    ).toBe(2000);

    // Walk-in customer cannot redeem perCustomerLimit promo
    expect(
      applyPromotions({ ...cart, customerId: null }, [promo], { asOf: insideWindow })
        .totalPromoDiscountPaisa,
    ).toBe(0);

    // Customer who already reached perCustomerLimit
    expect(
      applyPromotions(cart, [{ ...promo, customerRedemptionCount: 1 }], { asOf: insideWindow })
        .totalPromoDiscountPaisa,
    ).toBe(0);

    // Overall usageLimit reached
    expect(
      applyPromotions(cart, [{ ...promo, redemptionCount: 10 }], { asOf: insideWindow })
        .totalPromoDiscountPaisa,
    ).toBe(0);
  });

  it('respects non-stackable exclusivity and produces identical results regardless of input promo order', () => {
    const cart: PromotionCartInput = {
      lines: [
        { productId: PROD_1, categoryId: CAT_DRINKS, quantity: 2, unitPricePaisa: 10000 },
        { productId: PROD_2, categoryId: CAT_SNACKS, quantity: 1, unitPricePaisa: 5000 },
      ],
    };

    const exclusivePromo: PromotionRule = {
      id: 'promo-exclusive',
      name: '25% VIP Exclusive',
      type: PromotionType.PERCENTAGE_OFF,
      scope: PromotionScope.CART,
      conditions: { discountPercent: 25 },
      priority: 1,
      stackable: false,
      minCartPaisa: 0,
      isActive: true,
    };

    const stackablePromo1: PromotionRule = {
      id: 'promo-stack-1',
      name: '10% Brand',
      type: PromotionType.PERCENTAGE_OFF,
      scope: PromotionScope.CATEGORY,
      conditions: { categoryIds: [CAT_DRINKS], discountPercent: 10 },
      priority: 2,
      stackable: true,
      minCartPaisa: 0,
      isActive: true,
    };

    const stackablePromo2: PromotionRule = {
      id: 'promo-stack-2',
      name: '2000 Off',
      type: PromotionType.AMOUNT_OFF,
      scope: PromotionScope.CART,
      conditions: { discountAmountPaisa: 2000 },
      priority: 3,
      stackable: true,
      minCartPaisa: 0,
      isActive: true,
    };

    const forward = applyPromotions(cart, [exclusivePromo, stackablePromo1, stackablePromo2]);
    const reversed = applyPromotions(cart, [stackablePromo2, stackablePromo1, exclusivePromo]);

    expect(forward).toEqual(reversed);
    expect(forward.appliedPromotions).toHaveLength(1);
    expect(forward.appliedPromotions[0].promotionId).toBe('promo-exclusive');
    expect(forward.totalPromoDiscountPaisa).toBe(6250);
  });

  it('property test: never produces negative prices, is deterministic, and integrates cleanly with calculateSaleTotals', () => {
    // Deterministic pseudo-random generator
    let seed = 42;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    const productPool = [PROD_1, PROD_2, PROD_3];
    const categoryPool = [CAT_DRINKS, CAT_SNACKS, null];

    for (let trial = 0; trial < 120; trial++) {
      const lineCount = 1 + Math.floor(nextRand() * 4);
      const lines = Array.from({ length: lineCount }, () => ({
        productId: productPool[Math.floor(nextRand() * productPool.length)],
        categoryId: categoryPool[Math.floor(nextRand() * categoryPool.length)],
        brandId: nextRand() > 0.5 ? BRAND_A : null,
        quantity: 1 + Math.floor(nextRand() * 6),
        unitPricePaisa: Math.floor(nextRand() * 50000),
      }));

      const promos: PromotionRule[] = [
        {
          id: 'p1',
          name: 'Extreme % Off',
          type: PromotionType.PERCENTAGE_OFF,
          scope: PromotionScope.CART,
          conditions: { discountPercent: Math.floor(nextRand() * 101) },
          priority: Math.floor(nextRand() * 5),
          stackable: nextRand() > 0.3,
          minCartPaisa: 0,
          isActive: true,
        },
        {
          id: 'p2',
          name: 'Huge Fixed Off',
          type: PromotionType.AMOUNT_OFF,
          scope: PromotionScope.CART,
          conditions: { discountAmountPaisa: Math.floor(nextRand() * 200000) },
          priority: Math.floor(nextRand() * 5),
          stackable: true,
          minCartPaisa: 0,
          isActive: true,
        },
        {
          id: 'p3',
          name: 'BOGO',
          type: PromotionType.BUY_X_GET_Y,
          scope: PromotionScope.PRODUCT,
          conditions: {
            productIds: [PROD_1, PROD_2],
            buyQty: 1 + Math.floor(nextRand() * 2),
            getQty: 1,
            getDiscountPercent: 100,
          },
          priority: Math.floor(nextRand() * 5),
          stackable: true,
          minCartPaisa: 0,
          isActive: true,
        },
      ];

      const cart: PromotionCartInput = { lines };
      const snapshotBefore = JSON.stringify(cart);

      const res1 = applyPromotions(cart, promos, { asOf: new Date('2026-12-23T12:00:00Z') });
      const res2 = applyPromotions(cart, [...promos].reverse(), {
        asOf: new Date('2026-12-23T12:00:00Z'),
      });

      // Determinism & non-mutation
      expect(JSON.stringify(cart)).toBe(snapshotBefore);
      expect(res1).toEqual(res2);

      // Non-negativity invariants
      expect(res1.totalPromoDiscountPaisa).toBeGreaterThanOrEqual(0);
      expect(res1.totalPromoDiscountPaisa).toBeLessThanOrEqual(res1.subtotalPaisa);
      expect(res1.finalNetBeforeVatPaisa).toBeGreaterThanOrEqual(0);
      for (const l of res1.lines) {
        expect(l.promoDiscountPaisa).toBeGreaterThanOrEqual(0);
        expect(l.promoDiscountPaisa).toBeLessThanOrEqual(l.grossPaisa);
        expect(l.netAfterPromoPaisa).toBeGreaterThanOrEqual(0);
      }

      // Combined with calculateSaleTotals
      const saleCalc = calculateSaleTotals({
        lines: lines.map((l, idx) => ({
          quantity: l.quantity,
          unitPricePaisa: l.unitPricePaisa,
          vatRatePercent: 5,
          promoDiscountPaisa: res1.lines[idx].promoDiscountPaisa,
        })),
      });
      expect(saleCalc.totalPaisa).toBeGreaterThanOrEqual(0);
      expect(saleCalc.totalPromoDiscountPaisa).toBe(res1.totalPromoDiscountPaisa);
    }
  });

  it('computes available stock for bundle products from limiting component stock', () => {
    expect(calculateBundleAvailableStock([])).toBe(0);
    expect(
      calculateBundleAvailableStock([
        { availableQuantity: 10, requiredQuantity: 2 },
        { availableQuantity: 7, requiredQuantity: 3 },
      ]),
    ).toBe(2);
    expect(
      calculateBundleAvailableStock([
        { availableQuantity: 10, requiredQuantity: 2 },
        { availableQuantity: 0, requiredQuantity: 1 },
      ]),
    ).toBe(0);
  });
});
