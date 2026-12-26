import { Permission, ReportType } from '@dokandesk/shared';

export interface ReportDefinition {
  type: ReportType;
  name: string;
  category: 'Sales' | 'Financial' | 'Tax' | 'Inventory' | 'Customers' | 'Purchasing' | 'Operations';
  description: string;
  filters: Array<'branchId' | 'categoryId' | 'startDate' | 'endDate' | 'sortBy' | 'days' | 'includeZero'>;
  anyPermission: readonly Permission[];
}

export const REPORT_DEFINITIONS: ReportDefinition[] = [
  {
    type: ReportType.SALES_BY_DAY,
    name: 'Sales by Day',
    category: 'Sales',
    description: 'Daily sales volume, discounts, VAT, net sales, and gross profit.',
    filters: ['branchId', 'startDate', 'endDate'],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
  },
  {
    type: ReportType.SALES_BY_PRODUCT,
    name: 'Sales by Product',
    category: 'Sales',
    description: 'Top-performing products by net revenue, quantity, or profit.',
    filters: ['branchId', 'categoryId', 'startDate', 'endDate', 'sortBy'],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL, Permission.REPORTS_STOCK],
  },
  {
    type: ReportType.SALES_BY_CATEGORY,
    name: 'Sales by Category',
    category: 'Sales',
    description: 'Revenue and gross profit grouped by product category.',
    filters: ['branchId', 'startDate', 'endDate'],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
  },
  {
    type: ReportType.SALES_BY_CASHIER,
    name: 'Sales by Cashier',
    category: 'Sales',
    description: 'Cashier sales volume, voided bills, collections, and dues.',
    filters: ['branchId', 'startDate', 'endDate'],
    anyPermission: [
      Permission.REPORTS_ALL,
      Permission.REPORTS_FINANCIAL,
      Permission.REPORTS_OWN_SHIFT,
    ],
  },
  {
    type: ReportType.SALES_BY_BRANCH,
    name: 'Sales by Branch',
    category: 'Sales',
    description: 'Cross-branch revenue, VAT, COGS, and gross profit comparison.',
    filters: ['startDate', 'endDate'],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
  },
  {
    type: ReportType.PROFIT_BY_PRODUCT,
    name: 'Profit by Product',
    category: 'Financial',
    description: 'Product-level COGS, gross profit, and margin percentage.',
    filters: ['branchId', 'categoryId', 'startDate', 'endDate'],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
  },
  {
    type: ReportType.PROFIT_AND_LOSS,
    name: 'Simple Profit & Loss',
    category: 'Financial',
    description: 'Net revenue minus COGS and operating expenses by category.',
    filters: ['branchId', 'startDate', 'endDate'],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL, Permission.ACCOUNTS_VIEW],
  },
  {
    type: ReportType.VAT_SUMMARY,
    name: 'VAT Summary',
    category: 'Tax',
    description: 'Output VAT collected on sales vs Input VAT paid on purchases.',
    filters: ['branchId', 'startDate', 'endDate'],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
  },
  {
    type: ReportType.STOCK_VALUATION,
    name: 'Stock Valuation',
    category: 'Inventory',
    description: 'Current on-hand stock valued at cost and retail selling price.',
    filters: ['branchId', 'categoryId', 'includeZero'],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_STOCK, Permission.REPORTS_FINANCIAL],
  },
  {
    type: ReportType.DEAD_STOCK,
    name: 'Dead Stock',
    category: 'Inventory',
    description: 'In-stock products with zero sales over the selected threshold days.',
    filters: ['branchId', 'days'],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_STOCK],
  },
  {
    type: ReportType.LOW_STOCK,
    name: 'Low Stock Alert',
    category: 'Inventory',
    description: 'Products at or below their branch reorder point.',
    filters: ['branchId'],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_STOCK],
  },
  {
    type: ReportType.DUES_AGING,
    name: 'Customer Dues Aging',
    category: 'Customers',
    description: 'FIFO customer receivables aging across 0–30, 31–60, and 60+ days.',
    filters: [],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
  },
  {
    type: ReportType.SUPPLIER_PAYABLES,
    name: 'Supplier Payables',
    category: 'Purchasing',
    description: 'Outstanding balances owed to active suppliers.',
    filters: [],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
  },
  {
    type: ReportType.SHIFT_SUMMARY,
    name: 'Cashier Shift Report',
    category: 'Operations',
    description: 'Register opening floats, expected cash, counted cash, and variance.',
    filters: ['branchId', 'startDate', 'endDate'],
    anyPermission: [
      Permission.REPORTS_ALL,
      Permission.REPORTS_FINANCIAL,
      Permission.REPORTS_OWN_SHIFT,
    ],
  },
  {
    type: ReportType.PROMOTION_PERFORMANCE,
    name: 'Promotion Performance',
    category: 'Sales',
    description: 'Discount given vs gross/net sales and incremental lift per promotion.',
    filters: ['branchId', 'startDate', 'endDate'],
    anyPermission: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
  },
  {
    type: ReportType.PRODUCTION_YIELD_VARIANCE,
    name: 'Production Yield Variance',
    category: 'Operations',
    description: 'Planned vs actual production output, wastage, and rolled-up unit cost.',
    filters: ['branchId', 'startDate', 'endDate'],
    anyPermission: [
      Permission.REPORTS_ALL,
      Permission.REPORTS_STOCK,
      Permission.PRODUCTION_VIEW,
      Permission.PRODUCTION_MANAGE,
    ],
  },
  {
    type: ReportType.PAYROLL_SUMMARY,
    name: 'Payroll Summary',
    category: 'Financial',
    description: 'Monthly payroll runs, commissions, advance recoveries, and net salaries paid.',
    filters: ['branchId'],
    anyPermission: [
      Permission.REPORTS_ALL,
      Permission.REPORTS_FINANCIAL,
      Permission.HR_VIEW,
      Permission.HR_PAYROLL,
    ],
  },
];

export function filterVisibleReports(
  hasAnyPermission: (perms: readonly Permission[]) => boolean,
): ReportDefinition[] {
  return REPORT_DEFINITIONS.filter((r) => hasAnyPermission(r.anyPermission));
}
