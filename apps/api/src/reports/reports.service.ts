import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { ProductionService } from '../production/production.service.js';
import { HrService } from '../hr/hr.service.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import {
  ApiErrorCode,
  Permission,
  ReportExportFormat,
  ReportType,
  Role,
  hasAnyPermission,
  type SatisfactionReportQueryInput,
} from '@dokandesk/shared';
import type {
  DashboardQueryInput,
  DeadStockQueryInput,
  LowStockReportQueryInput,
  ReportDateRangeQueryInput,
  SalesByCashierQueryInput,
  SalesByProductQueryInput,
  ShiftReportQueryInput,
  StockValuationQueryInput,
  ProductionYieldReportQueryInput,
  PayrollSummaryReportQueryInput,
} from './dto/reports.dto.js';

@Injectable()
export class ReportsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AccountsService) private readonly accountsService: AccountsService,
    @Inject(CustomersService) private readonly customersService: CustomersService,
    @Inject(ProductionService) private readonly productionService: ProductionService,
    @Inject(HrService) private readonly hrService: HrService,
  ) {}

  getCatalog() {
    return [
      {
        type: ReportType.DASHBOARD_SUMMARY,
        name: 'Dashboard Summary',
        category: 'Overview',
        formats: [],
        filters: ['branchId', 'trendDays'],
      },
      {
        type: ReportType.SALES_BY_DAY,
        name: 'Sales by Day',
        category: 'Sales',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'startDate', 'endDate'],
      },
      {
        type: ReportType.SALES_BY_PRODUCT,
        name: 'Sales by Product',
        category: 'Sales',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'categoryId', 'startDate', 'endDate', 'sortBy', 'limit'],
      },
      {
        type: ReportType.SALES_BY_CATEGORY,
        name: 'Sales by Category',
        category: 'Sales',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'startDate', 'endDate'],
      },
      {
        type: ReportType.SALES_BY_CASHIER,
        name: 'Sales by Cashier',
        category: 'Sales',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'cashierId', 'startDate', 'endDate'],
      },
      {
        type: ReportType.SALES_BY_BRANCH,
        name: 'Sales by Branch',
        category: 'Sales',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['startDate', 'endDate'],
      },
      {
        type: ReportType.PROFIT_BY_PRODUCT,
        name: 'Profit by Product',
        category: 'Financial',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'categoryId', 'startDate', 'endDate', 'limit'],
      },
      {
        type: ReportType.PROFIT_AND_LOSS,
        name: 'Simple Profit & Loss',
        category: 'Financial',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'startDate', 'endDate'],
      },
      {
        type: ReportType.VAT_SUMMARY,
        name: 'VAT Summary',
        category: 'Tax',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'startDate', 'endDate'],
      },
      {
        type: ReportType.STOCK_VALUATION,
        name: 'Stock Valuation',
        category: 'Inventory',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'categoryId', 'includeZero'],
      },
      {
        type: ReportType.DEAD_STOCK,
        name: 'Dead Stock',
        category: 'Inventory',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'days'],
      },
      {
        type: ReportType.LOW_STOCK,
        name: 'Low Stock Alert',
        category: 'Inventory',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId'],
      },
      {
        type: ReportType.DUES_AGING,
        name: 'Customer Dues Aging',
        category: 'Customers',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: [],
      },
      {
        type: ReportType.SUPPLIER_PAYABLES,
        name: 'Supplier Payables',
        category: 'Purchasing',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: [],
      },
      {
        type: ReportType.SHIFT_SUMMARY,
        name: 'Cashier Shift Report',
        category: 'Operations',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'cashierId', 'startDate', 'endDate'],
      },
      {
        type: ReportType.CASH_BOOK,
        name: 'Cash Book',
        category: 'Accounts',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['accountId', 'branchId', 'startDate', 'endDate'],
      },
      {
        type: ReportType.PROMOTION_PERFORMANCE,
        name: 'Promotion Performance',
        category: 'Sales',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'startDate', 'endDate'],
      },
      {
        type: ReportType.PRODUCTION_YIELD_VARIANCE,
        name: 'Production Yield Variance',
        category: 'Operations',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'startDate', 'endDate'],
      },
      {
        type: ReportType.PAYROLL_SUMMARY,
        name: 'Payroll Summary',
        category: 'Financial',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId'],
      },
      {
        type: ReportType.TRIAL_BALANCE,
        name: 'Trial Balance',
        category: 'Financial',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'startDate', 'endDate'],
      },
      {
        type: ReportType.GENERAL_LEDGER,
        name: 'General Ledger',
        category: 'Financial',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['accountId', 'branchId', 'startDate', 'endDate'],
      },
      {
        type: ReportType.BALANCE_SHEET,
        name: 'Balance Sheet',
        category: 'Financial',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'endDate'],
      },
      {
        type: ReportType.CASH_FLOW_SUMMARY,
        name: 'Cash Flow Summary',
        category: 'Financial',
        formats: [ReportExportFormat.CSV, ReportExportFormat.PDF],
        filters: ['branchId', 'startDate', 'endDate'],
      },
    ];
  }

  // ================= 1. DASHBOARD SUMMARY =================

  async getDashboardSummary(
    tenantId: string,
    user: AuthTokenPayload,
    query: DashboardQueryInput,
  ) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const role = user.role as Role;
    const isOwnShiftOnly =
      !hasAnyPermission(role, [
        Permission.REPORTS_ALL,
        Permission.REPORTS_FINANCIAL,
        Permission.REPORTS_STOCK,
      ]) && hasAnyPermission(role, [Permission.REPORTS_OWN_SHIFT]);

    const cashierScopeId = isOwnShiftOnly ? user.sub : null;
    const branchId = query.branchId ?? null;

    const now = new Date();
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const todayEnd = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999),
    );

    const trendDays = query.trendDays ?? 7;
    const trendStart = new Date(todayStart);
    trendStart.setUTCDate(trendStart.getUTCDate() - (trendDays - 1));

    const [
      todaySalesRows,
      todayCogsRows,
      todayReturnsRows,
      todayExpensesRows,
      accountBalances,
      receivablesPayables,
      lowStockReport,
      topProducts,
      dailyTrendRows,
    ] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          sales_count: string;
          gross_sales_paisa: string | null;
          net_sales_excl_vat_paisa: string | null;
          vat_paisa: string | null;
          total_sales_paisa: string | null;
        }>
      >`
        SELECT
          COUNT(*)::bigint AS sales_count,
          COALESCE(SUM(s.subtotal_paisa), 0)::bigint AS gross_sales_paisa,
          COALESCE(SUM(s.subtotal_paisa - s.discount_paisa), 0)::bigint AS net_sales_excl_vat_paisa,
          COALESCE(SUM(s.vat_paisa), 0)::bigint AS vat_paisa,
          COALESCE(SUM(s.total_paisa), 0)::bigint AS total_sales_paisa
        FROM sales s
        WHERE s.tenant_id = ${tenantId}::uuid
          AND s.status <> 'VOIDED'
          AND s.created_at >= ${todayStart}::timestamptz
          AND s.created_at <= ${todayEnd}::timestamptz
          AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
          AND (${cashierScopeId}::uuid IS NULL OR s.cashier_id = ${cashierScopeId}::uuid)
      `,
      this.prisma.$queryRaw<Array<{ cogs_paisa: string | null }>>`
        SELECT
          COALESCE(SUM(ROUND(si.quantity * si.unit_cost_paisa)), 0)::bigint AS cogs_paisa
        FROM sale_items si
        INNER JOIN sales s ON s.id = si.sale_id
        WHERE si.tenant_id = ${tenantId}::uuid
          AND s.tenant_id = ${tenantId}::uuid
          AND s.status <> 'VOIDED'
          AND s.created_at >= ${todayStart}::timestamptz
          AND s.created_at <= ${todayEnd}::timestamptz
          AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
          AND (${cashierScopeId}::uuid IS NULL OR s.cashier_id = ${cashierScopeId}::uuid)
      `,
      this.prisma.$queryRaw<
        Array<{
          returns_excl_vat_paisa: string | null;
          returns_total_paisa: string | null;
          returned_cogs_paisa: string | null;
        }>
      >`
        SELECT
          COALESCE(SUM(sri.total_paisa - sri.vat_paisa), 0)::bigint AS returns_excl_vat_paisa,
          COALESCE(SUM(sri.total_paisa), 0)::bigint AS returns_total_paisa,
          COALESCE(SUM(ROUND(sri.quantity * si.unit_cost_paisa)), 0)::bigint AS returned_cogs_paisa
        FROM sale_return_items sri
        INNER JOIN sale_returns sr ON sr.id = sri.sale_return_id
        INNER JOIN sale_items si ON si.id = sri.sale_item_id
        INNER JOIN sales s ON s.id = sr.sale_id
        WHERE sri.tenant_id = ${tenantId}::uuid
          AND sr.tenant_id = ${tenantId}::uuid
          AND s.status <> 'VOIDED'
          AND sr.created_at >= ${todayStart}::timestamptz
          AND sr.created_at <= ${todayEnd}::timestamptz
          AND (${branchId}::uuid IS NULL OR sr.branch_id = ${branchId}::uuid)
          AND (${cashierScopeId}::uuid IS NULL OR s.cashier_id = ${cashierScopeId}::uuid)
      `,
      isOwnShiftOnly
        ? Promise.resolve([{ expenses_paisa: '0' }])
        : this.prisma.$queryRaw<Array<{ expenses_paisa: string | null }>>`
            SELECT COALESCE(SUM(e.amount_paisa), 0)::bigint AS expenses_paisa
            FROM expenses e
            WHERE e.tenant_id = ${tenantId}::uuid
              AND e.status = 'POSTED'
              AND e.expense_date >= ${todayStart}::timestamptz
              AND e.expense_date <= ${todayEnd}::timestamptz
              AND (${branchId}::uuid IS NULL OR e.branch_id = ${branchId}::uuid)
          `,
      isOwnShiftOnly
        ? Promise.resolve({
            summary: {
              cashTotalPaisa: 0,
              bankTotalPaisa: 0,
              mobileMoneyTotalPaisa: 0,
              totalBalancePaisa: 0,
            },
          })
        : this.accountsService.listMoneyAccounts(tenantId, {}),
      isOwnShiftOnly
        ? Promise.resolve({
            totalCustomerReceivablesPaisa: 0,
            customersWithDueCount: 0,
            totalSupplierPayablesPaisa: 0,
            suppliersWithPayableCount: 0,
          })
        : this.accountsService.getReceivablesPayablesSummary(tenantId),
      this.getLowStockReport(tenantId, { branchId: query.branchId }),
      this.getSalesByProductInternal(tenantId, {
        branchId: query.branchId,
        startDate: trendStart,
        endDate: todayEnd,
        sortBy: 'revenue',
        limit: 5,
        cashierScopeId,
      }),
      this.getDailyTrendRows(tenantId, {
        branchId,
        cashierScopeId,
        startDate: trendStart,
        endDate: todayEnd,
      }),
    ]);

    const todaySalesCount = Number(todaySalesRows[0]?.sales_count ?? 0);
    const todayTotalSalesPaisa = Number(todaySalesRows[0]?.total_sales_paisa ?? 0);
    const todayNetExclVatPaisa = Number(todaySalesRows[0]?.net_sales_excl_vat_paisa ?? 0);
    const todayVatPaisa = Number(todaySalesRows[0]?.vat_paisa ?? 0);
    const todayReturnsTotalPaisa = Number(todayReturnsRows[0]?.returns_total_paisa ?? 0);
    const todayReturnsExclVatPaisa = Number(todayReturnsRows[0]?.returns_excl_vat_paisa ?? 0);
    const todayNetCogsPaisa =
      Number(todayCogsRows[0]?.cogs_paisa ?? 0) -
      Number(todayReturnsRows[0]?.returned_cogs_paisa ?? 0);
    const todayExpensesPaisa = Number(todayExpensesRows[0]?.expenses_paisa ?? 0);
    const todayGrossProfitPaisa =
      todayNetExclVatPaisa - todayReturnsExclVatPaisa - todayNetCogsPaisa;
    const todayNetProfitPaisa = todayGrossProfitPaisa - todayExpensesPaisa;

    // Zero-fill trend series
    const trendMap = new Map(dailyTrendRows.map((r) => [r.date, r]));
    const salesTrend: Array<{
      date: string;
      salesCount: number;
      revenuePaisa: number;
      profitPaisa: number;
    }> = [];
    for (let i = 0; i < trendDays; i++) {
      const d = new Date(trendStart);
      d.setUTCDate(trendStart.getUTCDate() + i);
      const key = d.toISOString().slice(0, 10);
      const row = trendMap.get(key);
      salesTrend.push({
        date: key,
        salesCount: row?.salesCount ?? 0,
        revenuePaisa: row?.netSalesPaisa ?? 0,
        profitPaisa: isOwnShiftOnly ? 0 : (row?.grossProfitPaisa ?? 0),
      });
    }

    return {
      today: {
        salesCount: todaySalesCount,
        grossSalesPaisa: Number(todaySalesRows[0]?.gross_sales_paisa ?? 0),
        totalSalesPaisa: todayTotalSalesPaisa,
        vatPaisa: todayVatPaisa,
        returnsPaisa: todayReturnsTotalPaisa,
        netSalesPaisa: todayTotalSalesPaisa - todayReturnsTotalPaisa,
        cogsPaisa: isOwnShiftOnly ? 0 : todayNetCogsPaisa,
        grossProfitPaisa: isOwnShiftOnly ? 0 : todayGrossProfitPaisa,
        expensesPaisa: isOwnShiftOnly ? 0 : todayExpensesPaisa,
        profitPaisa: isOwnShiftOnly ? 0 : todayNetProfitPaisa,
      },
      cashInHandPaisa: accountBalances.summary.cashTotalPaisa,
      accountsSummary: accountBalances.summary,
      dues: {
        totalCustomerReceivablesPaisa: receivablesPayables.totalCustomerReceivablesPaisa,
        customersWithDueCount: receivablesPayables.customersWithDueCount,
        totalSupplierPayablesPaisa: receivablesPayables.totalSupplierPayablesPaisa,
        suppliersWithPayableCount: receivablesPayables.suppliersWithPayableCount,
      },
      lowStock: {
        count: lowStockReport.totalCount,
        items: lowStockReport.items.slice(0, 10),
      },
      topProducts: topProducts.items,
      salesTrend,
    };
  }

  // ================= 2. SALES & PROFIT REPORTS =================

  async getSalesByDay(tenantId: string, query: ReportDateRangeQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const rows = await this.getDailyTrendRows(tenantId, {
      branchId: query.branchId ?? null,
      cashierScopeId: null,
      startDate: query.startDate ?? null,
      endDate: query.endDate ?? null,
    });

    const summary = rows.reduce(
      (acc, r) => ({
        salesCount: acc.salesCount + r.salesCount,
        grossSalesPaisa: acc.grossSalesPaisa + r.grossSalesPaisa,
        discountPaisa: acc.discountPaisa + r.discountPaisa,
        vatPaisa: acc.vatPaisa + r.vatPaisa,
        netSalesPaisa: acc.netSalesPaisa + r.netSalesPaisa,
        paidPaisa: acc.paidPaisa + r.paidPaisa,
        duePaisa: acc.duePaisa + r.duePaisa,
        cogsPaisa: acc.cogsPaisa + r.cogsPaisa,
        grossProfitPaisa: acc.grossProfitPaisa + r.grossProfitPaisa,
      }),
      {
        salesCount: 0,
        grossSalesPaisa: 0,
        discountPaisa: 0,
        vatPaisa: 0,
        netSalesPaisa: 0,
        paidPaisa: 0,
        duePaisa: 0,
        cogsPaisa: 0,
        grossProfitPaisa: 0,
      },
    );

    return { items: rows, summary };
  }

  async getSalesByProduct(tenantId: string, query: SalesByProductQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }
    return this.getSalesByProductInternal(tenantId, { ...query, cashierScopeId: null });
  }

  async getProfitByProduct(tenantId: string, query: SalesByProductQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }
    return this.getSalesByProductInternal(tenantId, {
      ...query,
      sortBy: query.sortBy ?? 'profit',
      cashierScopeId: null,
    });
  }

  async getSalesByCategory(tenantId: string, query: ReportDateRangeQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const branchId = query.branchId ?? null;
    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;

    const rows = await this.prisma.$queryRaw<
      Array<{
        category_id: string | null;
        category_name: string;
        product_count: string;
        quantity_sold: string;
        net_revenue_paisa: string;
        vat_paisa: string;
        cogs_paisa: string;
      }>
    >`
      SELECT
        p.category_id,
        COALESCE(c.name, 'Uncategorized') AS category_name,
        COUNT(DISTINCT p.id)::bigint AS product_count,
        COALESCE(SUM(si.quantity - si.returned_quantity), 0)::float8 AS quantity_sold,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND((si.total_paisa - si.vat_paisa) * ((si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS net_revenue_paisa,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND(si.vat_paisa * ((si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS vat_paisa,
        COALESCE(SUM(ROUND((si.quantity - si.returned_quantity) * si.unit_cost_paisa)), 0)::bigint AS cogs_paisa
      FROM sale_items si
      INNER JOIN sales s ON s.id = si.sale_id
      INNER JOIN products p ON p.id = si.product_id
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE si.tenant_id = ${tenantId}::uuid
        AND s.tenant_id = ${tenantId}::uuid
        AND s.status <> 'VOIDED'
        AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
        AND (${startDate}::timestamptz IS NULL OR s.created_at >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR s.created_at <= ${endDate}::timestamptz)
      GROUP BY p.category_id, c.name
      ORDER BY net_revenue_paisa DESC
    `;

    const items = rows.map((r) => {
      const netRevenuePaisa = Number(r.net_revenue_paisa);
      const cogsPaisa = Number(r.cogs_paisa);
      return {
        categoryId: r.category_id,
        categoryName: r.category_name,
        productCount: Number(r.product_count),
        quantitySold: Number(r.quantity_sold),
        netRevenuePaisa,
        vatPaisa: Number(r.vat_paisa),
        cogsPaisa,
        grossProfitPaisa: netRevenuePaisa - cogsPaisa,
      };
    });

    return {
      items,
      summary: {
        netRevenuePaisa: items.reduce((s, i) => s + i.netRevenuePaisa, 0),
        cogsPaisa: items.reduce((s, i) => s + i.cogsPaisa, 0),
        grossProfitPaisa: items.reduce((s, i) => s + i.grossProfitPaisa, 0),
      },
    };
  }

  async getSalesByCashier(
    tenantId: string,
    user: AuthTokenPayload,
    query: SalesByCashierQueryInput,
  ) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const role = user.role as Role;
    const isOwnShiftOnly =
      !hasAnyPermission(role, [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL]) &&
      hasAnyPermission(role, [Permission.REPORTS_OWN_SHIFT]);

    const cashierId = isOwnShiftOnly ? user.sub : (query.cashierId ?? null);
    const branchId = query.branchId ?? null;
    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;

    const rows = await this.prisma.$queryRaw<
      Array<{
        cashier_id: string;
        cashier_name: string;
        cashier_email: string;
        sales_count: string;
        voided_count: string;
        total_sales_paisa: string;
        discount_paisa: string;
        vat_paisa: string;
        paid_paisa: string;
        due_paisa: string;
      }>
    >`
      SELECT
        u.id AS cashier_id,
        u.name AS cashier_name,
        u.email AS cashier_email,
        COUNT(*) FILTER (WHERE s.status <> 'VOIDED')::bigint AS sales_count,
        COUNT(*) FILTER (WHERE s.status = 'VOIDED')::bigint AS voided_count,
        COALESCE(SUM(CASE WHEN s.status <> 'VOIDED' THEN s.total_paisa ELSE 0 END), 0)::bigint AS total_sales_paisa,
        COALESCE(SUM(CASE WHEN s.status <> 'VOIDED' THEN s.discount_paisa ELSE 0 END), 0)::bigint AS discount_paisa,
        COALESCE(SUM(CASE WHEN s.status <> 'VOIDED' THEN s.vat_paisa ELSE 0 END), 0)::bigint AS vat_paisa,
        COALESCE(SUM(CASE WHEN s.status <> 'VOIDED' THEN s.paid_paisa ELSE 0 END), 0)::bigint AS paid_paisa,
        COALESCE(SUM(CASE WHEN s.status <> 'VOIDED' THEN s.due_paisa ELSE 0 END), 0)::bigint AS due_paisa
      FROM sales s
      INNER JOIN users u ON u.id = s.cashier_id
      WHERE s.tenant_id = ${tenantId}::uuid
        AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
        AND (${cashierId}::uuid IS NULL OR s.cashier_id = ${cashierId}::uuid)
        AND (${startDate}::timestamptz IS NULL OR s.created_at >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR s.created_at <= ${endDate}::timestamptz)
      GROUP BY u.id, u.name, u.email
      ORDER BY total_sales_paisa DESC
    `;

    return {
      items: rows.map((r) => ({
        cashierId: r.cashier_id,
        cashierName: r.cashier_name,
        cashierEmail: r.cashier_email,
        salesCount: Number(r.sales_count),
        voidedCount: Number(r.voided_count),
        totalSalesPaisa: Number(r.total_sales_paisa),
        discountPaisa: Number(r.discount_paisa),
        vatPaisa: Number(r.vat_paisa),
        paidPaisa: Number(r.paid_paisa),
        duePaisa: Number(r.due_paisa),
      })),
    };
  }

  async getSalesByBranch(tenantId: string, query: ReportDateRangeQueryInput) {
    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;

    const rows = await this.prisma.$queryRaw<
      Array<{
        branch_id: string;
        branch_name: string;
        branch_code: string;
        sales_count: string;
        net_revenue_paisa: string;
        vat_paisa: string;
        total_sales_paisa: string;
        cogs_paisa: string;
      }>
    >`
      SELECT
        b.id AS branch_id,
        b.name AS branch_name,
        b.code AS branch_code,
        COUNT(DISTINCT s.id)::bigint AS sales_count,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND((si.total_paisa - si.vat_paisa) * ((si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS net_revenue_paisa,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND(si.vat_paisa * ((si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS vat_paisa,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND(si.total_paisa * ((si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS total_sales_paisa,
        COALESCE(SUM(ROUND((si.quantity - si.returned_quantity) * si.unit_cost_paisa)), 0)::bigint AS cogs_paisa
      FROM branches b
      LEFT JOIN sales s ON s.branch_id = b.id
        AND s.tenant_id = ${tenantId}::uuid
        AND s.status <> 'VOIDED'
        AND (${startDate}::timestamptz IS NULL OR s.created_at >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR s.created_at <= ${endDate}::timestamptz)
      LEFT JOIN sale_items si ON si.sale_id = s.id AND si.tenant_id = ${tenantId}::uuid
      WHERE b.tenant_id = ${tenantId}::uuid
      GROUP BY b.id, b.name, b.code
      ORDER BY total_sales_paisa DESC
    `;

    return {
      items: rows.map((r) => {
        const netRevenuePaisa = Number(r.net_revenue_paisa);
        const cogsPaisa = Number(r.cogs_paisa);
        return {
          branchId: r.branch_id,
          branchName: r.branch_name,
          branchCode: r.branch_code,
          salesCount: Number(r.sales_count),
          netRevenuePaisa,
          vatPaisa: Number(r.vat_paisa),
          totalSalesPaisa: Number(r.total_sales_paisa),
          cogsPaisa,
          grossProfitPaisa: netRevenuePaisa - cogsPaisa,
        };
      }),
    };
  }

  // ================= 3. INVENTORY REPORTS =================

  async getStockValuation(tenantId: string, query: StockValuationQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const branchId = query.branchId ?? null;
    const categoryId = query.categoryId ?? null;
    const includeZero = query.includeZero ?? false;

    const rows = await this.prisma.$queryRaw<
      Array<{
        product_id: string;
        product_name: string;
        sku: string;
        category_name: string;
        branch_id: string;
        branch_name: string;
        current_quantity: string;
        cost_price_paisa: string;
        selling_price_paisa: string;
        cost_valuation_paisa: string;
        retail_valuation_paisa: string;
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
        p.cost_price::bigint AS cost_price_paisa,
        p.selling_price::bigint AS selling_price_paisa,
        ROUND(sl.current_quantity * p.cost_price)::bigint AS cost_valuation_paisa,
        ROUND(sl.current_quantity * p.selling_price)::bigint AS retail_valuation_paisa
      FROM stock_levels sl
      INNER JOIN products p ON p.id = sl.product_id
      INNER JOIN branches b ON b.id = sl.branch_id
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE sl.tenant_id = ${tenantId}::uuid
        AND p.tenant_id = ${tenantId}::uuid
        AND p.is_active = true
        AND (${branchId}::uuid IS NULL OR sl.branch_id = ${branchId}::uuid)
        AND (${categoryId}::uuid IS NULL OR p.category_id = ${categoryId}::uuid)
        AND (${includeZero}::boolean = true OR sl.current_quantity > 0)
      ORDER BY cost_valuation_paisa DESC, p.name ASC
    `;

    const items = rows.map((r) => {
      const costValuationPaisa = Number(r.cost_valuation_paisa);
      const retailValuationPaisa = Number(r.retail_valuation_paisa);
      return {
        productId: r.product_id,
        productName: r.product_name,
        sku: r.sku,
        categoryName: r.category_name,
        branchId: r.branch_id,
        branchName: r.branch_name,
        currentQuantity: Number(r.current_quantity),
        unitCostPaisa: Number(r.cost_price_paisa),
        sellingPricePaisa: Number(r.selling_price_paisa),
        costValuationPaisa,
        retailValuationPaisa,
        potentialProfitPaisa: retailValuationPaisa - costValuationPaisa,
      };
    });

    const summary = items.reduce(
      (acc, i) => ({
        skuCount: acc.skuCount + 1,
        totalUnits: acc.totalUnits + i.currentQuantity,
        totalCostValuationPaisa: acc.totalCostValuationPaisa + i.costValuationPaisa,
        totalRetailValuationPaisa: acc.totalRetailValuationPaisa + i.retailValuationPaisa,
        totalPotentialProfitPaisa: acc.totalPotentialProfitPaisa + i.potentialProfitPaisa,
      }),
      {
        skuCount: 0,
        totalUnits: 0,
        totalCostValuationPaisa: 0,
        totalRetailValuationPaisa: 0,
        totalPotentialProfitPaisa: 0,
      },
    );

    return { items, summary };
  }

  async getDeadStock(tenantId: string, query: DeadStockQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const days = query.days ?? 30;
    const branchId = query.branchId ?? null;
    const cutoff = new Date();
    cutoff.setUTCDate(cutoff.getUTCDate() - days);

    const rows = await this.prisma.$queryRaw<
      Array<{
        product_id: string;
        product_name: string;
        sku: string;
        branch_id: string;
        branch_name: string;
        current_quantity: string;
        cost_valuation_paisa: string;
        last_sold_at: Date | null;
      }>
    >`
      SELECT
        p.id AS product_id,
        p.name AS product_name,
        p.sku,
        b.id AS branch_id,
        b.name AS branch_name,
        sl.current_quantity::float8 AS current_quantity,
        ROUND(sl.current_quantity * p.cost_price)::bigint AS cost_valuation_paisa,
        MAX(s.created_at) AS last_sold_at
      FROM stock_levels sl
      INNER JOIN products p ON p.id = sl.product_id
      INNER JOIN branches b ON b.id = sl.branch_id
      LEFT JOIN sale_items si ON si.product_id = sl.product_id AND si.tenant_id = ${tenantId}::uuid
      LEFT JOIN sales s ON s.id = si.sale_id
        AND s.tenant_id = ${tenantId}::uuid
        AND s.branch_id = sl.branch_id
        AND s.status <> 'VOIDED'
      WHERE sl.tenant_id = ${tenantId}::uuid
        AND p.tenant_id = ${tenantId}::uuid
        AND p.is_active = true
        AND sl.current_quantity > 0
        AND (${branchId}::uuid IS NULL OR sl.branch_id = ${branchId}::uuid)
      GROUP BY p.id, p.name, p.sku, b.id, b.name, sl.current_quantity, p.cost_price
      HAVING MAX(s.created_at) IS NULL OR MAX(s.created_at) < ${cutoff}::timestamptz
      ORDER BY cost_valuation_paisa DESC
    `;

    const nowMs = Date.now();
    const items = rows.map((r) => ({
      productId: r.product_id,
      productName: r.product_name,
      sku: r.sku,
      branchId: r.branch_id,
      branchName: r.branch_name,
      currentQuantity: Number(r.current_quantity),
      costValuationPaisa: Number(r.cost_valuation_paisa),
      lastSoldAt: r.last_sold_at ? r.last_sold_at.toISOString() : null,
      daysSinceLastSale: r.last_sold_at
        ? Math.floor((nowMs - r.last_sold_at.getTime()) / (1000 * 60 * 60 * 24))
        : null,
    }));

    return {
      thresholdDays: days,
      totalCount: items.length,
      totalDeadStockValuePaisa: items.reduce((s, i) => s + i.costValuationPaisa, 0),
      items,
    };
  }

  async getLowStockReport(tenantId: string, query: LowStockReportQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const branchId = query.branchId ?? null;

    const rows = await this.prisma.$queryRaw<
      Array<{
        product_id: string;
        product_name: string;
        sku: string;
        branch_id: string;
        branch_name: string;
        current_quantity: string;
        reorder_level: string;
      }>
    >`
      SELECT
        p.id AS product_id,
        p.name AS product_name,
        p.sku,
        b.id AS branch_id,
        b.name AS branch_name,
        sl.current_quantity::float8 AS current_quantity,
        GREATEST(sl.reorder_point, p.reorder_level)::float8 AS reorder_level
      FROM stock_levels sl
      INNER JOIN products p ON p.id = sl.product_id
      INNER JOIN branches b ON b.id = sl.branch_id
      WHERE sl.tenant_id = ${tenantId}::uuid
        AND p.tenant_id = ${tenantId}::uuid
        AND p.is_active = true
        AND (${branchId}::uuid IS NULL OR sl.branch_id = ${branchId}::uuid)
        AND sl.current_quantity <= GREATEST(sl.reorder_point, p.reorder_level)
        AND GREATEST(sl.reorder_point, p.reorder_level) > 0
      ORDER BY (sl.current_quantity - GREATEST(sl.reorder_point, p.reorder_level)) ASC, p.name ASC
    `;

    const items = rows.map((r) => ({
      productId: r.product_id,
      productName: r.product_name,
      sku: r.sku,
      branchId: r.branch_id,
      branchName: r.branch_name,
      currentQuantity: Number(r.current_quantity),
      reorderLevel: Number(r.reorder_level),
      shortfall: Math.max(0, Number(r.reorder_level) - Number(r.current_quantity)),
    }));

    return { totalCount: items.length, items };
  }

  // ================= 4. TAX, DUES, PAYABLES & SHIFTS =================

  async getVatSummary(tenantId: string, query: ReportDateRangeQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const branchId = query.branchId ?? null;
    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;

    const [salesByRateRows, returnVatRows, purchaseVatRows] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          vat_rate_percent: string;
          taxable_sales_paisa: string;
          output_vat_paisa: string;
        }>
      >`
        SELECT
          si.vat_rate_percent::float8 AS vat_rate_percent,
          COALESCE(SUM(si.total_paisa - si.vat_paisa), 0)::bigint AS taxable_sales_paisa,
          COALESCE(SUM(si.vat_paisa), 0)::bigint AS output_vat_paisa
        FROM sale_items si
        INNER JOIN sales s ON s.id = si.sale_id
        WHERE si.tenant_id = ${tenantId}::uuid
          AND s.tenant_id = ${tenantId}::uuid
          AND s.status <> 'VOIDED'
          AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
          AND (${startDate}::timestamptz IS NULL OR s.created_at >= ${startDate}::timestamptz)
          AND (${endDate}::timestamptz IS NULL OR s.created_at <= ${endDate}::timestamptz)
        GROUP BY si.vat_rate_percent
        ORDER BY si.vat_rate_percent ASC
      `,
      this.prisma.$queryRaw<
        Array<{
          returned_taxable_paisa: string | null;
          returned_vat_paisa: string | null;
        }>
      >`
        SELECT
          COALESCE(SUM(sri.total_paisa - sri.vat_paisa), 0)::bigint AS returned_taxable_paisa,
          COALESCE(SUM(sri.vat_paisa), 0)::bigint AS returned_vat_paisa
        FROM sale_return_items sri
        INNER JOIN sale_returns sr ON sr.id = sri.sale_return_id
        INNER JOIN sales s ON s.id = sr.sale_id
        WHERE sri.tenant_id = ${tenantId}::uuid
          AND sr.tenant_id = ${tenantId}::uuid
          AND s.status <> 'VOIDED'
          AND (${branchId}::uuid IS NULL OR sr.branch_id = ${branchId}::uuid)
          AND (${startDate}::timestamptz IS NULL OR sr.created_at >= ${startDate}::timestamptz)
          AND (${endDate}::timestamptz IS NULL OR sr.created_at <= ${endDate}::timestamptz)
      `,
      this.prisma.$queryRaw<Array<{ input_vat_paisa: string | null }>>`
        SELECT COALESCE(SUM(pi.tax_paisa), 0)::bigint AS input_vat_paisa
        FROM purchase_invoices pi
        WHERE pi.tenant_id = ${tenantId}::uuid
          AND pi.status = 'RECEIVED'
          AND (${branchId}::uuid IS NULL OR pi.branch_id = ${branchId}::uuid)
          AND (${startDate}::timestamptz IS NULL OR pi.invoice_date >= ${startDate}::timestamptz)
          AND (${endDate}::timestamptz IS NULL OR pi.invoice_date <= ${endDate}::timestamptz)
      `,
    ]);

    const byRate = salesByRateRows.map((r) => ({
      vatRatePercent: Number(r.vat_rate_percent),
      taxableSalesPaisa: Number(r.taxable_sales_paisa),
      outputVatPaisa: Number(r.output_vat_paisa),
    }));

    const grossTaxableSalesPaisa = byRate.reduce((s, r) => s + r.taxableSalesPaisa, 0);
    const grossOutputVatPaisa = byRate.reduce((s, r) => s + r.outputVatPaisa, 0);
    const returnedTaxablePaisa = Number(returnVatRows[0]?.returned_taxable_paisa ?? 0);
    const returnedVatPaisa = Number(returnVatRows[0]?.returned_vat_paisa ?? 0);
    const netOutputVatPaisa = grossOutputVatPaisa - returnedVatPaisa;
    const inputVatPaisa = Number(purchaseVatRows[0]?.input_vat_paisa ?? 0);

    return {
      period: {
        startDate: startDate ? startDate.toISOString() : null,
        endDate: endDate ? endDate.toISOString() : null,
        branchId,
      },
      grossTaxableSalesPaisa,
      grossOutputVatPaisa,
      returnedTaxablePaisa,
      returnedVatPaisa,
      netOutputVatPaisa,
      inputVatPaisa,
      netVatPayablePaisa: netOutputVatPaisa - inputVatPaisa,
      byRate,
    };
  }

  async getDuesAgingReport(tenantId: string) {
    return this.customersService.getShopAgingReport(tenantId, {});
  }

  async getSupplierPayablesReport(tenantId: string) {
    const suppliers = await this.prisma.supplier.findMany({
      where: { tenant_id: tenantId, is_active: true },
      orderBy: [{ current_balance_paisa: 'desc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        contact_person: true,
        phone: true,
        opening_balance_paisa: true,
        current_balance_paisa: true,
      },
    });

    let totalPayablePaisa = 0;
    let totalAdvancePaisa = 0;
    for (const s of suppliers) {
      const bal = Number(s.current_balance_paisa);
      if (bal > 0) totalPayablePaisa += bal;
      else if (bal < 0) totalAdvancePaisa += Math.abs(bal);
    }

    return {
      summary: {
        supplierCount: suppliers.length,
        suppliersWithPayableCount: suppliers.filter((s) => Number(s.current_balance_paisa) > 0)
          .length,
        totalPayablePaisa,
        totalAdvancePaisa,
      },
      items: suppliers.map((s) => ({
        supplierId: s.id,
        name: s.name,
        contactPerson: s.contact_person,
        phone: s.phone,
        openingBalancePaisa: Number(s.opening_balance_paisa),
        currentBalancePaisa: Number(s.current_balance_paisa),
      })),
    };
  }

  async getShiftReport(tenantId: string, user: AuthTokenPayload, query: ShiftReportQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const role = user.role as Role;
    const isOwnShiftOnly =
      !hasAnyPermission(role, [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL]) &&
      hasAnyPermission(role, [Permission.REPORTS_OWN_SHIFT]);

    const cashierId = isOwnShiftOnly ? user.sub : query.cashierId;

    const where = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(cashierId ? { cashier_id: cashierId } : {}),
      ...(query.startDate || query.endDate
        ? {
            opened_at: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const [total, shifts] = await Promise.all([
      this.prisma.shift.count({ where }),
      this.prisma.shift.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          cashier: { select: { id: true, name: true, email: true } },
          _count: { select: { sales: true } },
        },
        orderBy: { opened_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: shifts,
      meta: { total, page: query.page, limit: query.limit },
    };
  }

  // ================= PRIVATE AGGREGATION HELPERS =================

  private async getDailyTrendRows(
    tenantId: string,
    params: {
      branchId: string | null;
      cashierScopeId: string | null;
      startDate: Date | null;
      endDate: Date | null;
    },
  ) {
    const rows = await this.prisma.$queryRaw<
      Array<{
        day: string;
        sales_count: string;
        gross_sales_paisa: string;
        discount_paisa: string;
        vat_paisa: string;
        net_sales_paisa: string;
        paid_paisa: string;
        due_paisa: string;
      }>
    >`
      SELECT
        TO_CHAR(DATE_TRUNC('day', s.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
        COUNT(*)::bigint AS sales_count,
        COALESCE(SUM(s.subtotal_paisa), 0)::bigint AS gross_sales_paisa,
        COALESCE(SUM(s.discount_paisa), 0)::bigint AS discount_paisa,
        COALESCE(SUM(s.vat_paisa), 0)::bigint AS vat_paisa,
        COALESCE(SUM(s.total_paisa), 0)::bigint AS net_sales_paisa,
        COALESCE(SUM(s.paid_paisa), 0)::bigint AS paid_paisa,
        COALESCE(SUM(s.due_paisa), 0)::bigint AS due_paisa
      FROM sales s
      WHERE s.tenant_id = ${tenantId}::uuid
        AND s.status <> 'VOIDED'
        AND (${params.branchId}::uuid IS NULL OR s.branch_id = ${params.branchId}::uuid)
        AND (${params.cashierScopeId}::uuid IS NULL OR s.cashier_id = ${params.cashierScopeId}::uuid)
        AND (${params.startDate}::timestamptz IS NULL OR s.created_at >= ${params.startDate}::timestamptz)
        AND (${params.endDate}::timestamptz IS NULL OR s.created_at <= ${params.endDate}::timestamptz)
      GROUP BY day
      ORDER BY day ASC
    `;

    const cogsRows = await this.prisma.$queryRaw<
      Array<{
        day: string;
        cogs_paisa: string;
        net_excl_vat_paisa: string;
      }>
    >`
      SELECT
        TO_CHAR(DATE_TRUNC('day', s.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
        COALESCE(SUM(ROUND((si.quantity - si.returned_quantity) * si.unit_cost_paisa)), 0)::bigint AS cogs_paisa,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND((si.total_paisa - si.vat_paisa) * ((si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS net_excl_vat_paisa
      FROM sale_items si
      INNER JOIN sales s ON s.id = si.sale_id
      WHERE si.tenant_id = ${tenantId}::uuid
        AND s.tenant_id = ${tenantId}::uuid
        AND s.status <> 'VOIDED'
        AND (${params.branchId}::uuid IS NULL OR s.branch_id = ${params.branchId}::uuid)
        AND (${params.cashierScopeId}::uuid IS NULL OR s.cashier_id = ${params.cashierScopeId}::uuid)
        AND (${params.startDate}::timestamptz IS NULL OR s.created_at >= ${params.startDate}::timestamptz)
        AND (${params.endDate}::timestamptz IS NULL OR s.created_at <= ${params.endDate}::timestamptz)
      GROUP BY day
    `;

    const cogsMap = new Map(cogsRows.map((c) => [c.day, c]));

    return rows.map((r) => {
      const cogsEntry = cogsMap.get(r.day);
      const cogsPaisa = Number(cogsEntry?.cogs_paisa ?? 0);
      const netExclVatPaisa = Number(cogsEntry?.net_excl_vat_paisa ?? 0);
      return {
        date: r.day,
        salesCount: Number(r.sales_count),
        grossSalesPaisa: Number(r.gross_sales_paisa),
        discountPaisa: Number(r.discount_paisa),
        vatPaisa: Number(r.vat_paisa),
        netSalesPaisa: Number(r.net_sales_paisa),
        paidPaisa: Number(r.paid_paisa),
        duePaisa: Number(r.due_paisa),
        cogsPaisa,
        grossProfitPaisa: netExclVatPaisa - cogsPaisa,
      };
    });
  }

  private async getSalesByProductInternal(
    tenantId: string,
    query: {
      branchId?: string;
      categoryId?: string;
      startDate?: Date;
      endDate?: Date;
      sortBy?: 'revenue' | 'quantity' | 'profit';
      limit?: number;
      cashierScopeId?: string | null;
    },
  ) {
    const branchId = query.branchId ?? null;
    const categoryId = query.categoryId ?? null;
    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;
    const cashierScopeId = query.cashierScopeId ?? null;
    const limit = query.limit ?? 100;

    const rows = await this.prisma.$queryRaw<
      Array<{
        product_id: string;
        product_name: string;
        sku: string;
        category_name: string;
        quantity_sold: string;
        returned_quantity: string;
        net_quantity: string;
        gross_sales_paisa: string;
        discount_paisa: string;
        vat_paisa: string;
        net_revenue_paisa: string;
        cogs_paisa: string;
      }>
    >`
      SELECT
        p.id AS product_id,
        p.name AS product_name,
        p.sku,
        COALESCE(c.name, 'Uncategorized') AS category_name,
        COALESCE(SUM(si.quantity), 0)::float8 AS quantity_sold,
        COALESCE(SUM(si.returned_quantity), 0)::float8 AS returned_quantity,
        COALESCE(SUM(si.quantity - si.returned_quantity), 0)::float8 AS net_quantity,
        COALESCE(SUM(si.gross_paisa), 0)::bigint AS gross_sales_paisa,
        COALESCE(SUM(si.discount_paisa), 0)::bigint AS discount_paisa,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND(si.vat_paisa * ((si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS vat_paisa,
        COALESCE(SUM(
          CASE WHEN si.quantity > 0
            THEN ROUND((si.total_paisa - si.vat_paisa) * ((si.quantity - si.returned_quantity) / si.quantity))
            ELSE 0
          END
        ), 0)::bigint AS net_revenue_paisa,
        COALESCE(SUM(ROUND((si.quantity - si.returned_quantity) * si.unit_cost_paisa)), 0)::bigint AS cogs_paisa
      FROM sale_items si
      INNER JOIN sales s ON s.id = si.sale_id
      INNER JOIN products p ON p.id = si.product_id
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE si.tenant_id = ${tenantId}::uuid
        AND s.tenant_id = ${tenantId}::uuid
        AND s.status <> 'VOIDED'
        AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
        AND (${categoryId}::uuid IS NULL OR p.category_id = ${categoryId}::uuid)
        AND (${cashierScopeId}::uuid IS NULL OR s.cashier_id = ${cashierScopeId}::uuid)
        AND (${startDate}::timestamptz IS NULL OR s.created_at >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR s.created_at <= ${endDate}::timestamptz)
      GROUP BY p.id, p.name, p.sku, c.name
    `;

    const mapped = rows.map((r) => {
      const netRevenuePaisa = Number(r.net_revenue_paisa);
      const cogsPaisa = Number(r.cogs_paisa);
      const grossProfitPaisa = netRevenuePaisa - cogsPaisa;
      const marginPercent =
        netRevenuePaisa > 0 ? Math.round((grossProfitPaisa / netRevenuePaisa) * 10000) / 100 : 0;

      return {
        productId: r.product_id,
        productName: r.product_name,
        sku: r.sku,
        categoryName: r.category_name,
        quantitySold: Number(r.quantity_sold),
        returnedQuantity: Number(r.returned_quantity),
        netQuantity: Number(r.net_quantity),
        grossSalesPaisa: Number(r.gross_sales_paisa),
        discountPaisa: Number(r.discount_paisa),
        vatPaisa: Number(r.vat_paisa),
        netRevenuePaisa,
        cogsPaisa,
        grossProfitPaisa,
        marginPercent,
      };
    });

    const sortBy = query.sortBy ?? 'revenue';
    mapped.sort((a, b) => {
      if (sortBy === 'quantity') return b.netQuantity - a.netQuantity;
      if (sortBy === 'profit') return b.grossProfitPaisa - a.grossProfitPaisa;
      return b.netRevenuePaisa - a.netRevenuePaisa;
    });

    const items = mapped.slice(0, limit);

    return {
      items,
      summary: {
        totalProducts: mapped.length,
        netQuantity: mapped.reduce((s, i) => s + i.netQuantity, 0),
        netRevenuePaisa: mapped.reduce((s, i) => s + i.netRevenuePaisa, 0),
        cogsPaisa: mapped.reduce((s, i) => s + i.cogsPaisa, 0),
        grossProfitPaisa: mapped.reduce((s, i) => s + i.grossProfitPaisa, 0),
      },
    };
  }

  async getPromotionPerformance(tenantId: string, query: ReportDateRangeQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const branchId = query.branchId ?? null;
    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;

    const [promoRows, nonPromoBaseline] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          promotion_id: string;
          name: string;
          code: string | null;
          type: string;
          scope: string;
          is_active: boolean;
          redemptions_count: string;
          unique_customers_count: string;
          discount_given_paisa: string | null;
          promo_gross_sales_paisa: string | null;
          promo_net_sales_paisa: string | null;
        }>
      >`
        SELECT
          pr.id AS promotion_id,
          pr.name,
          pr.code,
          pr.type::text AS type,
          pr.scope::text AS scope,
          pr.is_active,
          COUNT(s.id)::bigint AS redemptions_count,
          COUNT(DISTINCT CASE WHEN s.id IS NOT NULL THEN r.customer_id END)::bigint AS unique_customers_count,
          COALESCE(SUM(CASE WHEN s.id IS NOT NULL THEN r.discount_paisa ELSE 0 END), 0)::bigint AS discount_given_paisa,
          COALESCE(SUM(s.subtotal_paisa), 0)::bigint AS promo_gross_sales_paisa,
          COALESCE(SUM(s.total_paisa), 0)::bigint AS promo_net_sales_paisa
        FROM promotions pr
        LEFT JOIN promotion_redemptions r
          ON r.promotion_id = pr.id
          AND r.tenant_id = ${tenantId}::uuid
          AND r.status = 'APPLIED'
        LEFT JOIN sales s
          ON s.id = r.sale_id
          AND s.tenant_id = ${tenantId}::uuid
          AND s.status <> 'VOIDED'
          AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
          AND (${startDate}::timestamptz IS NULL OR s.created_at >= ${startDate}::timestamptz)
          AND (${endDate}::timestamptz IS NULL OR s.created_at <= ${endDate}::timestamptz)
        WHERE pr.tenant_id = ${tenantId}::uuid
        GROUP BY pr.id, pr.name, pr.code, pr.type, pr.scope, pr.is_active, pr.priority, pr.created_at
        ORDER BY COALESCE(SUM(r.discount_paisa), 0) DESC, pr.priority ASC, pr.created_at DESC
      `,
      this.prisma.$queryRaw<
        Array<{
          non_promo_sales_count: string;
          non_promo_net_sales_paisa: string | null;
        }>
      >`
        SELECT
          COUNT(*)::bigint AS non_promo_sales_count,
          COALESCE(SUM(s.total_paisa), 0)::bigint AS non_promo_net_sales_paisa
        FROM sales s
        WHERE s.tenant_id = ${tenantId}::uuid
          AND s.status <> 'VOIDED'
          AND s.promo_discount_paisa = 0
          AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
          AND (${startDate}::timestamptz IS NULL OR s.created_at >= ${startDate}::timestamptz)
          AND (${endDate}::timestamptz IS NULL OR s.created_at <= ${endDate}::timestamptz)
      `,
    ]);

    const nonPromoSalesCount = Number(nonPromoBaseline[0]?.non_promo_sales_count ?? 0);
    const nonPromoNetSalesPaisa = Number(nonPromoBaseline[0]?.non_promo_net_sales_paisa ?? 0);
    const nonPromoAvgOrderValuePaisa =
      nonPromoSalesCount > 0 ? Math.round(nonPromoNetSalesPaisa / nonPromoSalesCount) : 0;

    // Only count redemptions where a matching non-voided sale exists in the filtered window
    // Note: LEFT JOIN with filter in ON clause keeps promotions with 0 matching sales,
    // so we must check s.id via COUNT(s.id) or filter in JS? Wait: in SQL above, r was joined without
    // filtering s! Let's fix that cleanly: COUNT(s.id) and SUM(CASE WHEN s.id IS NOT NULL ...)
    const items = promoRows.map((row) => {
      const redemptionsCount = Number(row.redemptions_count ?? 0);
      const discountGivenPaisa = Number(row.discount_given_paisa ?? 0);
      const promoGrossSalesPaisa = Number(row.promo_gross_sales_paisa ?? 0);
      const promoNetSalesPaisa = Number(row.promo_net_sales_paisa ?? 0);
      const avgOrderValuePaisa =
        redemptionsCount > 0 ? Math.round(promoNetSalesPaisa / redemptionsCount) : 0;
      const incrementalLiftPaisa =
        redemptionsCount > 0
          ? promoNetSalesPaisa - nonPromoAvgOrderValuePaisa * redemptionsCount
          : 0;
      const netSalesAfterDiscountCostPaisa = promoNetSalesPaisa - discountGivenPaisa;

      return {
        promotionId: row.promotion_id,
        name: row.name,
        code: row.code,
        type: row.type,
        scope: row.scope,
        isActive: row.is_active,
        redemptionsCount,
        uniqueCustomersCount: Number(row.unique_customers_count ?? 0),
        discountGivenPaisa,
        promoGrossSalesPaisa,
        promoNetSalesPaisa,
        avgOrderValuePaisa,
        incrementalLiftPaisa,
        netSalesAfterDiscountCostPaisa,
      };
    });

    return {
      items,
      summary: {
        totalPromotions: items.length,
        totalRedemptions: items.reduce((s, i) => s + i.redemptionsCount, 0),
        totalDiscountGivenPaisa: items.reduce((s, i) => s + i.discountGivenPaisa, 0),
        totalPromoGrossSalesPaisa: items.reduce((s, i) => s + i.promoGrossSalesPaisa, 0),
        totalPromoNetSalesPaisa: items.reduce((s, i) => s + i.promoNetSalesPaisa, 0),
        nonPromoSalesCount,
        nonPromoAvgOrderValuePaisa,
      },
    };
  }

  async getProductionYieldVariance(tenantId: string, query: ProductionYieldReportQueryInput) {
    return this.productionService.getYieldVarianceReport(tenantId, query);
  }

  async getPayrollSummary(tenantId: string, query: PayrollSummaryReportQueryInput) {
    return this.hrService.getPayrollSummaryReport(tenantId, query);
  }

  async getSatisfactionReport(tenantId: string, query: SatisfactionReportQueryInput) {
    return this.customersService.getSatisfactionReport(tenantId, query);
  }

  private async assertBranchBelongsToTenant(tenantId: string, branchId: string): Promise<void> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!branch) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Branch not found for this tenant',
      });
    }
  }
}
