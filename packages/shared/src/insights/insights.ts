import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';

// ================= ENUMS & CONSTANTS =================

export const AbcClass = {
  A: 'A',
  B: 'B',
  C: 'C',
} as const;
export type AbcClass = (typeof AbcClass)[keyof typeof AbcClass];

export const AbcMetric = {
  REVENUE: 'revenue',
  PROFIT: 'profit',
  QUANTITY: 'quantity',
} as const;
export type AbcMetric = (typeof AbcMetric)[keyof typeof AbcMetric];

export const StockAgingBucket = {
  ACTIVE_0_30: 'ACTIVE_0_30',
  SLOW_31_60: 'SLOW_31_60',
  AGING_61_90: 'AGING_61_90',
  DEAD_90_PLUS: 'DEAD_90_PLUS',
} as const;
export type StockAgingBucket = (typeof StockAgingBucket)[keyof typeof StockAgingBucket];

export const ReorderUrgency = {
  CRITICAL: 'CRITICAL',
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  OK: 'OK',
} as const;
export type ReorderUrgency = (typeof ReorderUrgency)[keyof typeof ReorderUrgency];

export const InsightSignalType = {
  EXCESSIVE_VOIDS: 'EXCESSIVE_VOIDS',
  EXCESSIVE_DISCOUNTS: 'EXCESSIVE_DISCOUNTS',
  EXCESSIVE_RETURNS: 'EXCESSIVE_RETURNS',
  CASH_VARIANCE: 'CASH_VARIANCE',
  AFTER_HOURS_SALES: 'AFTER_HOURS_SALES',
  LOW_MARGIN: 'LOW_MARGIN',
  DEAD_STOCK_HIGH: 'DEAD_STOCK_HIGH',
  STOCKOUT_RISK: 'STOCKOUT_RISK',
} as const;
export type InsightSignalType = (typeof InsightSignalType)[keyof typeof InsightSignalType];

export const AlertSeverity = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL',
} as const;
export type AlertSeverity = (typeof AlertSeverity)[keyof typeof AlertSeverity];

export const AlertStatus = {
  OPEN: 'OPEN',
  ACKNOWLEDGED: 'ACKNOWLEDGED',
  RESOLVED: 'RESOLVED',
  DISMISSED: 'DISMISSED',
} as const;
export type AlertStatus = (typeof AlertStatus)[keyof typeof AlertStatus];

export const ThresholdUnit = {
  PERCENT: 'PERCENT',
  COUNT: 'COUNT',
  PAISA: 'PAISA',
  HOURS: 'HOURS',
} as const;
export type ThresholdUnit = (typeof ThresholdUnit)[keyof typeof ThresholdUnit];

// ================= ZOD SCHEMAS =================

export const abcAnalysisQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  metric: z.enum([AbcMetric.REVENUE, AbcMetric.PROFIT, AbcMetric.QUANTITY]).default(AbcMetric.REVENUE),
  aThresholdPct: z.coerce.number().min(50).max(95).default(80),
  bThresholdPct: z.coerce.number().min(70).max(99).default(95),
});
export type AbcAnalysisQueryInput = z.infer<typeof abcAnalysisQuerySchema>;

export const marginAnalysisQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  minMarginPercent: z.coerce.number().min(-100).max(100).default(10),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export type MarginAnalysisQueryInput = z.infer<typeof marginAnalysisQuerySchema>;

export const stockAgingQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  bucket: z
    .enum([
      StockAgingBucket.ACTIVE_0_30,
      StockAgingBucket.SLOW_31_60,
      StockAgingBucket.AGING_61_90,
      StockAgingBucket.DEAD_90_PLUS,
    ])
    .optional(),
  asOfDate: z.coerce.date().optional(),
});
export type StockAgingQueryInput = z.infer<typeof stockAgingQuerySchema>;

export const basketAnalysisQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  minSupportCount: z.coerce.number().int().min(1).max(1000).default(2),
  minConfidence: z.coerce.number().min(0).max(1).default(0.1),
  minLift: z.coerce.number().min(0).max(1000).default(1.0),
  limit: z.coerce.number().int().min(1).max(200).default(30),
});
export type BasketAnalysisQueryInput = z.infer<typeof basketAnalysisQuerySchema>;

export const posSuggestionsQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  productIds: z
    .union([z.string(), z.array(z.string().uuid())])
    .transform((val) => {
      if (Array.isArray(val)) return val;
      return val
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    })
    .pipe(z.array(z.string().uuid()).max(50)),
  limit: z.coerce.number().int().min(1).max(15).default(5),
});
export type PosSuggestionsQueryInput = z.infer<typeof posSuggestionsQuerySchema>;

export const demandForecastQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  lookbackDays: z.coerce.number().int().min(14).max(180).default(56),
  leadTimeDays: z.coerce.number().int().min(1).max(90).default(7),
  safetyDays: z.coerce.number().int().min(0).max(90).default(7),
  onlyReorderNeeded: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .default(false),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export type DemandForecastQueryInput = z.infer<typeof demandForecastQuerySchema>;

export const cashierAnomaliesQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  cashierId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  days: z.coerce.number().int().min(1).max(365).default(14),
  businessStartHour: z.coerce.number().int().min(0).max(23).default(8),
  businessEndHour: z.coerce.number().int().min(1).max(24).default(22),
});
export type CashierAnomaliesQueryInput = z.infer<typeof cashierAnomaliesQuerySchema>;

export const createAlertRuleSchema = z.object({
  name: z.string().trim().min(2).max(128),
  signalType: z.enum([
    InsightSignalType.EXCESSIVE_VOIDS,
    InsightSignalType.EXCESSIVE_DISCOUNTS,
    InsightSignalType.EXCESSIVE_RETURNS,
    InsightSignalType.CASH_VARIANCE,
    InsightSignalType.AFTER_HOURS_SALES,
    InsightSignalType.LOW_MARGIN,
    InsightSignalType.DEAD_STOCK_HIGH,
    InsightSignalType.STOCKOUT_RISK,
  ]),
  isEnabled: z.boolean().default(true),
  severity: z
    .enum([AlertSeverity.LOW, AlertSeverity.MEDIUM, AlertSeverity.HIGH, AlertSeverity.CRITICAL])
    .default(AlertSeverity.MEDIUM),
  thresholdValue: z.coerce.number().min(0),
  thresholdUnit: z.enum([
    ThresholdUnit.PERCENT,
    ThresholdUnit.COUNT,
    ThresholdUnit.PAISA,
    ThresholdUnit.HOURS,
  ]),
  lookbackDays: z.coerce.number().int().min(1).max(90).default(7),
  businessStartHour: z.coerce.number().int().min(0).max(23).nullable().optional(),
  businessEndHour: z.coerce.number().int().min(1).max(24).nullable().optional(),
  notifyEmail: z.boolean().default(true),
});
export type CreateAlertRuleInput = z.infer<typeof createAlertRuleSchema>;

export const updateAlertRuleSchema = createAlertRuleSchema.partial();
export type UpdateAlertRuleInput = z.infer<typeof updateAlertRuleSchema>;

export const alertsQuerySchema = offsetPaginationSchema.extend({
  status: z
    .enum([AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED, AlertStatus.RESOLVED, AlertStatus.DISMISSED])
    .optional(),
  severity: z
    .enum([AlertSeverity.LOW, AlertSeverity.MEDIUM, AlertSeverity.HIGH, AlertSeverity.CRITICAL])
    .optional(),
  signalType: z
    .enum([
      InsightSignalType.EXCESSIVE_VOIDS,
      InsightSignalType.EXCESSIVE_DISCOUNTS,
      InsightSignalType.EXCESSIVE_RETURNS,
      InsightSignalType.CASH_VARIANCE,
      InsightSignalType.AFTER_HOURS_SALES,
      InsightSignalType.LOW_MARGIN,
      InsightSignalType.DEAD_STOCK_HIGH,
      InsightSignalType.STOCKOUT_RISK,
    ])
    .optional(),
  cashierId: z.string().uuid().optional(),
});
export type AlertsQueryInput = z.infer<typeof alertsQuerySchema>;

export const updateAlertStatusSchema = z.object({
  status: z.enum([
    AlertStatus.OPEN,
    AlertStatus.ACKNOWLEDGED,
    AlertStatus.RESOLVED,
    AlertStatus.DISMISSED,
  ]),
  resolutionNote: z.string().trim().max(500).optional(),
});
export type UpdateAlertStatusInput = z.infer<typeof updateAlertStatusSchema>;

export const evaluateAlertsSchema = z.object({
  branchId: z.string().uuid().optional(),
  asOfDate: z.coerce.date().optional(),
});
export type EvaluateAlertsInput = z.infer<typeof evaluateAlertsSchema>;

export const sendWeeklyDigestSchema = z.object({
  branchId: z.string().uuid().optional(),
  asOfDate: z.coerce.date().optional(),
});
export type SendWeeklyDigestInput = z.infer<typeof sendWeeklyDigestSchema>;

// ================= PURE ANALYTICAL TYPES & ALGORITHMS =================

export interface AbcProductInput {
  productId: string;
  productName: string;
  sku: string;
  categoryName: string;
  quantitySold: number;
  netRevenuePaisa: number;
  cogsPaisa: number;
  grossProfitPaisa: number;
}

export interface AbcProductItem extends AbcProductInput {
  rank: number;
  metricValue: number;
  sharePercent: number;
  cumulativePercent: number;
  abcClass: AbcClass;
  marginPercent: number;
}

export interface AbcClassSummary {
  abcClass: AbcClass;
  skuCount: number;
  skuSharePercent: number;
  metricTotal: number;
  metricSharePercent: number;
  netRevenuePaisa: number;
  grossProfitPaisa: number;
}

export interface AbcAnalysisResult {
  metric: AbcMetric;
  aThresholdPct: number;
  bThresholdPct: number;
  totalMetricValue: number;
  totalNetRevenuePaisa: number;
  totalGrossProfitPaisa: number;
  items: AbcProductItem[];
  summaryByClass: AbcClassSummary[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Computes Pareto ABC classification across products.
 * Standard Pareto rule: an item belongs to class A if cumulative share BEFORE adding it
 * is strictly below aThresholdPct (so the first item is always A when total > 0),
 * class B if strictly below bThresholdPct, and class C otherwise.
 */
export function computeAbcAnalysis(
  rawItems: AbcProductInput[],
  options: {
    metric?: AbcMetric;
    aThresholdPct?: number;
    bThresholdPct?: number;
  } = {},
): AbcAnalysisResult {
  const metric = options.metric ?? AbcMetric.REVENUE;
  const aThresholdPct = options.aThresholdPct ?? 80;
  const bThresholdPct = Math.max(aThresholdPct, options.bThresholdPct ?? 95);

  const getMetric = (item: AbcProductInput): number => {
    switch (metric) {
      case AbcMetric.PROFIT:
        return Math.max(0, item.grossProfitPaisa);
      case AbcMetric.QUANTITY:
        return Math.max(0, item.quantitySold);
      case AbcMetric.REVENUE:
      default:
        return Math.max(0, item.netRevenuePaisa);
    }
  };

  const sorted = [...rawItems].sort((a, b) => {
    const diff = getMetric(b) - getMetric(a);
    if (diff !== 0) return diff;
    const nameDiff = a.productName.localeCompare(b.productName);
    if (nameDiff !== 0) return nameDiff;
    return a.productId.localeCompare(b.productId);
  });

  const totalMetricValue = sorted.reduce((acc, item) => acc + getMetric(item), 0);
  const totalNetRevenuePaisa = sorted.reduce((acc, item) => acc + item.netRevenuePaisa, 0);
  const totalGrossProfitPaisa = sorted.reduce((acc, item) => acc + item.grossProfitPaisa, 0);

  let runningMetric = 0;
  const items: AbcProductItem[] = sorted.map((item, idx) => {
    const metricValue = getMetric(item);
    const prevCumulativePct = totalMetricValue > 0 ? (runningMetric / totalMetricValue) * 100 : 100;
    runningMetric += metricValue;
    const sharePercent = totalMetricValue > 0 ? round2((metricValue / totalMetricValue) * 100) : 0;
    const cumulativePercent =
      totalMetricValue > 0 ? round2(Math.min(100, (runningMetric / totalMetricValue) * 100)) : 0;

    let abcClass: AbcClass = AbcClass.C;
    if (totalMetricValue > 0 && metricValue > 0) {
      if (prevCumulativePct < aThresholdPct) {
        abcClass = AbcClass.A;
      } else if (prevCumulativePct < bThresholdPct) {
        abcClass = AbcClass.B;
      }
    }

    const marginPercent =
      item.netRevenuePaisa > 0 ? round2((item.grossProfitPaisa / item.netRevenuePaisa) * 100) : 0;

    return {
      ...item,
      rank: idx + 1,
      metricValue,
      sharePercent,
      cumulativePercent,
      abcClass,
      marginPercent,
    };
  });

  const classes: AbcClass[] = [AbcClass.A, AbcClass.B, AbcClass.C];
  const summaryByClass: AbcClassSummary[] = classes.map((cls) => {
    const group = items.filter((i) => i.abcClass === cls);
    const metricTotal = group.reduce((s, i) => s + i.metricValue, 0);
    return {
      abcClass: cls,
      skuCount: group.length,
      skuSharePercent: items.length > 0 ? round2((group.length / items.length) * 100) : 0,
      metricTotal,
      metricSharePercent: totalMetricValue > 0 ? round2((metricTotal / totalMetricValue) * 100) : 0,
      netRevenuePaisa: group.reduce((s, i) => s + i.netRevenuePaisa, 0),
      grossProfitPaisa: group.reduce((s, i) => s + i.grossProfitPaisa, 0),
    };
  });

  return {
    metric,
    aThresholdPct,
    bThresholdPct,
    totalMetricValue,
    totalNetRevenuePaisa,
    totalGrossProfitPaisa,
    items,
    summaryByClass,
  };
}

// ---------------- MARGIN ANALYSIS ----------------

export interface MarginProductInput {
  productId: string;
  productName: string;
  sku: string;
  categoryName: string;
  quantitySold: number;
  returnedQuantity: number;
  grossRevenuePaisa: number;
  discountGivenPaisa: number;
  netRevenuePaisa: number;
  cogsPaisa: number;
}

export interface MarginProductItem extends MarginProductInput {
  grossProfitPaisa: number;
  marginPercent: number;
  markupPercent: number;
  returnRatePercent: number;
  isLowMargin: boolean;
  isLossMaking: boolean;
}

export interface MarginCategorySummary {
  categoryName: string;
  skuCount: number;
  netRevenuePaisa: number;
  cogsPaisa: number;
  grossProfitPaisa: number;
  marginPercent: number;
}

export interface MarginAnalysisResult {
  minMarginPercent: number;
  summary: {
    skuCount: number;
    totalNetRevenuePaisa: number;
    totalCogsPaisa: number;
    totalGrossProfitPaisa: number;
    totalDiscountGivenPaisa: number;
    weightedMarginPercent: number;
    lowMarginCount: number;
    lossMakingCount: number;
  };
  categories: MarginCategorySummary[];
  items: MarginProductItem[];
}

export function computeMarginAnalysis(
  rawItems: MarginProductInput[],
  minMarginPercent = 10,
): MarginAnalysisResult {
  const items: MarginProductItem[] = rawItems
    .map((item) => {
      const grossProfitPaisa = item.netRevenuePaisa - item.cogsPaisa;
      const marginPercent =
        item.netRevenuePaisa > 0 ? round2((grossProfitPaisa / item.netRevenuePaisa) * 100) : 0;
      const markupPercent = item.cogsPaisa > 0 ? round2((grossProfitPaisa / item.cogsPaisa) * 100) : 0;
      const totalSoldGross = item.quantitySold + item.returnedQuantity;
      const returnRatePercent =
        totalSoldGross > 0 ? round2((item.returnedQuantity / totalSoldGross) * 100) : 0;
      const isLossMaking = grossProfitPaisa < 0;
      const isLowMargin = item.netRevenuePaisa > 0 && marginPercent < minMarginPercent;

      return {
        ...item,
        grossProfitPaisa,
        marginPercent,
        markupPercent,
        returnRatePercent,
        isLowMargin,
        isLossMaking,
      };
    })
    .sort((a, b) => {
      const diff = b.grossProfitPaisa - a.grossProfitPaisa;
      if (diff !== 0) return diff;
      return a.productName.localeCompare(b.productName);
    });

  const catMap = new Map<string, MarginCategorySummary>();
  for (const item of items) {
    const existing = catMap.get(item.categoryName) ?? {
      categoryName: item.categoryName,
      skuCount: 0,
      netRevenuePaisa: 0,
      cogsPaisa: 0,
      grossProfitPaisa: 0,
      marginPercent: 0,
    };
    existing.skuCount += 1;
    existing.netRevenuePaisa += item.netRevenuePaisa;
    existing.cogsPaisa += item.cogsPaisa;
    existing.grossProfitPaisa += item.grossProfitPaisa;
    catMap.set(item.categoryName, existing);
  }

  const categories = Array.from(catMap.values())
    .map((c) => ({
      ...c,
      marginPercent: c.netRevenuePaisa > 0 ? round2((c.grossProfitPaisa / c.netRevenuePaisa) * 100) : 0,
    }))
    .sort((a, b) => b.grossProfitPaisa - a.grossProfitPaisa);

  const totalNetRevenuePaisa = items.reduce((s, i) => s + i.netRevenuePaisa, 0);
  const totalCogsPaisa = items.reduce((s, i) => s + i.cogsPaisa, 0);
  const totalGrossProfitPaisa = totalNetRevenuePaisa - totalCogsPaisa;

  return {
    minMarginPercent,
    summary: {
      skuCount: items.length,
      totalNetRevenuePaisa,
      totalCogsPaisa,
      totalGrossProfitPaisa,
      totalDiscountGivenPaisa: items.reduce((s, i) => s + i.discountGivenPaisa, 0),
      weightedMarginPercent:
        totalNetRevenuePaisa > 0 ? round2((totalGrossProfitPaisa / totalNetRevenuePaisa) * 100) : 0,
      lowMarginCount: items.filter((i) => i.isLowMargin).length,
      lossMakingCount: items.filter((i) => i.isLossMaking).length,
    },
    categories,
    items,
  };
}

// ---------------- SLOW / DEAD STOCK AGING ----------------

export interface StockAgingInput {
  productId: string;
  productName: string;
  sku: string;
  categoryName: string;
  branchId: string;
  branchName: string;
  currentQuantity: number;
  unitCostPaisa: number;
  sellingPricePaisa: number;
  lastSoldAt: Date | string | null;
  productCreatedAt: Date | string;
  unitsSoldLast30Days: number;
}

export interface StockAgingItem {
  productId: string;
  productName: string;
  sku: string;
  categoryName: string;
  branchId: string;
  branchName: string;
  currentQuantity: number;
  costValuationPaisa: number;
  retailValuationPaisa: number;
  lastSoldAt: string | null;
  neverSold: boolean;
  daysSinceLastActivity: number;
  agingBucket: StockAgingBucket;
  velocityPerDay: number;
  estimatedDaysToClear: number | null;
}

export interface StockAgingBucketSummary {
  bucket: StockAgingBucket;
  label: string;
  skuCount: number;
  totalUnits: number;
  costValuationPaisa: number;
  retailValuationPaisa: number;
  shareOfValuePercent: number;
}

export interface StockAgingResult {
  asOfDate: string;
  totalSkus: number;
  totalCostValuationPaisa: number;
  slowAndDeadValuePaisa: number;
  buckets: StockAgingBucketSummary[];
  items: StockAgingItem[];
}

const AGING_BUCKET_LABELS: Record<StockAgingBucket, string> = {
  [StockAgingBucket.ACTIVE_0_30]: 'Active (0–30 days)',
  [StockAgingBucket.SLOW_31_60]: 'Slow Moving (31–60 days)',
  [StockAgingBucket.AGING_61_90]: 'Aging (61–90 days)',
  [StockAgingBucket.DEAD_90_PLUS]: 'Dead Stock (90+ days)',
};

export function classifyStockAgingBucket(daysSinceLastActivity: number): StockAgingBucket {
  if (daysSinceLastActivity <= 30) return StockAgingBucket.ACTIVE_0_30;
  if (daysSinceLastActivity <= 60) return StockAgingBucket.SLOW_31_60;
  if (daysSinceLastActivity <= 90) return StockAgingBucket.AGING_61_90;
  return StockAgingBucket.DEAD_90_PLUS;
}

export function computeStockAging(
  rawItems: StockAgingInput[],
  asOfDateInput: Date = new Date(),
  filterBucket?: StockAgingBucket,
): StockAgingResult {
  const asOfMs = asOfDateInput.getTime();
  const MS_PER_DAY = 1000 * 60 * 60 * 24;

  const allItems: StockAgingItem[] = rawItems.map((row) => {
    const lastSoldDate = row.lastSoldAt ? new Date(row.lastSoldAt) : null;
    const referenceDate = lastSoldDate ?? new Date(row.productCreatedAt);
    const daysSinceLastActivity = Math.max(
      0,
      Math.floor((asOfMs - referenceDate.getTime()) / MS_PER_DAY),
    );
    const agingBucket = classifyStockAgingBucket(daysSinceLastActivity);
    const costValuationPaisa = Math.round(row.currentQuantity * row.unitCostPaisa);
    const retailValuationPaisa = Math.round(row.currentQuantity * row.sellingPricePaisa);
    const velocityPerDay = round4(Math.max(0, row.unitsSoldLast30Days) / 30);
    const estimatedDaysToClear =
      velocityPerDay > 0 ? Math.round(row.currentQuantity / velocityPerDay) : null;

    return {
      productId: row.productId,
      productName: row.productName,
      sku: row.sku,
      categoryName: row.categoryName,
      branchId: row.branchId,
      branchName: row.branchName,
      currentQuantity: row.currentQuantity,
      costValuationPaisa,
      retailValuationPaisa,
      lastSoldAt: lastSoldDate ? lastSoldDate.toISOString() : null,
      neverSold: lastSoldDate === null,
      daysSinceLastActivity,
      agingBucket,
      velocityPerDay,
      estimatedDaysToClear,
    };
  });

  const totalCostValuationPaisa = allItems.reduce((s, i) => s + i.costValuationPaisa, 0);
  const bucketOrder: StockAgingBucket[] = [
    StockAgingBucket.ACTIVE_0_30,
    StockAgingBucket.SLOW_31_60,
    StockAgingBucket.AGING_61_90,
    StockAgingBucket.DEAD_90_PLUS,
  ];

  const buckets: StockAgingBucketSummary[] = bucketOrder.map((bucket) => {
    const group = allItems.filter((i) => i.agingBucket === bucket);
    const costVal = group.reduce((s, i) => s + i.costValuationPaisa, 0);
    return {
      bucket,
      label: AGING_BUCKET_LABELS[bucket],
      skuCount: group.length,
      totalUnits: round2(group.reduce((s, i) => s + i.currentQuantity, 0)),
      costValuationPaisa: costVal,
      retailValuationPaisa: group.reduce((s, i) => s + i.retailValuationPaisa, 0),
      shareOfValuePercent:
        totalCostValuationPaisa > 0 ? round2((costVal / totalCostValuationPaisa) * 100) : 0,
    };
  });

  const filteredItems = (filterBucket
    ? allItems.filter((i) => i.agingBucket === filterBucket)
    : allItems
  ).sort((a, b) => {
    const diff = b.daysSinceLastActivity - a.daysSinceLastActivity;
    if (diff !== 0) return diff;
    return b.costValuationPaisa - a.costValuationPaisa;
  });

  const slowAndDeadValuePaisa = allItems
    .filter((i) => i.agingBucket !== StockAgingBucket.ACTIVE_0_30)
    .reduce((s, i) => s + i.costValuationPaisa, 0);

  return {
    asOfDate: asOfDateInput.toISOString(),
    totalSkus: allItems.length,
    totalCostValuationPaisa,
    slowAndDeadValuePaisa,
    buckets,
    items: filteredItems,
  };
}

// ---------------- BASKET ANALYSIS (FREQUENTLY BOUGHT TOGETHER) ----------------

export interface BasketTransactionInput {
  saleId: string;
  items: Array<{
    productId: string;
    productName: string;
    sku: string;
  }>;
}

export interface BasketAssociationRule {
  sourceProductId: string;
  sourceProductName: string;
  sourceSku: string;
  targetProductId: string;
  targetProductName: string;
  targetSku: string;
  coOccurrenceCount: number;
  sourceCount: number;
  targetCount: number;
  support: number;
  confidence: number;
  lift: number;
}

export interface BasketAnalysisResult {
  totalBaskets: number;
  multiItemBaskets: number;
  rules: BasketAssociationRule[];
}

export function computeBasketAssociations(
  baskets: BasketTransactionInput[],
  options: {
    minSupportCount?: number;
    minConfidence?: number;
    minLift?: number;
    limit?: number;
  } = {},
): BasketAnalysisResult {
  const minSupportCount = options.minSupportCount ?? 2;
  const minConfidence = options.minConfidence ?? 0.1;
  const minLift = options.minLift ?? 1.0;
  const limit = options.limit ?? 30;

  const totalBaskets = baskets.length;
  if (totalBaskets === 0) {
    return { totalBaskets: 0, multiItemBaskets: 0, rules: [] };
  }

  const productMeta = new Map<string, { name: string; sku: string }>();
  const productCounts = new Map<string, number>();
  const pairCounts = new Map<string, number>();
  let multiItemBaskets = 0;

  for (const basket of baskets) {
    const uniqueIds: string[] = [];
    const seen = new Set<string>();
    for (const item of basket.items) {
      if (!seen.has(item.productId)) {
        seen.add(item.productId);
        uniqueIds.push(item.productId);
        if (!productMeta.has(item.productId)) {
          productMeta.set(item.productId, { name: item.productName, sku: item.sku });
        }
      }
    }

    for (const id of uniqueIds) {
      productCounts.set(id, (productCounts.get(id) ?? 0) + 1);
    }

    if (uniqueIds.length >= 2) {
      multiItemBaskets += 1;
      uniqueIds.sort();
      for (let i = 0; i < uniqueIds.length; i += 1) {
        for (let j = i + 1; j < uniqueIds.length; j += 1) {
          const key = `${uniqueIds[i]}|${uniqueIds[j]}`;
          pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
        }
      }
    }
  }

  const rules: BasketAssociationRule[] = [];

  for (const [key, coCount] of pairCounts.entries()) {
    if (coCount < minSupportCount) continue;
    const [idA, idB] = key.split('|');
    const countA = productCounts.get(idA) ?? 0;
    const countB = productCounts.get(idB) ?? 0;
    if (countA === 0 || countB === 0) continue;

    const metaA = productMeta.get(idA)!;
    const metaB = productMeta.get(idB)!;

    const support = round4(coCount / totalBaskets);
    const lift = round2((coCount * totalBaskets) / (countA * countB));
    if (lift < minLift) continue;

    const confAtoB = round4(coCount / countA);
    if (confAtoB >= minConfidence) {
      rules.push({
        sourceProductId: idA,
        sourceProductName: metaA.name,
        sourceSku: metaA.sku,
        targetProductId: idB,
        targetProductName: metaB.name,
        targetSku: metaB.sku,
        coOccurrenceCount: coCount,
        sourceCount: countA,
        targetCount: countB,
        support,
        confidence: confAtoB,
        lift,
      });
    }

    const confBtoA = round4(coCount / countB);
    if (confBtoA >= minConfidence) {
      rules.push({
        sourceProductId: idB,
        sourceProductName: metaB.name,
        sourceSku: metaB.sku,
        targetProductId: idA,
        targetProductName: metaA.name,
        targetSku: metaA.sku,
        coOccurrenceCount: coCount,
        sourceCount: countB,
        targetCount: countA,
        support,
        confidence: confBtoA,
        lift,
      });
    }
  }

  rules.sort((a, b) => {
    if (b.lift !== a.lift) return b.lift - a.lift;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    if (b.coOccurrenceCount !== a.coOccurrenceCount) return b.coOccurrenceCount - a.coOccurrenceCount;
    return a.sourceProductName.localeCompare(b.sourceProductName);
  });

  return {
    totalBaskets,
    multiItemBaskets,
    rules: rules.slice(0, limit),
  };
}

export interface PosSuggestionCandidate {
  productId: string;
  productName: string;
  sku: string;
  sellingPricePaisa: number;
  currentQuantity: number;
  isAvailable: boolean;
  confidence: number;
  lift: number;
  coOccurrenceCount: number;
  basedOnProductNames: string[];
}

export function rankPosSuggestions(
  rules: BasketAssociationRule[],
  cartProductIds: string[],
  catalogLookup: Map<
    string,
    { sellingPricePaisa: number; currentQuantity: number; isAvailable: boolean }
  >,
  limit = 5,
): PosSuggestionCandidate[] {
  const cartSet = new Set(cartProductIds);
  if (cartSet.size === 0) return [];

  const aggregated = new Map<
    string,
    {
      productId: string;
      productName: string;
      sku: string;
      bestConfidence: number;
      bestLift: number;
      totalCoOccurrence: number;
      basedOn: Set<string>;
    }
  >();

  for (const rule of rules) {
    if (!cartSet.has(rule.sourceProductId)) continue;
    if (cartSet.has(rule.targetProductId)) continue;
    const cat = catalogLookup.get(rule.targetProductId);
    if (!cat || !cat.isAvailable) continue;

    const existing = aggregated.get(rule.targetProductId);
    if (!existing) {
      aggregated.set(rule.targetProductId, {
        productId: rule.targetProductId,
        productName: rule.targetProductName,
        sku: rule.targetSku,
        bestConfidence: rule.confidence,
        bestLift: rule.lift,
        totalCoOccurrence: rule.coOccurrenceCount,
        basedOn: new Set([rule.sourceProductName]),
      });
    } else {
      existing.bestConfidence = Math.max(existing.bestConfidence, rule.confidence);
      existing.bestLift = Math.max(existing.bestLift, rule.lift);
      existing.totalCoOccurrence += rule.coOccurrenceCount;
      existing.basedOn.add(rule.sourceProductName);
    }
  }

  return Array.from(aggregated.values())
    .map((entry) => {
      const cat = catalogLookup.get(entry.productId)!;
      return {
        productId: entry.productId,
        productName: entry.productName,
        sku: entry.sku,
        sellingPricePaisa: cat.sellingPricePaisa,
        currentQuantity: cat.currentQuantity,
        isAvailable: cat.isAvailable,
        confidence: entry.bestConfidence,
        lift: entry.bestLift,
        coOccurrenceCount: entry.totalCoOccurrence,
        basedOnProductNames: Array.from(entry.basedOn),
      };
    })
    .sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      if (b.lift !== a.lift) return b.lift - a.lift;
      return b.coOccurrenceCount - a.coOccurrenceCount;
    })
    .slice(0, limit);
}

// ---------------- SEASONALITY-AWARE FORECASTING & REORDER SUGGESTIONS ----------------

export interface DailySalesPoint {
  date: string; // YYYY-MM-DD (UTC)
  quantity: number;
}

export interface ProductForecastInput {
  productId: string;
  productName: string;
  sku: string;
  categoryName: string;
  currentStock: number;
  reorderPoint: number;
  costPricePaisa: number;
  dailySales: DailySalesPoint[];
}

export interface ProductForecastItem {
  productId: string;
  productName: string;
  sku: string;
  categoryName: string;
  currentStock: number;
  reorderPoint: number;
  lookbackTotalUnits: number;
  deseasonalizedDailyRate: number;
  projectedDailyDemand: number;
  forecastedHorizonDemand: number;
  daysOfStockRemaining: number | null;
  suggestedOrderQty: number;
  estimatedOrderCostPaisa: number;
  urgency: ReorderUrgency;
  peakDayOfWeek: string;
  dayOfWeekIndices: number[]; // length 7 (Sun=0 .. Sat=6)
}

export interface DemandForecastResult {
  asOfDate: string;
  lookbackDays: number;
  leadTimeDays: number;
  safetyDays: number;
  horizonDays: number;
  summary: {
    totalProducts: number;
    reorderNeededCount: number;
    criticalCount: number;
    highCount: number;
    totalEstimatedOrderCostPaisa: number;
  };
  items: ProductForecastItem[];
}

const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function toUtcDateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Seasonality-aware weighted moving average demand forecasting:
 * 1. Builds a continuous daily demand series over `lookbackDays` ending on `asOfDate`.
 * 2. Computes Day-of-Week seasonality indices relative to the lookback average
 *    (clamped to [0.25, 3.0] to prevent extreme spikes on sparse series).
 * 3. Deseasonalizes each day and computes a linearly-weighted weekly moving average
 *    (most recent weeks weighted highest).
 * 4. Projects daily demand over `horizonDays = leadTimeDays + safetyDays` by multiplying
 *    the deseasonalized rate by each future day's Day-of-Week seasonal index.
 */
export function computeSeasonalityForecast(
  products: ProductForecastInput[],
  options: {
    asOfDate?: Date;
    lookbackDays?: number;
    leadTimeDays?: number;
    safetyDays?: number;
    onlyReorderNeeded?: boolean;
  } = {},
): DemandForecastResult {
  const asOfDate = options.asOfDate ? new Date(options.asOfDate) : new Date();
  asOfDate.setUTCHours(0, 0, 0, 0);
  const lookbackDays = options.lookbackDays ?? 56;
  const leadTimeDays = options.leadTimeDays ?? 7;
  const safetyDays = options.safetyDays ?? 7;
  const horizonDays = leadTimeDays + safetyDays;
  const onlyReorderNeeded = options.onlyReorderNeeded ?? false;

  const items: ProductForecastItem[] = products.map((p) => {
    const salesByDay = new Map<string, number>();
    for (const pt of p.dailySales) {
      salesByDay.set(pt.date, (salesByDay.get(pt.date) ?? 0) + pt.quantity);
    }

    // Build continuous series from oldest -> newest ending at asOfDate
    const series: Array<{ dow: number; qty: number }> = [];
    const dowTotals = new Array<number>(7).fill(0);
    const dowCounts = new Array<number>(7).fill(0);

    for (let offset = lookbackDays - 1; offset >= 0; offset -= 1) {
      const d = new Date(asOfDate.getTime());
      d.setUTCDate(d.getUTCDate() - offset);
      const key = toUtcDateKey(d);
      const dow = d.getUTCDay();
      const qty = Math.max(0, salesByDay.get(key) ?? 0);
      series.push({ dow, qty });
      dowTotals[dow] += qty;
      dowCounts[dow] += 1;
    }

    const lookbackTotalUnits = round2(series.reduce((s, x) => s + x.qty, 0));
    const overallDailyAvg = lookbackDays > 0 ? lookbackTotalUnits / lookbackDays : 0;

    // Day-of-week indices
    const dowIndices = dowTotals.map((total, dow) => {
      if (overallDailyAvg <= 0 || dowCounts[dow] === 0) return 1;
      const dowAvg = total / dowCounts[dow];
      const rawIdx = dowAvg / overallDailyAvg;
      return round4(Math.max(0.25, Math.min(3.0, rawIdx)));
    });

    // Peak day of week
    let peakDow = 0;
    for (let d = 1; d < 7; d += 1) {
      if (dowIndices[d] > dowIndices[peakDow]) peakDow = d;
    }

    // Deseasonalized series grouped into weekly buckets (7-day chunks from oldest to newest)
    const deseasonalized = series.map((pt) => {
      const idx = dowIndices[pt.dow] || 1;
      return pt.qty / idx;
    });

    const numWeeks = Math.max(1, Math.ceil(deseasonalized.length / 7));
    let weightedSum = 0;
    let weightTotal = 0;
    for (let w = 0; w < numWeeks; w += 1) {
      const start = w * 7;
      const end = Math.min(deseasonalized.length, start + 7);
      const slice = deseasonalized.slice(start, end);
      if (slice.length === 0) continue;
      const weekAvg = slice.reduce((s, v) => s + v, 0) / slice.length;
      const weight = w + 1; // Linear weight: recent weeks weigh more
      weightedSum += weekAvg * weight;
      weightTotal += weight;
    }

    const deseasonalizedDailyRate = weightTotal > 0 ? round4(weightedSum / weightTotal) : 0;

    // Project future horizonDays
    let forecastedHorizonDemandRaw = 0;
    for (let h = 1; h <= horizonDays; h += 1) {
      const futureDate = new Date(asOfDate.getTime());
      futureDate.setUTCDate(futureDate.getUTCDate() + h);
      const dow = futureDate.getUTCDay();
      forecastedHorizonDemandRaw += deseasonalizedDailyRate * (dowIndices[dow] || 1);
    }

    const forecastedHorizonDemand = round2(forecastedHorizonDemandRaw);
    const projectedDailyDemand =
      horizonDays > 0 ? round4(forecastedHorizonDemandRaw / horizonDays) : 0;

    const targetStock = Math.max(p.reorderPoint, forecastedHorizonDemand);
    const rawShortfall = targetStock - p.currentStock;
    const suggestedOrderQty = rawShortfall > 0 ? Math.ceil(rawShortfall) : 0;
    const estimatedOrderCostPaisa = suggestedOrderQty * p.costPricePaisa;

    const daysOfStockRemaining =
      projectedDailyDemand > 0 ? round2(p.currentStock / projectedDailyDemand) : null;

    let urgency: ReorderUrgency = ReorderUrgency.OK;
    if (p.currentStock <= 0 && (forecastedHorizonDemand > 0 || p.reorderPoint > 0)) {
      urgency = ReorderUrgency.CRITICAL;
    } else if (daysOfStockRemaining !== null && daysOfStockRemaining < 3) {
      urgency = ReorderUrgency.CRITICAL;
    } else if (
      (daysOfStockRemaining !== null && daysOfStockRemaining < leadTimeDays) ||
      (p.reorderPoint > 0 && p.currentStock <= p.reorderPoint)
    ) {
      urgency = ReorderUrgency.HIGH;
    } else if (
      (daysOfStockRemaining !== null && daysOfStockRemaining < horizonDays) ||
      suggestedOrderQty > 0
    ) {
      urgency = ReorderUrgency.MEDIUM;
    }

    return {
      productId: p.productId,
      productName: p.productName,
      sku: p.sku,
      categoryName: p.categoryName,
      currentStock: p.currentStock,
      reorderPoint: p.reorderPoint,
      lookbackTotalUnits,
      deseasonalizedDailyRate,
      projectedDailyDemand,
      forecastedHorizonDemand,
      daysOfStockRemaining,
      suggestedOrderQty,
      estimatedOrderCostPaisa,
      urgency,
      peakDayOfWeek: DOW_NAMES[peakDow],
      dayOfWeekIndices: dowIndices,
    };
  });

  const urgencyRank: Record<ReorderUrgency, number> = {
    [ReorderUrgency.CRITICAL]: 0,
    [ReorderUrgency.HIGH]: 1,
    [ReorderUrgency.MEDIUM]: 2,
    [ReorderUrgency.OK]: 3,
  };

  const sorted = items.sort((a, b) => {
    const rankDiff = urgencyRank[a.urgency] - urgencyRank[b.urgency];
    if (rankDiff !== 0) return rankDiff;
    if (b.suggestedOrderQty !== a.suggestedOrderQty) {
      return b.suggestedOrderQty - a.suggestedOrderQty;
    }
    return a.productName.localeCompare(b.productName);
  });

  const filtered = onlyReorderNeeded ? sorted.filter((i) => i.suggestedOrderQty > 0) : sorted;

  return {
    asOfDate: asOfDate.toISOString(),
    lookbackDays,
    leadTimeDays,
    safetyDays,
    horizonDays,
    summary: {
      totalProducts: sorted.length,
      reorderNeededCount: sorted.filter((i) => i.suggestedOrderQty > 0).length,
      criticalCount: sorted.filter((i) => i.urgency === ReorderUrgency.CRITICAL).length,
      highCount: sorted.filter((i) => i.urgency === ReorderUrgency.HIGH).length,
      totalEstimatedOrderCostPaisa: sorted.reduce((s, i) => s + i.estimatedOrderCostPaisa, 0),
    },
    items: filtered,
  };
}

// ---------------- CASHIER ANOMALY & FRAUD SIGNALS ----------------

export interface CashierBehaviorInput {
  cashierId: string;
  cashierName: string;
  cashierEmail: string;
  totalSalesCount: number;
  completedSalesCount: number;
  grossSalesPaisa: number;
  voidCount: number;
  voidAmountPaisa: number;
  totalDiscountPaisa: number;
  highDiscountSalesCount: number;
  returnCount: number;
  returnAmountPaisa: number;
  closedShiftCount: number;
  maxAbsShiftVariancePaisa: number;
  netShiftVariancePaisa: number;
  afterHoursSalesCount: number;
  afterHoursAmountPaisa: number;
}

export interface AnomalyThresholdConfig {
  voidRatePercent: number;
  voidMinCount: number;
  discountRatePercent: number;
  returnRatePercent: number;
  returnMinCount: number;
  cashVariancePaisa: number;
  afterHoursMinCount: number;
}

export const DEFAULT_ANOMALY_THRESHOLDS: AnomalyThresholdConfig = {
  voidRatePercent: 8,
  voidMinCount: 2,
  discountRatePercent: 12,
  returnRatePercent: 10,
  returnMinCount: 2,
  cashVariancePaisa: 50000, // 500 BDT
  afterHoursMinCount: 2,
};

export interface CashierAnomalySignal {
  cashierId: string;
  cashierName: string;
  cashierEmail: string;
  signalType: InsightSignalType;
  severity: AlertSeverity;
  metricValue: number;
  thresholdValue: number;
  peerAverage: number;
  summary: string;
  evidence: Record<string, number | string>;
}

export interface CashierRiskProfile {
  cashierId: string;
  cashierName: string;
  cashierEmail: string;
  totalSalesCount: number;
  grossSalesPaisa: number;
  voidRatePercent: number;
  discountRatePercent: number;
  returnRatePercent: number;
  netShiftVariancePaisa: number;
  maxAbsShiftVariancePaisa: number;
  afterHoursSalesCount: number;
  riskScore: number; // 0..100
  riskLevel: AlertSeverity;
  signalsCount: number;
}

export interface CashierAnomalyResult {
  peerBaselines: {
    avgVoidRatePercent: number;
    avgDiscountRatePercent: number;
    avgReturnRatePercent: number;
    avgAbsShiftVariancePaisa: number;
    avgAfterHoursCount: number;
  };
  cashiers: CashierRiskProfile[];
  signals: CashierAnomalySignal[];
}

function classifyRatioSeverity(ratioToThreshold: number): AlertSeverity {
  if (ratioToThreshold >= 2.5) return AlertSeverity.CRITICAL;
  if (ratioToThreshold >= 1.5) return AlertSeverity.HIGH;
  return AlertSeverity.MEDIUM;
}

export function detectCashierAnomalies(
  inputs: CashierBehaviorInput[],
  thresholds: Partial<AnomalyThresholdConfig> = {},
): CashierAnomalyResult {
  const cfg: AnomalyThresholdConfig = { ...DEFAULT_ANOMALY_THRESHOLDS, ...thresholds };

  if (inputs.length === 0) {
    return {
      peerBaselines: {
        avgVoidRatePercent: 0,
        avgDiscountRatePercent: 0,
        avgReturnRatePercent: 0,
        avgAbsShiftVariancePaisa: 0,
        avgAfterHoursCount: 0,
      },
      cashiers: [],
      signals: [],
    };
  }

  const enriched = inputs.map((c) => {
    const voidRatePercent =
      c.totalSalesCount > 0 ? round2((c.voidCount / c.totalSalesCount) * 100) : 0;
    const discountRatePercent =
      c.grossSalesPaisa > 0 ? round2((c.totalDiscountPaisa / c.grossSalesPaisa) * 100) : 0;
    const returnRatePercent =
      c.completedSalesCount > 0 ? round2((c.returnCount / c.completedSalesCount) * 100) : 0;
    return {
      ...c,
      voidRatePercent,
      discountRatePercent,
      returnRatePercent,
    };
  });

  const n = enriched.length;
  const peerBaselines = {
    avgVoidRatePercent: round2(enriched.reduce((s, c) => s + c.voidRatePercent, 0) / n),
    avgDiscountRatePercent: round2(enriched.reduce((s, c) => s + c.discountRatePercent, 0) / n),
    avgReturnRatePercent: round2(enriched.reduce((s, c) => s + c.returnRatePercent, 0) / n),
    avgAbsShiftVariancePaisa: Math.round(
      enriched.reduce((s, c) => s + c.maxAbsShiftVariancePaisa, 0) / n,
    ),
    avgAfterHoursCount: round2(enriched.reduce((s, c) => s + c.afterHoursSalesCount, 0) / n),
  };

  const signals: CashierAnomalySignal[] = [];
  const cashiers: CashierRiskProfile[] = [];

  for (const c of enriched) {
    const cashierSignals: CashierAnomalySignal[] = [];

    // 1. Unusual voids
    if (c.voidCount >= cfg.voidMinCount && c.voidRatePercent >= cfg.voidRatePercent) {
      const ratio = cfg.voidRatePercent > 0 ? c.voidRatePercent / cfg.voidRatePercent : 2;
      cashierSignals.push({
        cashierId: c.cashierId,
        cashierName: c.cashierName,
        cashierEmail: c.cashierEmail,
        signalType: InsightSignalType.EXCESSIVE_VOIDS,
        severity: classifyRatioSeverity(ratio),
        metricValue: c.voidRatePercent,
        thresholdValue: cfg.voidRatePercent,
        peerAverage: peerBaselines.avgVoidRatePercent,
        summary: `Void rate ${c.voidRatePercent}% (${c.voidCount} voids of ${c.totalSalesCount} bills) exceeds ${cfg.voidRatePercent}% threshold`,
        evidence: {
          voidCount: c.voidCount,
          totalSalesCount: c.totalSalesCount,
          voidAmountPaisa: c.voidAmountPaisa,
        },
      });
    }

    // 2. Unusual discounts
    if (c.discountRatePercent >= cfg.discountRatePercent && c.totalDiscountPaisa > 0) {
      const ratio = cfg.discountRatePercent > 0 ? c.discountRatePercent / cfg.discountRatePercent : 2;
      cashierSignals.push({
        cashierId: c.cashierId,
        cashierName: c.cashierName,
        cashierEmail: c.cashierEmail,
        signalType: InsightSignalType.EXCESSIVE_DISCOUNTS,
        severity: classifyRatioSeverity(ratio),
        metricValue: c.discountRatePercent,
        thresholdValue: cfg.discountRatePercent,
        peerAverage: peerBaselines.avgDiscountRatePercent,
        summary: `Discount rate ${c.discountRatePercent}% (${c.highDiscountSalesCount} high-discount bills) exceeds ${cfg.discountRatePercent}% threshold`,
        evidence: {
          totalDiscountPaisa: c.totalDiscountPaisa,
          grossSalesPaisa: c.grossSalesPaisa,
          highDiscountSalesCount: c.highDiscountSalesCount,
        },
      });
    }

    // 3. Unusual returns
    if (c.returnCount >= cfg.returnMinCount && c.returnRatePercent >= cfg.returnRatePercent) {
      const ratio = cfg.returnRatePercent > 0 ? c.returnRatePercent / cfg.returnRatePercent : 2;
      cashierSignals.push({
        cashierId: c.cashierId,
        cashierName: c.cashierName,
        cashierEmail: c.cashierEmail,
        signalType: InsightSignalType.EXCESSIVE_RETURNS,
        severity: classifyRatioSeverity(ratio),
        metricValue: c.returnRatePercent,
        thresholdValue: cfg.returnRatePercent,
        peerAverage: peerBaselines.avgReturnRatePercent,
        summary: `Return rate ${c.returnRatePercent}% (${c.returnCount} returns) exceeds ${cfg.returnRatePercent}% threshold`,
        evidence: {
          returnCount: c.returnCount,
          completedSalesCount: c.completedSalesCount,
          returnAmountPaisa: c.returnAmountPaisa,
        },
      });
    }

    // 4. Cash variance
    if (c.maxAbsShiftVariancePaisa >= cfg.cashVariancePaisa && cfg.cashVariancePaisa > 0) {
      const ratio = c.maxAbsShiftVariancePaisa / cfg.cashVariancePaisa;
      cashierSignals.push({
        cashierId: c.cashierId,
        cashierName: c.cashierName,
        cashierEmail: c.cashierEmail,
        signalType: InsightSignalType.CASH_VARIANCE,
        severity: classifyRatioSeverity(ratio),
        metricValue: c.maxAbsShiftVariancePaisa,
        thresholdValue: cfg.cashVariancePaisa,
        peerAverage: peerBaselines.avgAbsShiftVariancePaisa,
        summary: `Max shift cash variance ${(c.maxAbsShiftVariancePaisa / 100).toFixed(2)} exceeds ${(cfg.cashVariancePaisa / 100).toFixed(2)} threshold`,
        evidence: {
          closedShiftCount: c.closedShiftCount,
          maxAbsShiftVariancePaisa: c.maxAbsShiftVariancePaisa,
          netShiftVariancePaisa: c.netShiftVariancePaisa,
        },
      });
    }

    // 5. After-hours sales
    if (c.afterHoursSalesCount >= cfg.afterHoursMinCount) {
      const ratio = cfg.afterHoursMinCount > 0 ? c.afterHoursSalesCount / cfg.afterHoursMinCount : 2;
      cashierSignals.push({
        cashierId: c.cashierId,
        cashierName: c.cashierName,
        cashierEmail: c.cashierEmail,
        signalType: InsightSignalType.AFTER_HOURS_SALES,
        severity: classifyRatioSeverity(ratio),
        metricValue: c.afterHoursSalesCount,
        thresholdValue: cfg.afterHoursMinCount,
        peerAverage: peerBaselines.avgAfterHoursCount,
        summary: `${c.afterHoursSalesCount} after-hours sale(s) detected (threshold: ${cfg.afterHoursMinCount})`,
        evidence: {
          afterHoursSalesCount: c.afterHoursSalesCount,
          afterHoursAmountPaisa: c.afterHoursAmountPaisa,
        },
      });
    }

    const severityWeights: Record<AlertSeverity, number> = {
      [AlertSeverity.LOW]: 10,
      [AlertSeverity.MEDIUM]: 20,
      [AlertSeverity.HIGH]: 35,
      [AlertSeverity.CRITICAL]: 50,
    };

    const riskScore = Math.min(
      100,
      cashierSignals.reduce((s, sig) => s + severityWeights[sig.severity], 0),
    );
    const riskLevel: AlertSeverity =
      riskScore >= 70
        ? AlertSeverity.CRITICAL
        : riskScore >= 40
          ? AlertSeverity.HIGH
          : riskScore >= 20
            ? AlertSeverity.MEDIUM
            : AlertSeverity.LOW;

    signals.push(...cashierSignals);
    cashiers.push({
      cashierId: c.cashierId,
      cashierName: c.cashierName,
      cashierEmail: c.cashierEmail,
      totalSalesCount: c.totalSalesCount,
      grossSalesPaisa: c.grossSalesPaisa,
      voidRatePercent: c.voidRatePercent,
      discountRatePercent: c.discountRatePercent,
      returnRatePercent: c.returnRatePercent,
      netShiftVariancePaisa: c.netShiftVariancePaisa,
      maxAbsShiftVariancePaisa: c.maxAbsShiftVariancePaisa,
      afterHoursSalesCount: c.afterHoursSalesCount,
      riskScore,
      riskLevel,
      signalsCount: cashierSignals.length,
    });
  }

  cashiers.sort((a, b) => {
    if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
    return a.cashierName.localeCompare(b.cashierName);
  });

  const severityOrder: Record<AlertSeverity, number> = {
    [AlertSeverity.CRITICAL]: 0,
    [AlertSeverity.HIGH]: 1,
    [AlertSeverity.MEDIUM]: 2,
    [AlertSeverity.LOW]: 3,
  };
  signals.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return {
    peerBaselines,
    cashiers,
    signals,
  };
}
