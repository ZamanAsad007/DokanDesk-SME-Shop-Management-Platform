import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';

export const ReportType = {
  DASHBOARD_SUMMARY: 'DASHBOARD_SUMMARY',
  SALES_BY_DAY: 'SALES_BY_DAY',
  SALES_BY_PRODUCT: 'SALES_BY_PRODUCT',
  SALES_BY_CATEGORY: 'SALES_BY_CATEGORY',
  SALES_BY_CASHIER: 'SALES_BY_CASHIER',
  SALES_BY_BRANCH: 'SALES_BY_BRANCH',
  PROFIT_BY_PRODUCT: 'PROFIT_BY_PRODUCT',
  STOCK_VALUATION: 'STOCK_VALUATION',
  DEAD_STOCK: 'DEAD_STOCK',
  LOW_STOCK: 'LOW_STOCK',
  VAT_SUMMARY: 'VAT_SUMMARY',
  DUES_AGING: 'DUES_AGING',
  SUPPLIER_PAYABLES: 'SUPPLIER_PAYABLES',
  SHIFT_SUMMARY: 'SHIFT_SUMMARY',
  PROFIT_AND_LOSS: 'PROFIT_AND_LOSS',
  CASH_BOOK: 'CASH_BOOK',
  PROMOTION_PERFORMANCE: 'PROMOTION_PERFORMANCE',
  PRODUCTION_YIELD_VARIANCE: 'PRODUCTION_YIELD_VARIANCE',
  PAYROLL_SUMMARY: 'PAYROLL_SUMMARY',
  TRIAL_BALANCE: 'TRIAL_BALANCE',
  GENERAL_LEDGER: 'GENERAL_LEDGER',
  BALANCE_SHEET: 'BALANCE_SHEET',
  CASH_FLOW_SUMMARY: 'CASH_FLOW_SUMMARY',
} as const;
export type ReportType = (typeof ReportType)[keyof typeof ReportType];

export const ReportExportFormat = {
  CSV: 'CSV',
  PDF: 'PDF',
} as const;
export type ReportExportFormat = (typeof ReportExportFormat)[keyof typeof ReportExportFormat];

export const ReportExportStatus = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
} as const;
export type ReportExportStatus = (typeof ReportExportStatus)[keyof typeof ReportExportStatus];

export const dashboardQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  trendDays: z.coerce
    .number()
    .int()
    .refine((v) => v === 7 || v === 30, { message: 'trendDays must be 7 or 30' })
    .default(7),
});
export type DashboardQueryInput = z.infer<typeof dashboardQuerySchema>;

export const reportDateRangeQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type ReportDateRangeQueryInput = z.infer<typeof reportDateRangeQuerySchema>;

export const salesByProductQuerySchema = reportDateRangeQuerySchema.extend({
  categoryId: z.string().uuid().optional(),
  sortBy: z.enum(['revenue', 'quantity', 'profit']).default('revenue'),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export type SalesByProductQueryInput = z.infer<typeof salesByProductQuerySchema>;

export const salesByCashierQuerySchema = reportDateRangeQuerySchema.extend({
  cashierId: z.string().uuid().optional(),
});
export type SalesByCashierQueryInput = z.infer<typeof salesByCashierQuerySchema>;

export const stockValuationQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  includeZero: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .default('false'),
});
export type StockValuationQueryInput = z.infer<typeof stockValuationQuerySchema>;

export const deadStockQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  days: z.coerce.number().int().min(1).max(3650).default(30),
});
export type DeadStockQueryInput = z.infer<typeof deadStockQuerySchema>;

export const lowStockReportQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
});
export type LowStockReportQueryInput = z.infer<typeof lowStockReportQuerySchema>;

export const shiftReportQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  cashierId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type ShiftReportQueryInput = z.infer<typeof shiftReportQuerySchema>;

export const reportExportFiltersSchema = z
  .object({
    branchId: z.string().uuid().optional(),
    categoryId: z.string().uuid().optional(),
    cashierId: z.string().uuid().optional(),
    accountId: z.string().uuid().optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
    days: z.coerce.number().int().min(1).max(3650).optional(),
    includeZero: z.boolean().optional(),
    sortBy: z.enum(['revenue', 'quantity', 'profit']).optional(),
    limit: z.coerce.number().int().min(1).max(500).optional(),
  })
  .default({});
export type ReportExportFiltersInput = z.infer<typeof reportExportFiltersSchema>;

export const createReportExportSchema = z.object({
  reportType: z.nativeEnum(ReportType),
  format: z.nativeEnum(ReportExportFormat),
  filters: reportExportFiltersSchema.optional().default({}),
});
export type CreateReportExportInput = z.infer<typeof createReportExportSchema>;

export const reportExportQuerySchema = offsetPaginationSchema.extend({
  reportType: z.nativeEnum(ReportType).optional(),
  status: z.nativeEnum(ReportExportStatus).optional(),
  format: z.nativeEnum(ReportExportFormat).optional(),
});
export type ReportExportQueryInput = z.infer<typeof reportExportQuerySchema>;

/**
 * Escapes a single CSV cell per RFC 4180 and neutralizes CSV formula injection.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Converts headers + rows into a UTF-8 CSV string.
 */
export function buildCsvContent(headers: string[], rows: Array<Array<unknown>>): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}
