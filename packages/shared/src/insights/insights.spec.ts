import { describe, expect, it } from 'vitest';
import {
  AbcClass,
  AbcMetric,
  AlertSeverity,
  InsightSignalType,
  ReorderUrgency,
  StockAgingBucket,
  computeAbcAnalysis,
  computeBasketAssociations,
  computeMarginAnalysis,
  computeSeasonalityForecast,
  computeStockAging,
  detectCashierAnomalies,
  rankPosSuggestions,
  type AbcProductInput,
  type BasketTransactionInput,
  type CashierBehaviorInput,
  type MarginProductInput,
  type ProductForecastInput,
  type StockAgingInput,
} from './insights.js';

describe('Phase 32 Insights & Fraud Signals Pure Algorithms (Fixed Datasets)', () => {
  it('computes reproducible ABC (Pareto) analysis across revenue, profit, and quantity', () => {
    const dataset: AbcProductInput[] = [
      {
        productId: 'p1',
        productName: 'Premium Rice 25kg',
        sku: 'RICE-25',
        categoryName: 'Grains',
        quantitySold: 50,
        netRevenuePaisa: 700000,
        cogsPaisa: 550000,
        grossProfitPaisa: 150000,
      },
      {
        productId: 'p2',
        productName: 'Cooking Oil 5L',
        sku: 'OIL-5L',
        categoryName: 'Oil',
        quantitySold: 30,
        netRevenuePaisa: 150000,
        cogsPaisa: 120000,
        grossProfitPaisa: 30000,
      },
      {
        productId: 'p3',
        productName: 'Lentils 1kg',
        sku: 'DAL-1',
        categoryName: 'Grains',
        quantitySold: 100,
        netRevenuePaisa: 100000,
        cogsPaisa: 70000,
        grossProfitPaisa: 30000,
      },
      {
        productId: 'p4',
        productName: 'Salt 1kg',
        sku: 'SALT-1',
        categoryName: 'Spices',
        quantitySold: 80,
        netRevenuePaisa: 50000,
        cogsPaisa: 30000,
        grossProfitPaisa: 20000,
      },
    ];

    // Total revenue = 1,000,000 paisa:
    // p1 = 70% (prevCum=0 < 80 -> A, cum=70%)
    // p2 = 15% (prevCum=70 < 80 -> A, cum=85%)
    // p3 = 10% (prevCum=85 >= 80 & < 95 -> B, cum=95%)
    // p4 = 5%  (prevCum=95 >= 95 -> C, cum=100%)
    const res = computeAbcAnalysis(dataset, { metric: AbcMetric.REVENUE });
    expect(res.totalNetRevenuePaisa).toBe(1000000);
    expect(res.items.map((i) => [i.sku, i.abcClass, i.sharePercent, i.cumulativePercent])).toEqual([
      ['RICE-25', AbcClass.A, 70, 70],
      ['OIL-5L', AbcClass.A, 15, 85],
      ['DAL-1', AbcClass.B, 10, 95],
      ['SALT-1', AbcClass.C, 5, 100],
    ]);

    const classA = res.summaryByClass.find((s) => s.abcClass === AbcClass.A)!;
    expect(classA.skuCount).toBe(2);
    expect(classA.metricSharePercent).toBe(85);

    // Switch metric to quantity: Lentils (100), Salt (80), Rice (50), Oil (30) -> total 260
    const qtyRes = computeAbcAnalysis(dataset, { metric: AbcMetric.QUANTITY });
    expect(qtyRes.items[0].sku).toBe('DAL-1');
    expect(qtyRes.items[0].abcClass).toBe(AbcClass.A);
  });

  it('computes margin analysis, category rollups, and flags low/negative margin items', () => {
    const dataset: MarginProductInput[] = [
      {
        productId: 'p1',
        productName: 'High Margin Tea',
        sku: 'TEA-1',
        categoryName: 'Beverages',
        quantitySold: 100,
        returnedQuantity: 0,
        grossRevenuePaisa: 200000,
        discountGivenPaisa: 0,
        netRevenuePaisa: 200000,
        cogsPaisa: 120000,
      },
      {
        productId: 'p2',
        productName: 'Thin Margin Sugar',
        sku: 'SUG-1',
        categoryName: 'Essentials',
        quantitySold: 45,
        returnedQuantity: 5,
        grossRevenuePaisa: 105000,
        discountGivenPaisa: 5000,
        netRevenuePaisa: 100000,
        cogsPaisa: 95000,
      },
      {
        productId: 'p3',
        productName: 'Loss Leader Promo Soda',
        sku: 'SODA-1',
        categoryName: 'Beverages',
        quantitySold: 20,
        returnedQuantity: 0,
        grossRevenuePaisa: 50000,
        discountGivenPaisa: 15000,
        netRevenuePaisa: 35000,
        cogsPaisa: 40000,
      },
    ];

    const res = computeMarginAnalysis(dataset, 10);
    expect(res.summary.totalNetRevenuePaisa).toBe(335000);
    expect(res.summary.totalCogsPaisa).toBe(255000);
    expect(res.summary.totalGrossProfitPaisa).toBe(80000);
    expect(res.summary.lowMarginCount).toBe(2); // Sugar (5%) and Soda (-14.29%)
    expect(res.summary.lossMakingCount).toBe(1); // Soda

    const sugar = res.items.find((i) => i.sku === 'SUG-1')!;
    expect(sugar.marginPercent).toBe(5);
    expect(sugar.returnRatePercent).toBe(10); // 5 / (45 + 5)
    expect(sugar.isLowMargin).toBe(true);
    expect(sugar.isLossMaking).toBe(false);

    const soda = res.items.find((i) => i.sku === 'SODA-1')!;
    expect(soda.grossProfitPaisa).toBe(-5000);
    expect(soda.isLossMaking).toBe(true);
  });

  it('classifies slow/dead stock into aging buckets accurately', () => {
    const asOf = new Date('2026-12-31T00:00:00.000Z');
    const dataset: StockAgingInput[] = [
      {
        productId: 'p1',
        productName: 'Fresh Milk',
        sku: 'MILK-1',
        categoryName: 'Dairy',
        branchId: 'b1',
        branchName: 'Main',
        currentQuantity: 10,
        unitCostPaisa: 8000,
        sellingPricePaisa: 10000,
        lastSoldAt: '2026-12-20T00:00:00.000Z', // 11 days
        productCreatedAt: '2026-01-01T00:00:00.000Z',
        unitsSoldLast30Days: 60,
      },
      {
        productId: 'p2',
        productName: 'Slow Spice',
        sku: 'SPICE-1',
        categoryName: 'Spices',
        branchId: 'b1',
        branchName: 'Main',
        currentQuantity: 20,
        unitCostPaisa: 5000,
        sellingPricePaisa: 7500,
        lastSoldAt: '2026-11-15T00:00:00.000Z', // 46 days
        productCreatedAt: '2026-01-01T00:00:00.000Z',
        unitsSoldLast30Days: 0,
      },
      {
        productId: 'p3',
        productName: 'Dead Kettle',
        sku: 'KETTLE-1',
        categoryName: 'Appliances',
        branchId: 'b1',
        branchName: 'Main',
        currentQuantity: 3,
        unitCostPaisa: 100000,
        sellingPricePaisa: 150000,
        lastSoldAt: null, // never sold, created 120 days ago
        productCreatedAt: '2026-09-02T00:00:00.000Z',
        unitsSoldLast30Days: 0,
      },
    ];

    const res = computeStockAging(dataset, asOf);
    expect(res.totalSkus).toBe(3);
    expect(res.totalCostValuationPaisa).toBe(80000 + 100000 + 300000);
    expect(res.slowAndDeadValuePaisa).toBe(400000);

    expect(res.items.find((i) => i.sku === 'MILK-1')?.agingBucket).toBe(
      StockAgingBucket.ACTIVE_0_30,
    );
    expect(res.items.find((i) => i.sku === 'SPICE-1')?.agingBucket).toBe(
      StockAgingBucket.SLOW_31_60,
    );
    const kettle = res.items.find((i) => i.sku === 'KETTLE-1')!;
    expect(kettle.agingBucket).toBe(StockAgingBucket.DEAD_90_PLUS);
    expect(kettle.neverSold).toBe(true);
    expect(kettle.daysSinceLastActivity).toBe(120);
  });

  it('computes basket associations and POS frequently-bought-together suggestions', () => {
    // 6 baskets:
    // b1..b4: Bread + Butter
    // b5: Bread + Milk
    // b6: Tea only
    const baskets: BasketTransactionInput[] = [
      {
        saleId: 's1',
        items: [
          { productId: 'bread', productName: 'Bread', sku: 'BRD' },
          { productId: 'butter', productName: 'Butter', sku: 'BTR' },
        ],
      },
      {
        saleId: 's2',
        items: [
          { productId: 'bread', productName: 'Bread', sku: 'BRD' },
          { productId: 'butter', productName: 'Butter', sku: 'BTR' },
        ],
      },
      {
        saleId: 's3',
        items: [
          { productId: 'bread', productName: 'Bread', sku: 'BRD' },
          { productId: 'butter', productName: 'Butter', sku: 'BTR' },
        ],
      },
      {
        saleId: 's4',
        items: [
          { productId: 'bread', productName: 'Bread', sku: 'BRD' },
          { productId: 'butter', productName: 'Butter', sku: 'BTR' },
        ],
      },
      {
        saleId: 's5',
        items: [
          { productId: 'bread', productName: 'Bread', sku: 'BRD' },
          { productId: 'milk', productName: 'Milk', sku: 'MLK' },
        ],
      },
      {
        saleId: 's6',
        items: [{ productId: 'tea', productName: 'Tea', sku: 'TEA' }],
      },
    ];

    const res = computeBasketAssociations(baskets, {
      minSupportCount: 2,
      minConfidence: 0.5,
      minLift: 1.0,
    });

    expect(res.totalBaskets).toBe(6);
    expect(res.multiItemBaskets).toBe(5);
    // Bread (5) + Butter (4) co-occur 4 times:
    // conf(Butter -> Bread) = 4/4 = 1.0, conf(Bread -> Butter) = 4/5 = 0.8
    // lift = (4 * 6) / (5 * 4) = 1.2
    expect(res.rules.length).toBe(2);
    expect(res.rules[0].lift).toBe(1.2);

    const catalog = new Map([
      ['bread', { sellingPricePaisa: 6000, currentQuantity: 20, isAvailable: true }],
      ['butter', { sellingPricePaisa: 18000, currentQuantity: 8, isAvailable: true }],
    ]);

    const suggestions = rankPosSuggestions(res.rules, ['bread'], catalog, 5);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].productId).toBe('butter');
    expect(suggestions[0].confidence).toBe(0.8);
    expect(suggestions[0].basedOnProductNames).toEqual(['Bread']);
  });

  it('computes seasonality-aware moving average forecasts and reorder suggestions', () => {
    // 28 days ending Sunday 2026-12-27:
    // Weekdays (Mon-Fri): 2 units/day, Weekends (Sat-Sun): 6 units/day
    // Weekly growth: Week 1..4 flat vs growing
    const asOfDate = new Date('2026-12-27T00:00:00.000Z');
    const dailySales = [];
    for (let offset = 27; offset >= 0; offset -= 1) {
      const d = new Date(asOfDate.getTime());
      d.setUTCDate(d.getUTCDate() - offset);
      const dow = d.getUTCDay();
      const isWeekend = dow === 0 || dow === 6;
      dailySales.push({
        date: d.toISOString().slice(0, 10),
        quantity: isWeekend ? 6 : 2,
      });
    }

    const input: ProductForecastInput[] = [
      {
        productId: 'p1',
        productName: 'Weekend Popular Beverage',
        sku: 'BEV-1',
        categoryName: 'Drinks',
        currentStock: 10,
        reorderPoint: 12,
        costPricePaisa: 4000,
        dailySales,
      },
      {
        productId: 'p2',
        productName: 'Well Stocked Item',
        sku: 'WELL-1',
        categoryName: 'Drinks',
        currentStock: 500,
        reorderPoint: 5,
        costPricePaisa: 1000,
        dailySales: [{ date: '2026-12-26', quantity: 2 }],
      },
    ];

    const forecast = computeSeasonalityForecast(input, {
      asOfDate,
      lookbackDays: 28,
      leadTimeDays: 7,
      safetyDays: 7,
    });

    const bev = forecast.items.find((i) => i.sku === 'BEV-1')!;
    // Total units = 4 weeks * (5*2 + 2*6) = 88 units; avg = 88/28 = 3.142857
    expect(bev.lookbackTotalUnits).toBe(88);
    // Weekend indices > Weekday indices
    expect(bev.dayOfWeekIndices[0]).toBeGreaterThan(bev.dayOfWeekIndices[1]);
    // Over 14 days (2 full weeks), forecasted demand should be ~44 units
    expect(bev.forecastedHorizonDemand).toBeCloseTo(44, 0);
    // Current stock = 10 -> suggested order = ceil(44 - 10) = 34
    // 10 / 3.14 = 3.18 days remaining (< leadTimeDays 7, >= 3) -> HIGH urgency
    expect(bev.suggestedOrderQty).toBe(34);
    expect(bev.urgency).toBe(ReorderUrgency.HIGH);
    expect(bev.estimatedOrderCostPaisa).toBe(34 * 4000);

    const well = forecast.items.find((i) => i.sku === 'WELL-1')!;
    expect(well.suggestedOrderQty).toBe(0);
    expect(well.urgency).toBe(ReorderUrgency.OK);
  });

  it('detects all 5 cashier anomaly signal types on a fixed dataset', () => {
    const cashiers: CashierBehaviorInput[] = [
      {
        cashierId: 'c1',
        cashierName: 'Risky Cashier',
        cashierEmail: 'risky@demo.local',
        totalSalesCount: 20,
        completedSalesCount: 15,
        grossSalesPaisa: 1000000,
        voidCount: 5, // 25% void rate (threshold 8%)
        voidAmountPaisa: 250000,
        totalDiscountPaisa: 200000, // 20% discount rate (threshold 12%)
        highDiscountSalesCount: 6,
        returnCount: 3, // 20% return rate (threshold 10%)
        returnAmountPaisa: 90000,
        closedShiftCount: 2,
        maxAbsShiftVariancePaisa: 150000, // 1500 BDT (threshold 500 BDT)
        netShiftVariancePaisa: -150000,
        afterHoursSalesCount: 4, // threshold 2
        afterHoursAmountPaisa: 80000,
      },
      {
        cashierId: 'c2',
        cashierName: 'Normal Cashier',
        cashierEmail: 'normal@demo.local',
        totalSalesCount: 40,
        completedSalesCount: 40,
        grossSalesPaisa: 2000000,
        voidCount: 0,
        voidAmountPaisa: 0,
        totalDiscountPaisa: 40000, // 2%
        highDiscountSalesCount: 0,
        returnCount: 1, // 2.5%
        returnAmountPaisa: 10000,
        closedShiftCount: 4,
        maxAbsShiftVariancePaisa: 5000, // 50 BDT
        netShiftVariancePaisa: 0,
        afterHoursSalesCount: 0,
        afterHoursAmountPaisa: 0,
      },
    ];

    const result = detectCashierAnomalies(cashiers);
    expect(result.signals.map((s) => s.signalType).sort()).toEqual(
      [
        InsightSignalType.EXCESSIVE_VOIDS,
        InsightSignalType.EXCESSIVE_DISCOUNTS,
        InsightSignalType.EXCESSIVE_RETURNS,
        InsightSignalType.CASH_VARIANCE,
        InsightSignalType.AFTER_HOURS_SALES,
      ].sort(),
    );

    const risky = result.cashiers[0];
    expect(risky.cashierId).toBe('c1');
    expect(risky.signalsCount).toBe(5);
    expect(risky.riskScore).toBe(100);
    expect(risky.riskLevel).toBe(AlertSeverity.CRITICAL);

    const normal = result.cashiers[1];
    expect(normal.cashierId).toBe('c2');
    expect(normal.signalsCount).toBe(0);
    expect(normal.riskScore).toBe(0);
    expect(normal.riskLevel).toBe(AlertSeverity.LOW);
  });
});
