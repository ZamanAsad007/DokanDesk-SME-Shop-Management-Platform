import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  InsightAlertSeverity,
  InsightAlertStatus,
  InsightSignalType as PrismaInsightSignalType,
  InsightThresholdUnit,
  Prisma,
} from '@prisma/client';
import {
  AbcMetric,
  AlertSeverity,
  AlertStatus,
  ApiErrorCode,
  DEFAULT_ANOMALY_THRESHOLDS,
  InsightSignalType,
  JobType,
  ReorderUrgency,
  Role,
  ThresholdUnit,
  computeAbcAnalysis,
  computeBasketAssociations,
  computeMarginAnalysis,
  computeSeasonalityForecast,
  computeStockAging,
  detectCashierAnomalies,
  formatPaisa,
  rankPosSuggestions,
  type AbcAnalysisQueryInput,
  type AlertsQueryInput,
  type AnomalyThresholdConfig,
  type BasketAnalysisQueryInput,
  type CashierAnomaliesQueryInput,
  type CashierBehaviorInput,
  type CreateAlertRuleInput,
  type DemandForecastQueryInput,
  type EvaluateAlertsInput,
  type MarginAnalysisQueryInput,
  type PosSuggestionsQueryInput,
  type SendWeeklyDigestInput,
  type StockAgingQueryInput,
  type UpdateAlertRuleInput,
  type UpdateAlertStatusInput,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

interface DefaultRuleSeed {
  name: string;
  signalType: PrismaInsightSignalType;
  severity: InsightAlertSeverity;
  thresholdValue: number;
  thresholdUnit: InsightThresholdUnit;
  lookbackDays: number;
  businessStartHour: number | null;
  businessEndHour: number | null;
}

const DEFAULT_ALERT_RULES: readonly DefaultRuleSeed[] = [
  {
    name: 'High Cashier Void Rate',
    signalType: PrismaInsightSignalType.EXCESSIVE_VOIDS,
    severity: InsightAlertSeverity.HIGH,
    thresholdValue: 8,
    thresholdUnit: InsightThresholdUnit.PERCENT,
    lookbackDays: 7,
    businessStartHour: null,
    businessEndHour: null,
  },
  {
    name: 'Excessive Cashier Discounts',
    signalType: PrismaInsightSignalType.EXCESSIVE_DISCOUNTS,
    severity: InsightAlertSeverity.MEDIUM,
    thresholdValue: 12,
    thresholdUnit: InsightThresholdUnit.PERCENT,
    lookbackDays: 7,
    businessStartHour: null,
    businessEndHour: null,
  },
  {
    name: 'Elevated Return Rate',
    signalType: PrismaInsightSignalType.EXCESSIVE_RETURNS,
    severity: InsightAlertSeverity.HIGH,
    thresholdValue: 10,
    thresholdUnit: InsightThresholdUnit.PERCENT,
    lookbackDays: 7,
    businessStartHour: null,
    businessEndHour: null,
  },
  {
    name: 'Shift Cash Variance Alert',
    signalType: PrismaInsightSignalType.CASH_VARIANCE,
    severity: InsightAlertSeverity.HIGH,
    thresholdValue: 50000, // 500.00 in paisa
    thresholdUnit: InsightThresholdUnit.PAISA,
    lookbackDays: 7,
    businessStartHour: null,
    businessEndHour: null,
  },
  {
    name: 'After-Hours POS Sales',
    signalType: PrismaInsightSignalType.AFTER_HOURS_SALES,
    severity: InsightAlertSeverity.MEDIUM,
    thresholdValue: 2,
    thresholdUnit: InsightThresholdUnit.COUNT,
    lookbackDays: 7,
    businessStartHour: 8,
    businessEndHour: 22,
  },
  {
    name: 'Low Product Margin Alert',
    signalType: PrismaInsightSignalType.LOW_MARGIN,
    severity: InsightAlertSeverity.MEDIUM,
    thresholdValue: 10,
    thresholdUnit: InsightThresholdUnit.PERCENT,
    lookbackDays: 30,
    businessStartHour: null,
    businessEndHour: null,
  },
  {
    name: 'Dead Stock Threshold Alert',
    signalType: PrismaInsightSignalType.DEAD_STOCK_HIGH,
    severity: InsightAlertSeverity.LOW,
    thresholdValue: 1000000, // 10,000 in paisa
    thresholdUnit: InsightThresholdUnit.PAISA,
    lookbackDays: 90,
    businessStartHour: null,
    businessEndHour: null,
  },
  {
    name: 'Critical Stockout Risk',
    signalType: PrismaInsightSignalType.STOCKOUT_RISK,
    severity: InsightAlertSeverity.CRITICAL,
    thresholdValue: 1,
    thresholdUnit: InsightThresholdUnit.COUNT,
    lookbackDays: 56,
    businessStartHour: null,
    businessEndHour: null,
  },
];

@Injectable()
export class InsightsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  private async assertBranchBelongsToTenant(tenantId: string, branchId: string): Promise<void> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!branch) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Branch not found in this shop',
      });
    }
  }

  // ================= 1. ABC (PARETO) ANALYSIS =================

  async getAbcAnalysis(tenantId: string, query: AbcAnalysisQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const branchId = query.branchId ?? null;
    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;

    const rows = await this.prisma.$queryRaw<
      Array<{
        product_id: string;
        product_name: string;
        sku: string;
        category_name: string;
        quantity_sold: string;
        net_revenue_paisa: string;
        cogs_paisa: string;
      }>
    >`
      SELECT
        p.id AS product_id,
        p.name AS product_name,
        p.sku,
        COALESCE(c.name, 'Uncategorized') AS category_name,
        COALESCE(SUM(GREATEST(0, si.quantity - si.returned_quantity)), 0)::float8 AS quantity_sold,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND((si.total_paisa - si.vat_paisa) * (GREATEST(0, si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS net_revenue_paisa,
        COALESCE(SUM(ROUND(GREATEST(0, si.quantity - si.returned_quantity) * si.unit_cost_paisa)), 0)::bigint AS cogs_paisa
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      INNER JOIN sale_items si ON si.product_id = p.id AND si.tenant_id = ${tenantId}::uuid
      INNER JOIN sales s ON s.id = si.sale_id
        AND s.tenant_id = ${tenantId}::uuid
        AND s.status <> 'VOIDED'
        AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
        AND (${startDate}::timestamptz IS NULL OR s.created_at >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR s.created_at <= ${endDate}::timestamptz)
      WHERE p.tenant_id = ${tenantId}::uuid
      GROUP BY p.id, p.name, p.sku, c.name
      HAVING COALESCE(SUM(GREATEST(0, si.quantity - si.returned_quantity)), 0) > 0
    `;

    const mapped = rows.map((r) => {
      const netRevenuePaisa = Number(r.net_revenue_paisa);
      const cogsPaisa = Number(r.cogs_paisa);
      return {
        productId: r.product_id,
        productName: r.product_name,
        sku: r.sku,
        categoryName: r.category_name,
        quantitySold: Number(r.quantity_sold),
        netRevenuePaisa,
        cogsPaisa,
        grossProfitPaisa: netRevenuePaisa - cogsPaisa,
      };
    });

    return computeAbcAnalysis(mapped, {
      metric: query.metric ?? AbcMetric.REVENUE,
      aThresholdPct: query.aThresholdPct ?? 80,
      bThresholdPct: query.bThresholdPct ?? 95,
    });
  }

  // ================= 2. MARGIN ANALYSIS =================

  async getMarginAnalysis(tenantId: string, query: MarginAnalysisQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const branchId = query.branchId ?? null;
    const categoryId = query.categoryId ?? null;
    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;

    const rows = await this.prisma.$queryRaw<
      Array<{
        product_id: string;
        product_name: string;
        sku: string;
        category_name: string;
        quantity_sold: string;
        returned_quantity: string;
        gross_revenue_paisa: string;
        discount_given_paisa: string;
        net_revenue_paisa: string;
        cogs_paisa: string;
      }>
    >`
      SELECT
        p.id AS product_id,
        p.name AS product_name,
        p.sku,
        COALESCE(c.name, 'Uncategorized') AS category_name,
        COALESCE(SUM(GREATEST(0, si.quantity - si.returned_quantity)), 0)::float8 AS quantity_sold,
        COALESCE(SUM(si.returned_quantity), 0)::float8 AS returned_quantity,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND(si.gross_paisa * (GREATEST(0, si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS gross_revenue_paisa,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND((si.discount_paisa + si.promo_discount_paisa) * (GREATEST(0, si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS discount_given_paisa,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND((si.total_paisa - si.vat_paisa) * (GREATEST(0, si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS net_revenue_paisa,
        COALESCE(SUM(ROUND(GREATEST(0, si.quantity - si.returned_quantity) * si.unit_cost_paisa)), 0)::bigint AS cogs_paisa
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      INNER JOIN sale_items si ON si.product_id = p.id AND si.tenant_id = ${tenantId}::uuid
      INNER JOIN sales s ON s.id = si.sale_id
        AND s.tenant_id = ${tenantId}::uuid
        AND s.status <> 'VOIDED'
        AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
        AND (${startDate}::timestamptz IS NULL OR s.created_at >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR s.created_at <= ${endDate}::timestamptz)
      WHERE p.tenant_id = ${tenantId}::uuid
        AND (${categoryId}::uuid IS NULL OR p.category_id = ${categoryId}::uuid)
      GROUP BY p.id, p.name, p.sku, c.name
      HAVING COALESCE(SUM(si.quantity), 0) > 0
    `;

    const mapped = rows.map((r) => ({
      productId: r.product_id,
      productName: r.product_name,
      sku: r.sku,
      categoryName: r.category_name,
      quantitySold: Number(r.quantity_sold),
      returnedQuantity: Number(r.returned_quantity),
      grossRevenuePaisa: Number(r.gross_revenue_paisa),
      discountGivenPaisa: Number(r.discount_given_paisa),
      netRevenuePaisa: Number(r.net_revenue_paisa),
      cogsPaisa: Number(r.cogs_paisa),
    }));

    const result = computeMarginAnalysis(mapped, query.minMarginPercent ?? 10);
    return {
      ...result,
      items: result.items.slice(0, query.limit ?? 100),
    };
  }

  // ================= 3. SLOW / DEAD STOCK AGING =================

  async getStockAging(tenantId: string, query: StockAgingQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const branchId = query.branchId ?? null;
    const categoryId = query.categoryId ?? null;
    const asOfDate = query.asOfDate ?? new Date();
    const cutoff30 = new Date(asOfDate.getTime() - 30 * 24 * 60 * 60 * 1000);

    const rows = await this.prisma.$queryRaw<
      Array<{
        product_id: string;
        product_name: string;
        sku: string;
        category_name: string;
        branch_id: string;
        branch_name: string;
        current_quantity: string;
        unit_cost_paisa: string;
        selling_price_paisa: string;
        last_sold_at: Date | null;
        product_created_at: Date;
        units_sold_30d: string;
      }>
    >`
      SELECT
        p.id AS product_id,
        p.name AS product_name,
        p.sku,
        COALESCE(c.name, 'Uncategorized') AS category_name,
        b.id AS branch_id,
        b.name AS branch_name,
        sl.current_quantity::float8 AS current_quantity,
        p.cost_price::bigint AS unit_cost_paisa,
        p.selling_price::bigint AS selling_price_paisa,
        MAX(s.created_at) AS last_sold_at,
        p.created_at AS product_created_at,
        COALESCE(SUM(
          CASE WHEN s.created_at >= ${cutoff30}::timestamptz
            THEN GREATEST(0, si.quantity - si.returned_quantity)
            ELSE 0
          END
        ), 0)::float8 AS units_sold_30d
      FROM stock_levels sl
      INNER JOIN products p ON p.id = sl.product_id
      INNER JOIN branches b ON b.id = sl.branch_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN sale_items si ON si.product_id = sl.product_id AND si.tenant_id = ${tenantId}::uuid
      LEFT JOIN sales s ON s.id = si.sale_id
        AND s.tenant_id = ${tenantId}::uuid
        AND s.branch_id = sl.branch_id
        AND s.status <> 'VOIDED'
        AND s.created_at <= ${asOfDate}::timestamptz
      WHERE sl.tenant_id = ${tenantId}::uuid
        AND p.tenant_id = ${tenantId}::uuid
        AND p.is_active = true
        AND sl.current_quantity > 0
        AND (${branchId}::uuid IS NULL OR sl.branch_id = ${branchId}::uuid)
        AND (${categoryId}::uuid IS NULL OR p.category_id = ${categoryId}::uuid)
      GROUP BY p.id, p.name, p.sku, c.name, b.id, b.name, sl.current_quantity, p.cost_price, p.selling_price, p.created_at
    `;

    const mapped = rows.map((r) => ({
      productId: r.product_id,
      productName: r.product_name,
      sku: r.sku,
      categoryName: r.category_name,
      branchId: r.branch_id,
      branchName: r.branch_name,
      currentQuantity: Number(r.current_quantity),
      unitCostPaisa: Number(r.unit_cost_paisa),
      sellingPricePaisa: Number(r.selling_price_paisa),
      lastSoldAt: r.last_sold_at,
      productCreatedAt: r.product_created_at,
      unitsSoldLast30Days: Number(r.units_sold_30d),
    }));

    return computeStockAging(mapped, asOfDate, query.bucket);
  }

  // ================= 4. BASKET ANALYSIS & POS SUGGESTIONS =================

  private async loadBaskets(
    tenantId: string,
    filters: { branchId?: string; startDate?: Date; endDate?: Date; maxSales?: number },
  ) {
    const sales = await this.prisma.sale.findMany({
      where: {
        tenant_id: tenantId,
        status: { not: 'VOIDED' },
        ...(filters.branchId ? { branch_id: filters.branchId } : {}),
        ...(filters.startDate || filters.endDate
          ? {
              created_at: {
                ...(filters.startDate ? { gte: filters.startDate } : {}),
                ...(filters.endDate ? { lte: filters.endDate } : {}),
              },
            }
          : {}),
      },
      select: {
        id: true,
        items: {
          select: {
            product_id: true,
            product_name: true,
            sku: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
      take: filters.maxSales ?? 5000,
    });

    return sales.map((s) => ({
      saleId: s.id,
      items: s.items.map((i) => ({
        productId: i.product_id,
        productName: i.product_name,
        sku: i.sku,
      })),
    }));
  }

  async getBasketAnalysis(tenantId: string, query: BasketAnalysisQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const baskets = await this.loadBaskets(tenantId, {
      branchId: query.branchId,
      startDate: query.startDate,
      endDate: query.endDate,
      maxSales: 5000,
    });

    return computeBasketAssociations(baskets, {
      minSupportCount: query.minSupportCount ?? 2,
      minConfidence: query.minConfidence ?? 0.1,
      minLift: query.minLift ?? 1.0,
      limit: query.limit ?? 30,
    });
  }

  async getPosSuggestions(tenantId: string, query: PosSuggestionsQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    if (query.productIds.length === 0) {
      return { suggestions: [] };
    }

    const [tenant, baskets] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { allow_negative_stock: true },
      }),
      this.loadBaskets(tenantId, {
        maxSales: 2000,
      }),
    ]);

    const analysis = computeBasketAssociations(baskets, {
      minSupportCount: 1,
      minConfidence: 0.05,
      minLift: 0.5,
      limit: 150,
    });

    const cartSet = new Set(query.productIds);
    const candidateIds = Array.from(
      new Set(
        analysis.rules
          .filter((r) => cartSet.has(r.sourceProductId) && !cartSet.has(r.targetProductId))
          .map((r) => r.targetProductId),
      ),
    );

    if (candidateIds.length === 0) {
      return { suggestions: [] };
    }

    const products = await this.prisma.product.findMany({
      where: {
        tenant_id: tenantId,
        id: { in: candidateIds },
        is_active: true,
      },
      select: {
        id: true,
        selling_price: true,
        stock_levels: {
          where: query.branchId ? { branch_id: query.branchId } : {},
          select: { current_quantity: true, reserved_quantity: true },
        },
      },
    });

    const allowNegative = tenant?.allow_negative_stock ?? false;
    const catalogLookup = new Map<
      string,
      { sellingPricePaisa: number; currentQuantity: number; isAvailable: boolean }
    >();

    for (const p of products) {
      const currentQuantity = p.stock_levels.reduce(
        (sum, sl) => sum + Math.max(0, Number(sl.current_quantity) - Number(sl.reserved_quantity)),
        0,
      );
      catalogLookup.set(p.id, {
        sellingPricePaisa: Number(p.selling_price),
        currentQuantity,
        isAvailable: allowNegative || currentQuantity > 0,
      });
    }

    const suggestions = rankPosSuggestions(
      analysis.rules,
      query.productIds,
      catalogLookup,
      query.limit ?? 5,
    );

    return { suggestions };
  }

  // ================= 5. SEASONALITY-AWARE FORECASTING & REORDER SUGGESTIONS =================

  async getDemandForecast(
    tenantId: string,
    query: DemandForecastQueryInput,
    asOfDateInput?: Date,
  ) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const asOfDate = asOfDateInput ? new Date(asOfDateInput) : new Date();
    asOfDate.setUTCHours(23, 59, 59, 999);
    const lookbackDays = query.lookbackDays ?? 56;
    const startDate = new Date(asOfDate.getTime());
    startDate.setUTCHours(0, 0, 0, 0);
    startDate.setUTCDate(startDate.getUTCDate() - (lookbackDays - 1));

    const branchId = query.branchId ?? null;
    const categoryId = query.categoryId ?? null;

    const [productStockRows, dailySalesRows] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          product_id: string;
          product_name: string;
          sku: string;
          category_name: string;
          cost_price_paisa: string;
          current_stock: string;
          reorder_point: string;
        }>
      >`
        SELECT
          p.id AS product_id,
          p.name AS product_name,
          p.sku,
          COALESCE(c.name, 'Uncategorized') AS category_name,
          p.cost_price::bigint AS cost_price_paisa,
          COALESCE(SUM(GREATEST(0, sl.current_quantity - sl.reserved_quantity)), 0)::float8 AS current_stock,
          GREATEST(p.reorder_level, COALESCE(MAX(sl.reorder_point), 0))::float8 AS reorder_point
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN stock_levels sl ON sl.product_id = p.id
          AND sl.tenant_id = ${tenantId}::uuid
          AND (${branchId}::uuid IS NULL OR sl.branch_id = ${branchId}::uuid)
        WHERE p.tenant_id = ${tenantId}::uuid
          AND p.is_active = true
          AND (${categoryId}::uuid IS NULL OR p.category_id = ${categoryId}::uuid)
        GROUP BY p.id, p.name, p.sku, c.name, p.cost_price, p.reorder_level
      `,
      this.prisma.$queryRaw<
        Array<{
          product_id: string;
          sale_date: string;
          quantity_sold: string;
        }>
      >`
        SELECT
          si.product_id,
          TO_CHAR(DATE_TRUNC('day', s.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS sale_date,
          COALESCE(SUM(GREATEST(0, si.quantity - si.returned_quantity)), 0)::float8 AS quantity_sold
        FROM sale_items si
        INNER JOIN sales s ON s.id = si.sale_id
        WHERE si.tenant_id = ${tenantId}::uuid
          AND s.tenant_id = ${tenantId}::uuid
          AND s.status <> 'VOIDED'
          AND s.created_at >= ${startDate}::timestamptz
          AND s.created_at <= ${asOfDate}::timestamptz
          AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
        GROUP BY si.product_id, DATE_TRUNC('day', s.created_at AT TIME ZONE 'UTC')
      `,
    ]);

    const salesByProduct = new Map<string, Array<{ date: string; quantity: number }>>();
    for (const row of dailySalesRows) {
      const list = salesByProduct.get(row.product_id) ?? [];
      list.push({ date: row.sale_date, quantity: Number(row.quantity_sold) });
      salesByProduct.set(row.product_id, list);
    }

    const inputs = productStockRows.map((p) => ({
      productId: p.product_id,
      productName: p.product_name,
      sku: p.sku,
      categoryName: p.category_name,
      currentStock: Number(p.current_stock),
      reorderPoint: Number(p.reorder_point),
      costPricePaisa: Number(p.cost_price_paisa),
      dailySales: salesByProduct.get(p.product_id) ?? [],
    }));

    const result = computeSeasonalityForecast(inputs, {
      asOfDate,
      lookbackDays,
      leadTimeDays: query.leadTimeDays ?? 7,
      safetyDays: query.safetyDays ?? 7,
      onlyReorderNeeded: query.onlyReorderNeeded ?? false,
    });

    return {
      ...result,
      items: result.items.slice(0, query.limit ?? 100),
    };
  }

  // ================= 6. CASHIER ANOMALY SIGNALS =================

  private async resolveEffectiveThresholds(
    tenantId: string,
  ): Promise<{ thresholds: AnomalyThresholdConfig; businessStartHour: number; businessEndHour: number }> {
    const rules = await this.ensureDefaultAlertRules(tenantId);
    const thresholds: AnomalyThresholdConfig = { ...DEFAULT_ANOMALY_THRESHOLDS };
    let businessStartHour = 8;
    let businessEndHour = 22;

    for (const r of rules) {
      if (!r.is_enabled) continue;
      const val = Number(r.threshold_value);
      switch (r.signal_type) {
        case PrismaInsightSignalType.EXCESSIVE_VOIDS:
          thresholds.voidRatePercent = val;
          break;
        case PrismaInsightSignalType.EXCESSIVE_DISCOUNTS:
          thresholds.discountRatePercent = val;
          break;
        case PrismaInsightSignalType.EXCESSIVE_RETURNS:
          thresholds.returnRatePercent = val;
          break;
        case PrismaInsightSignalType.CASH_VARIANCE:
          thresholds.cashVariancePaisa = val;
          break;
        case PrismaInsightSignalType.AFTER_HOURS_SALES:
          thresholds.afterHoursMinCount = val;
          if (r.business_start_hour !== null) businessStartHour = r.business_start_hour;
          if (r.business_end_hour !== null) businessEndHour = r.business_end_hour;
          break;
      }
    }

    return { thresholds, businessStartHour, businessEndHour };
  }

  async getCashierAnomalies(tenantId: string, query: CashierAnomaliesQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const effective = await this.resolveEffectiveThresholds(tenantId);
    const businessStartHour = query.businessStartHour ?? effective.businessStartHour;
    const businessEndHour = query.businessEndHour ?? effective.businessEndHour;

    const endDate = query.endDate ? new Date(query.endDate) : new Date();
    const days = query.days ?? 14;
    const startDate = query.startDate
      ? new Date(query.startDate)
      : new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000);

    const branchId = query.branchId ?? null;
    const cashierId = query.cashierId ?? null;

    const [tenant, salesStatsRows, returnStatsRows, shiftStatsRows] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { cashier_max_discount_percent: true },
      }),
      this.prisma.$queryRaw<
        Array<{
          cashier_id: string;
          cashier_name: string;
          cashier_email: string;
          total_sales_count: string;
          completed_sales_count: string;
          gross_sales_paisa: string;
          void_count: string;
          void_amount_paisa: string;
          total_discount_paisa: string;
          high_discount_sales_count: string;
          after_hours_sales_count: string;
          after_hours_amount_paisa: string;
        }>
      >`
        SELECT
          u.id AS cashier_id,
          u.name AS cashier_name,
          u.email AS cashier_email,
          COUNT(s.id)::bigint AS total_sales_count,
          COUNT(s.id) FILTER (WHERE s.status <> 'VOIDED')::bigint AS completed_sales_count,
          COALESCE(SUM(s.subtotal_paisa) FILTER (WHERE s.status <> 'VOIDED'), 0)::bigint AS gross_sales_paisa,
          COUNT(s.id) FILTER (WHERE s.status = 'VOIDED')::bigint AS void_count,
          COALESCE(SUM(s.total_paisa) FILTER (WHERE s.status = 'VOIDED'), 0)::bigint AS void_amount_paisa,
          COALESCE(SUM(s.discount_paisa) FILTER (WHERE s.status <> 'VOIDED'), 0)::bigint AS total_discount_paisa,
          COUNT(s.id) FILTER (
            WHERE s.status <> 'VOIDED'
              AND s.subtotal_paisa > 0
              AND (s.discount_paisa::float8 / s.subtotal_paisa::float8) * 100 > ${Number(10)}
          )::bigint AS high_discount_sales_count,
          COUNT(s.id) FILTER (
            WHERE (EXTRACT(HOUR FROM (s.created_at AT TIME ZONE 'UTC')) < ${businessStartHour}::int
               OR EXTRACT(HOUR FROM (s.created_at AT TIME ZONE 'UTC')) >= ${businessEndHour}::int)
          )::bigint AS after_hours_sales_count,
          COALESCE(SUM(s.total_paisa) FILTER (
            WHERE (EXTRACT(HOUR FROM (s.created_at AT TIME ZONE 'UTC')) < ${businessStartHour}::int
               OR EXTRACT(HOUR FROM (s.created_at AT TIME ZONE 'UTC')) >= ${businessEndHour}::int)
          ), 0)::bigint AS after_hours_amount_paisa
        FROM users u
        INNER JOIN sales s ON s.cashier_id = u.id
          AND s.tenant_id = ${tenantId}::uuid
          AND s.created_at >= ${startDate}::timestamptz
          AND s.created_at <= ${endDate}::timestamptz
          AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
        WHERE u.tenant_id = ${tenantId}::uuid
          AND (${cashierId}::uuid IS NULL OR u.id = ${cashierId}::uuid)
        GROUP BY u.id, u.name, u.email
      `,
      this.prisma.$queryRaw<
        Array<{
          cashier_id: string;
          cashier_name: string;
          cashier_email: string;
          return_count: string;
          return_amount_paisa: string;
        }>
      >`
        SELECT
          u.id AS cashier_id,
          u.name AS cashier_name,
          u.email AS cashier_email,
          COUNT(sr.id)::bigint AS return_count,
          COALESCE(SUM(sr.total_paisa), 0)::bigint AS return_amount_paisa
        FROM sale_returns sr
        INNER JOIN users u ON u.id = sr.created_by AND u.tenant_id = ${tenantId}::uuid
        WHERE sr.tenant_id = ${tenantId}::uuid
          AND sr.created_at >= ${startDate}::timestamptz
          AND sr.created_at <= ${endDate}::timestamptz
          AND (${branchId}::uuid IS NULL OR sr.branch_id = ${branchId}::uuid)
          AND (${cashierId}::uuid IS NULL OR u.id = ${cashierId}::uuid)
        GROUP BY u.id, u.name, u.email
      `,
      this.prisma.$queryRaw<
        Array<{
          cashier_id: string;
          cashier_name: string;
          cashier_email: string;
          closed_shift_count: string;
          max_abs_variance_paisa: string;
          net_variance_paisa: string;
        }>
      >`
        SELECT
          u.id AS cashier_id,
          u.name AS cashier_name,
          u.email AS cashier_email,
          COUNT(sh.id)::bigint AS closed_shift_count,
          COALESCE(MAX(ABS(COALESCE(sh.variance_paisa, 0))), 0)::bigint AS max_abs_variance_paisa,
          COALESCE(SUM(COALESCE(sh.variance_paisa, 0)), 0)::bigint AS net_variance_paisa
        FROM shifts sh
        INNER JOIN users u ON u.id = sh.cashier_id AND u.tenant_id = ${tenantId}::uuid
        WHERE sh.tenant_id = ${tenantId}::uuid
          AND sh.status = 'CLOSED'
          AND sh.closed_at >= ${startDate}::timestamptz
          AND sh.closed_at <= ${endDate}::timestamptz
          AND (${branchId}::uuid IS NULL OR sh.branch_id = ${branchId}::uuid)
          AND (${cashierId}::uuid IS NULL OR u.id = ${cashierId}::uuid)
        GROUP BY u.id, u.name, u.email
      `,
    ]);

    // Merge by cashierId
    const cashierMap = new Map<string, CashierBehaviorInput>();
    const ensureEntry = (id: string, name: string, email: string): CashierBehaviorInput => {
      let existing = cashierMap.get(id);
      if (!existing) {
        existing = {
          cashierId: id,
          cashierName: name,
          cashierEmail: email,
          totalSalesCount: 0,
          completedSalesCount: 0,
          grossSalesPaisa: 0,
          voidCount: 0,
          voidAmountPaisa: 0,
          totalDiscountPaisa: 0,
          highDiscountSalesCount: 0,
          returnCount: 0,
          returnAmountPaisa: 0,
          closedShiftCount: 0,
          maxAbsShiftVariancePaisa: 0,
          netShiftVariancePaisa: 0,
          afterHoursSalesCount: 0,
          afterHoursAmountPaisa: 0,
        };
        cashierMap.set(id, existing);
      }
      return existing;
    };

    for (const r of salesStatsRows) {
      const entry = ensureEntry(r.cashier_id, r.cashier_name, r.cashier_email);
      entry.totalSalesCount = Number(r.total_sales_count);
      entry.completedSalesCount = Number(r.completed_sales_count);
      entry.grossSalesPaisa = Number(r.gross_sales_paisa);
      entry.voidCount = Number(r.void_count);
      entry.voidAmountPaisa = Number(r.void_amount_paisa);
      entry.totalDiscountPaisa = Number(r.total_discount_paisa);
      entry.highDiscountSalesCount = Number(r.high_discount_sales_count);
      entry.afterHoursSalesCount = Number(r.after_hours_sales_count);
      entry.afterHoursAmountPaisa = Number(r.after_hours_amount_paisa);
    }

    for (const r of returnStatsRows) {
      const entry = ensureEntry(r.cashier_id, r.cashier_name, r.cashier_email);
      entry.returnCount = Number(r.return_count);
      entry.returnAmountPaisa = Number(r.return_amount_paisa);
    }

    for (const r of shiftStatsRows) {
      const entry = ensureEntry(r.cashier_id, r.cashier_name, r.cashier_email);
      entry.closedShiftCount = Number(r.closed_shift_count);
      entry.maxAbsShiftVariancePaisa = Number(r.max_abs_variance_paisa);
      entry.netShiftVariancePaisa = Number(r.net_variance_paisa);
    }

    // Recompute highDiscountSalesCount accurately if tenant cashier_max_discount_percent differs from 10
    const maxDiscPct = Number(tenant?.cashier_max_discount_percent ?? 10);
    if (maxDiscPct !== 10 && cashierMap.size > 0) {
      const highDiscRows = await this.prisma.$queryRaw<
        Array<{ cashier_id: string; cnt: string }>
      >`
        SELECT s.cashier_id, COUNT(s.id)::bigint AS cnt
        FROM sales s
        WHERE s.tenant_id = ${tenantId}::uuid
          AND s.status <> 'VOIDED'
          AND s.subtotal_paisa > 0
          AND (s.discount_paisa::float8 / s.subtotal_paisa::float8) * 100 > ${maxDiscPct}
          AND s.created_at >= ${startDate}::timestamptz
          AND s.created_at <= ${endDate}::timestamptz
          AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
        GROUP BY s.cashier_id
      `;
      for (const entry of cashierMap.values()) {
        entry.highDiscountSalesCount = 0;
      }
      for (const hr of highDiscRows) {
        const entry = cashierMap.get(hr.cashier_id);
        if (entry) entry.highDiscountSalesCount = Number(hr.cnt);
      }
    }

    const analysis = detectCashierAnomalies(Array.from(cashierMap.values()), effective.thresholds);

    return {
      periodStart: startDate.toISOString(),
      periodEnd: endDate.toISOString(),
      businessHours: {
        startHour: businessStartHour,
        endHour: businessEndHour,
      },
      thresholds: effective.thresholds,
      ...analysis,
    };
  }

  // ================= 7. ALERT RULES, EVALUATION & ALERTS =================

  async ensureDefaultAlertRules(tenantId: string) {
    const existing = await this.prisma.insightAlertRule.findMany({
      where: { tenant_id: tenantId },
      orderBy: [{ signal_type: 'asc' }, { created_at: 'asc' }],
    });

    if (existing.length > 0) {
      return existing;
    }

    await this.prisma.insightAlertRule.createMany({
      data: DEFAULT_ALERT_RULES.map((rule) => ({
        tenant_id: tenantId,
        name: rule.name,
        signal_type: rule.signalType,
        is_enabled: true,
        severity: rule.severity,
        threshold_value: new Prisma.Decimal(rule.thresholdValue),
        threshold_unit: rule.thresholdUnit,
        lookback_days: rule.lookbackDays,
        business_start_hour: rule.businessStartHour,
        business_end_hour: rule.businessEndHour,
        notify_email: true,
      })),
    });

    return this.prisma.insightAlertRule.findMany({
      where: { tenant_id: tenantId },
      orderBy: [{ signal_type: 'asc' }, { created_at: 'asc' }],
    });
  }

  async listAlertRules(tenantId: string) {
    const rules = await this.ensureDefaultAlertRules(tenantId);
    return rules.map((r) => this.serializeAlertRule(r));
  }

  async createAlertRule(tenantId: string, userId: string, dto: CreateAlertRuleInput) {
    const created = await this.prisma.insightAlertRule.create({
      data: {
        tenant_id: tenantId,
        name: dto.name,
        signal_type: dto.signalType as PrismaInsightSignalType,
        is_enabled: dto.isEnabled ?? true,
        severity: dto.severity as InsightAlertSeverity,
        threshold_value: new Prisma.Decimal(dto.thresholdValue),
        threshold_unit: dto.thresholdUnit as InsightThresholdUnit,
        lookback_days: dto.lookbackDays ?? 7,
        business_start_hour: dto.businessStartHour ?? null,
        business_end_hour: dto.businessEndHour ?? null,
        notify_email: dto.notifyEmail ?? true,
        created_by: userId,
      },
    });
    return this.serializeAlertRule(created);
  }

  async updateAlertRule(tenantId: string, id: string, dto: UpdateAlertRuleInput) {
    const existing = await this.prisma.insightAlertRule.findFirst({
      where: { id, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Alert rule not found',
      });
    }

    const updated = await this.prisma.insightAlertRule.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.signalType !== undefined
          ? { signal_type: dto.signalType as PrismaInsightSignalType }
          : {}),
        ...(dto.isEnabled !== undefined ? { is_enabled: dto.isEnabled } : {}),
        ...(dto.severity !== undefined ? { severity: dto.severity as InsightAlertSeverity } : {}),
        ...(dto.thresholdValue !== undefined
          ? { threshold_value: new Prisma.Decimal(dto.thresholdValue) }
          : {}),
        ...(dto.thresholdUnit !== undefined
          ? { threshold_unit: dto.thresholdUnit as InsightThresholdUnit }
          : {}),
        ...(dto.lookbackDays !== undefined ? { lookback_days: dto.lookbackDays } : {}),
        ...(dto.businessStartHour !== undefined
          ? { business_start_hour: dto.businessStartHour }
          : {}),
        ...(dto.businessEndHour !== undefined ? { business_end_hour: dto.businessEndHour } : {}),
        ...(dto.notifyEmail !== undefined ? { notify_email: dto.notifyEmail } : {}),
      },
    });

    return this.serializeAlertRule(updated);
  }

  async deleteAlertRule(tenantId: string, id: string) {
    const existing = await this.prisma.insightAlertRule.findFirst({
      where: { id, tenant_id: tenantId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Alert rule not found',
      });
    }

    await this.prisma.insightAlertRule.delete({ where: { id } });
    return { deleted: true, id };
  }

  private serializeAlertRule(r: {
    id: string;
    tenant_id: string;
    name: string;
    signal_type: PrismaInsightSignalType;
    is_enabled: boolean;
    severity: InsightAlertSeverity;
    threshold_value: Prisma.Decimal;
    threshold_unit: InsightThresholdUnit;
    lookback_days: number;
    business_start_hour: number | null;
    business_end_hour: number | null;
    notify_email: boolean;
    created_at: Date;
    updated_at: Date;
  }) {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      name: r.name,
      signalType: r.signal_type as InsightSignalType,
      isEnabled: r.is_enabled,
      severity: r.severity as AlertSeverity,
      thresholdValue: Number(r.threshold_value),
      thresholdUnit: r.threshold_unit as ThresholdUnit,
      lookbackDays: r.lookback_days,
      businessStartHour: r.business_start_hour,
      businessEndHour: r.business_end_hour,
      notifyEmail: r.notify_email,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
    };
  }

  private serializeAlert(a: {
    id: string;
    tenant_id: string;
    rule_id: string | null;
    branch_id: string | null;
    cashier_id: string | null;
    signal_type: PrismaInsightSignalType;
    severity: InsightAlertSeverity;
    status: InsightAlertStatus;
    title: string;
    message: string;
    metric_value: Prisma.Decimal;
    threshold_value: Prisma.Decimal;
    fingerprint: string;
    metadata: Prisma.JsonValue | null;
    acknowledged_at: Date | null;
    resolved_at: Date | null;
    resolution_note: string | null;
    created_at: Date;
    updated_at: Date;
    cashier?: { id: string; name: string; email: string } | null;
    branch?: { id: string; name: string } | null;
  }) {
    return {
      id: a.id,
      tenantId: a.tenant_id,
      ruleId: a.rule_id,
      branchId: a.branch_id,
      branchName: a.branch?.name ?? null,
      cashierId: a.cashier_id,
      cashierName: a.cashier?.name ?? null,
      signalType: a.signal_type as InsightSignalType,
      severity: a.severity as AlertSeverity,
      status: a.status as AlertStatus,
      title: a.title,
      message: a.message,
      metricValue: Number(a.metric_value),
      thresholdValue: Number(a.threshold_value),
      fingerprint: a.fingerprint,
      metadata: (a.metadata as Record<string, unknown> | null) ?? null,
      acknowledgedAt: a.acknowledged_at ? a.acknowledged_at.toISOString() : null,
      resolvedAt: a.resolved_at ? a.resolved_at.toISOString() : null,
      resolutionNote: a.resolution_note,
      createdAt: a.created_at.toISOString(),
      updatedAt: a.updated_at.toISOString(),
    };
  }

  async evaluateAlertRules(tenantId: string, input: EvaluateAlertsInput = {}) {
    if (input.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, input.branchId);
    }

    const asOf = input.asOfDate ? new Date(input.asOfDate) : new Date();
    const dateBucket = asOf.toISOString().slice(0, 10);
    const rules = (await this.ensureDefaultAlertRules(tenantId)).filter((r) => r.is_enabled);

    const candidates: Array<{
      ruleId: string;
      branchId: string | null;
      cashierId: string | null;
      signalType: PrismaInsightSignalType;
      severity: InsightAlertSeverity;
      title: string;
      message: string;
      metricValue: number;
      thresholdValue: number;
      fingerprint: string;
      metadata: Record<string, unknown>;
    }> = [];

    const cashierRules = rules.filter(
      (r) =>
        r.signal_type === PrismaInsightSignalType.EXCESSIVE_VOIDS ||
        r.signal_type === PrismaInsightSignalType.EXCESSIVE_DISCOUNTS ||
        r.signal_type === PrismaInsightSignalType.EXCESSIVE_RETURNS ||
        r.signal_type === PrismaInsightSignalType.CASH_VARIANCE ||
        r.signal_type === PrismaInsightSignalType.AFTER_HOURS_SALES,
    );

    if (cashierRules.length > 0) {
      const anomalyRes = await this.getCashierAnomalies(tenantId, {
        branchId: input.branchId,
        endDate: asOf,
        days: Math.max(...cashierRules.map((r) => r.lookback_days), 7),
        businessStartHour: 8,
        businessEndHour: 22,
      });

      for (const sig of anomalyRes.signals) {
        const matchingRule = cashierRules.find(
          (r) => r.signal_type === (sig.signalType as PrismaInsightSignalType),
        );
        if (!matchingRule) continue;

        candidates.push({
          ruleId: matchingRule.id,
          branchId: input.branchId ?? null,
          cashierId: sig.cashierId,
          signalType: matchingRule.signal_type,
          severity: (sig.severity as InsightAlertSeverity) ?? matchingRule.severity,
          title: `${matchingRule.name}: ${sig.cashierName}`,
          message: sig.summary,
          metricValue: sig.metricValue,
          thresholdValue: sig.thresholdValue,
          fingerprint: `${matchingRule.id}:${sig.cashierId}:${dateBucket}`,
          metadata: {
            cashierEmail: sig.cashierEmail,
            peerAverage: sig.peerAverage,
            ...sig.evidence,
          },
        });
      }
    }

    const lowMarginRule = rules.find((r) => r.signal_type === PrismaInsightSignalType.LOW_MARGIN);
    if (lowMarginRule) {
      const startDate = new Date(asOf.getTime() - lowMarginRule.lookback_days * 24 * 60 * 60 * 1000);
      const marginRes = await this.getMarginAnalysis(tenantId, {
        branchId: input.branchId,
        startDate,
        endDate: asOf,
        minMarginPercent: Number(lowMarginRule.threshold_value),
        limit: 100,
      });
      const flaggedCount = marginRes.summary.lowMarginCount;
      if (flaggedCount > 0) {
        candidates.push({
          ruleId: lowMarginRule.id,
          branchId: input.branchId ?? null,
          cashierId: null,
          signalType: lowMarginRule.signal_type,
          severity: lowMarginRule.severity,
          title: `${flaggedCount} product(s) below ${Number(lowMarginRule.threshold_value)}% margin`,
          message: `Margin analysis detected ${flaggedCount} low-margin item(s) (${marginRes.summary.lossMakingCount} loss-making) over the last ${lowMarginRule.lookback_days} days.`,
          metricValue: flaggedCount,
          thresholdValue: Number(lowMarginRule.threshold_value),
          fingerprint: `${lowMarginRule.id}:margin:${dateBucket}`,
          metadata: {
            lowMarginCount: flaggedCount,
            lossMakingCount: marginRes.summary.lossMakingCount,
            weightedMarginPercent: marginRes.summary.weightedMarginPercent,
          },
        });
      }
    }

    const deadStockRule = rules.find(
      (r) => r.signal_type === PrismaInsightSignalType.DEAD_STOCK_HIGH,
    );
    if (deadStockRule) {
      const agingRes = await this.getStockAging(tenantId, {
        branchId: input.branchId,
        asOfDate: asOf,
      });
      const deadBucket = agingRes.buckets.find((b) => b.bucket === 'DEAD_90_PLUS');
      const deadVal = deadBucket?.costValuationPaisa ?? 0;
      if (deadVal >= Number(deadStockRule.threshold_value) && deadVal > 0) {
        candidates.push({
          ruleId: deadStockRule.id,
          branchId: input.branchId ?? null,
          cashierId: null,
          signalType: deadStockRule.signal_type,
          severity: deadStockRule.severity,
          title: `Dead stock value exceeds threshold (${deadBucket?.skuCount ?? 0} SKUs)`,
          message: `${deadBucket?.skuCount ?? 0} SKUs have not sold in 90+ days, locking ${(deadVal / 100).toFixed(2)} in inventory cost.`,
          metricValue: deadVal,
          thresholdValue: Number(deadStockRule.threshold_value),
          fingerprint: `${deadStockRule.id}:deadstock:${dateBucket}`,
          metadata: {
            skuCount: deadBucket?.skuCount ?? 0,
            deadStockValuePaisa: deadVal,
          },
        });
      }
    }

    const stockoutRule = rules.find((r) => r.signal_type === PrismaInsightSignalType.STOCKOUT_RISK);
    if (stockoutRule) {
      const forecast = await this.getDemandForecast(
        tenantId,
        {
          branchId: input.branchId,
          lookbackDays: stockoutRule.lookback_days,
          leadTimeDays: 7,
          safetyDays: 7,
          onlyReorderNeeded: true,
          limit: 100,
        },
        asOf,
      );
      if (forecast.summary.criticalCount >= Number(stockoutRule.threshold_value)) {
        candidates.push({
          ruleId: stockoutRule.id,
          branchId: input.branchId ?? null,
          cashierId: null,
          signalType: stockoutRule.signal_type,
          severity: stockoutRule.severity,
          title: `${forecast.summary.criticalCount} item(s) at critical stockout risk`,
          message: `Demand forecasting flagged ${forecast.summary.criticalCount} critical and ${forecast.summary.highCount} high-urgency reorder item(s).`,
          metricValue: forecast.summary.criticalCount,
          thresholdValue: Number(stockoutRule.threshold_value),
          fingerprint: `${stockoutRule.id}:stockout:${dateBucket}`,
          metadata: {
            criticalCount: forecast.summary.criticalCount,
            highCount: forecast.summary.highCount,
            estimatedReorderCostPaisa: forecast.summary.totalEstimatedOrderCostPaisa,
          },
        });
      }
    }

    let newAlertsCreated = 0;
    const createdAlerts = [];

    for (const c of candidates) {
      const existing = await this.prisma.insightAlert.findFirst({
        where: {
          tenant_id: tenantId,
          fingerprint: c.fingerprint,
        },
      });
      if (existing) continue;

      const created = await this.prisma.insightAlert.create({
        data: {
          tenant_id: tenantId,
          rule_id: c.ruleId,
          branch_id: c.branchId,
          cashier_id: c.cashierId,
          signal_type: c.signalType,
          severity: c.severity,
          status: InsightAlertStatus.OPEN,
          title: c.title,
          message: c.message,
          metric_value: new Prisma.Decimal(c.metricValue),
          threshold_value: new Prisma.Decimal(c.thresholdValue),
          fingerprint: c.fingerprint,
          metadata: c.metadata as Prisma.InputJsonValue,
        },
        include: {
          cashier: { select: { id: true, name: true, email: true } },
          branch: { select: { id: true, name: true } },
        },
      });
      newAlertsCreated += 1;
      createdAlerts.push(this.serializeAlert(created));
    }

    return {
      evaluatedRules: rules.length,
      signalsDetected: candidates.length,
      newAlertsCreated,
      createdAlerts,
    };
  }

  async listAlerts(tenantId: string, query: AlertsQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.InsightAlertWhereInput = {
      tenant_id: tenantId,
      ...(query.status ? { status: query.status as InsightAlertStatus } : {}),
      ...(query.severity ? { severity: query.severity as InsightAlertSeverity } : {}),
      ...(query.signalType ? { signal_type: query.signalType as PrismaInsightSignalType } : {}),
      ...(query.cashierId ? { cashier_id: query.cashierId } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.insightAlert.findMany({
        where,
        include: {
          cashier: { select: { id: true, name: true, email: true } },
          branch: { select: { id: true, name: true } },
        },
        orderBy: [{ status: 'asc' }, { created_at: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.insightAlert.count({ where }),
    ]);

    return {
      data: items.map((a) => this.serializeAlert(a)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async updateAlertStatus(
    tenantId: string,
    userId: string,
    id: string,
    dto: UpdateAlertStatusInput,
  ) {
    const existing = await this.prisma.insightAlert.findFirst({
      where: { id, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Insight alert not found',
      });
    }

    const now = new Date();
    const updated = await this.prisma.insightAlert.update({
      where: { id },
      data: {
        status: dto.status as InsightAlertStatus,
        ...(dto.status === AlertStatus.ACKNOWLEDGED
          ? { acknowledged_by: userId, acknowledged_at: now }
          : {}),
        ...(dto.status === AlertStatus.RESOLVED || dto.status === AlertStatus.DISMISSED
          ? {
              resolved_by: userId,
              resolved_at: now,
              ...(dto.resolutionNote !== undefined ? { resolution_note: dto.resolutionNote } : {}),
            }
          : {}),
        ...(dto.status === AlertStatus.OPEN
          ? { acknowledged_by: null, acknowledged_at: null, resolved_by: null, resolved_at: null }
          : {}),
      },
      include: {
        cashier: { select: { id: true, name: true, email: true } },
        branch: { select: { id: true, name: true } },
      },
    });

    return this.serializeAlert(updated);
  }

  // ================= 8. WEEKLY INSIGHTS DIGEST EMAIL =================

  async sendWeeklyDigestForTenant(tenantId: string, input: SendWeeklyDigestInput = {}) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, currency: true, status: true },
    });
    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Shop not found',
      });
    }

    const asOf = input.asOfDate ? new Date(input.asOfDate) : new Date();
    const startDate = new Date(asOf.getTime() - 7 * 24 * 60 * 60 * 1000);

    const evaluation = await this.evaluateAlertRules(tenantId, {
      branchId: input.branchId,
      asOfDate: asOf,
    });

    const [abc, margin, aging, forecast, anomalies, openAlertsCount] = await Promise.all([
      this.getAbcAnalysis(tenantId, {
        branchId: input.branchId,
        startDate,
        endDate: asOf,
        metric: AbcMetric.REVENUE,
        aThresholdPct: 80,
        bThresholdPct: 95,
      }),
      this.getMarginAnalysis(tenantId, {
        branchId: input.branchId,
        startDate,
        endDate: asOf,
        minMarginPercent: 10,
        limit: 50,
      }),
      this.getStockAging(tenantId, {
        branchId: input.branchId,
        asOfDate: asOf,
      }),
      this.getDemandForecast(
        tenantId,
        {
          branchId: input.branchId,
          lookbackDays: 56,
          leadTimeDays: 7,
          safetyDays: 7,
          onlyReorderNeeded: true,
          limit: 5,
        },
        asOf,
      ),
      this.getCashierAnomalies(tenantId, {
        branchId: input.branchId,
        startDate,
        endDate: asOf,
        days: 7,
        businessStartHour: 8,
        businessEndHour: 22,
      }),
      this.prisma.insightAlert.count({
        where: { tenant_id: tenantId, status: InsightAlertStatus.OPEN },
      }),
    ]);

    const recipients = await this.prisma.user.findMany({
      where: {
        tenant_id: tenantId,
        role: { in: [Role.OWNER, Role.MANAGER] },
        status: 'ACTIVE',
      },
      select: { email: true, name: true },
    });

    const curr = tenant.currency === 'BDT' ? '৳' : `${tenant.currency} `;
    const weekLabel = `${startDate.toISOString().slice(0, 10)} to ${asOf.toISOString().slice(0, 10)}`;
    const topA = abc.items.filter((i) => i.abcClass === 'A').slice(0, 5);
    const urgentReorders = forecast.items
      .filter((i) => i.urgency === ReorderUrgency.CRITICAL || i.urgency === ReorderUrgency.HIGH)
      .slice(0, 5);

    const subject = `[${tenant.name}] Weekly Insights & Fraud Digest (${weekLabel})`;
    const textLines = [
      `Weekly Business Insights & Fraud Signals — ${tenant.name} (${weekLabel})`,
      '',
      `7-Day Net Revenue: ${formatPaisa(margin.summary.totalNetRevenuePaisa, { currencySymbol: curr })}`,
      `7-Day Gross Profit: ${formatPaisa(margin.summary.totalGrossProfitPaisa, { currencySymbol: curr })} (${margin.summary.weightedMarginPercent}% margin)`,
      `Low/Negative Margin SKUs: ${margin.summary.lowMarginCount} (${margin.summary.lossMakingCount} loss-making)`,
      `Slow & Dead Stock Value: ${formatPaisa(aging.slowAndDeadValuePaisa, { currencySymbol: curr })}`,
      `Urgent Reorders Needed: ${forecast.summary.reorderNeededCount} (${forecast.summary.criticalCount} critical)`,
      `Cashier Anomaly Signals: ${anomalies.signals.length} (${openAlertsCount} open alert(s))`,
      '',
      'Top Class A Products:',
      ...(topA.length > 0
        ? topA.map(
            (i) =>
              `- ${i.productName} (${i.sku}): ${formatPaisa(i.netRevenuePaisa, { currencySymbol: curr })} (${i.sharePercent}%)`,
          )
        : ['- No sales in this period']),
      '',
      'Urgent Reorder Suggestions:',
      ...(urgentReorders.length > 0
        ? urgentReorders.map(
            (r) =>
              `- ${r.productName} (${r.sku}): Stock ${r.currentStock}, Order ${r.suggestedOrderQty} [${r.urgency}]`,
          )
        : ['- Stock levels healthy']),
      '',
      'Cashier Anomaly Signals:',
      ...(anomalies.signals.length > 0
        ? anomalies.signals.slice(0, 5).map((s) => `- [${s.severity}] ${s.cashierName}: ${s.summary}`)
        : ['- No anomalies detected']),
    ];

    const html = `
      <h2>Weekly Insights & Fraud Digest — ${tenant.name}</h2>
      <p>Period: <strong>${weekLabel}</strong></p>
      <ul>
        <li><strong>7-Day Net Revenue:</strong> ${formatPaisa(margin.summary.totalNetRevenuePaisa, { currencySymbol: curr })}</li>
        <li><strong>7-Day Gross Profit:</strong> ${formatPaisa(margin.summary.totalGrossProfitPaisa, { currencySymbol: curr })} (${margin.summary.weightedMarginPercent}% margin)</li>
        <li><strong>Slow & Dead Stock Value:</strong> ${formatPaisa(aging.slowAndDeadValuePaisa, { currencySymbol: curr })}</li>
        <li><strong>Urgent Reorders:</strong> ${forecast.summary.reorderNeededCount} item(s) (${forecast.summary.criticalCount} critical)</li>
        <li><strong>Cashier Anomaly Signals:</strong> ${anomalies.signals.length} signal(s), ${openAlertsCount} open alert(s)</li>
      </ul>
      <h3>Top Class A Products</h3>
      <ul>
        ${
          topA.length > 0
            ? topA
                .map(
                  (i) =>
                    `<li><strong>${i.productName}</strong> (${i.sku}): ${formatPaisa(i.netRevenuePaisa, { currencySymbol: curr })} (${i.sharePercent}%)</li>`,
                )
                .join('')
            : '<li>No sales in this period</li>'
        }
      </ul>
      <h3>Urgent Reorder Suggestions</h3>
      <ul>
        ${
          urgentReorders.length > 0
            ? urgentReorders
                .map(
                  (r) =>
                    `<li><strong>${r.productName}</strong> (${r.sku}): Stock ${r.currentStock}, Suggested Order ${r.suggestedOrderQty} (<em>${r.urgency}</em>)</li>`,
                )
                .join('')
            : '<li>All stock levels healthy</li>'
        }
      </ul>
      <h3>Cashier Anomaly Signals</h3>
      <ul>
        ${
          anomalies.signals.length > 0
            ? anomalies.signals
                .slice(0, 5)
                .map((s) => `<li><strong>[${s.severity}] ${s.cashierName}:</strong> ${s.summary}</li>`)
                .join('')
            : '<li>No cashier anomalies detected</li>'
        }
      </ul>
    `.trim();

    let emailsSent = 0;
    for (const recipient of recipients) {
      await this.notifications.sendEmail({
        tenantId,
        type: JobType.WEEKLY_INSIGHTS_DIGEST,
        recipientEmail: recipient.email,
        subject,
        text: textLines.join('\n'),
        html,
        metadata: {
          weekLabel,
          netRevenuePaisa: margin.summary.totalNetRevenuePaisa,
          anomalySignalsCount: anomalies.signals.length,
          newAlertsCreated: evaluation.newAlertsCreated,
        },
      });
      emailsSent += 1;
    }

    return {
      jobType: JobType.WEEKLY_INSIGHTS_DIGEST,
      tenantId,
      weekLabel,
      emailsSent,
      newAlertsCreated: evaluation.newAlertsCreated,
      summary: {
        netRevenuePaisa: margin.summary.totalNetRevenuePaisa,
        grossProfitPaisa: margin.summary.totalGrossProfitPaisa,
        slowAndDeadValuePaisa: aging.slowAndDeadValuePaisa,
        reorderNeededCount: forecast.summary.reorderNeededCount,
        anomalySignalsCount: anomalies.signals.length,
        openAlertsCount,
      },
    };
  }
}
