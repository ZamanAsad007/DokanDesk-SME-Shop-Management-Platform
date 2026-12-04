import { describe, it, expect } from 'vitest';
import {
  buildCsvContent,
  escapeCsvCell,
  dashboardQuerySchema,
  createReportExportSchema,
  ReportType,
  ReportExportFormat,
} from './reports.js';

describe('Reports Shared Helpers & Schemas', () => {
  it('escapes CSV cells with commas, quotes, newlines, and formula prefixes', () => {
    expect(escapeCsvCell('Normal Text')).toBe('Normal Text');
    expect(escapeCsvCell('Rice, 5kg')).toBe('"Rice, 5kg"');
    expect(escapeCsvCell('Say "Hi"')).toBe('"Say ""Hi"""');
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+1234')).toBe("'+1234");
    expect(escapeCsvCell(null)).toBe('');
  });

  it('builds valid CRLF-separated CSV output', () => {
    const csv = buildCsvContent(
      ['Product', 'Qty', 'Total Paisa'],
      [
        ['Rice, Miniket', 2, 15000],
        ['Oil', 1, 18000],
      ],
    );
    expect(csv).toBe('Product,Qty,Total Paisa\r\n"Rice, Miniket",2,15000\r\nOil,1,18000');
  });

  it('validates dashboard trendDays to 7 or 30', () => {
    expect(dashboardQuerySchema.parse({}).trendDays).toBe(7);
    expect(dashboardQuerySchema.parse({ trendDays: '30' }).trendDays).toBe(30);
    expect(dashboardQuerySchema.safeParse({ trendDays: '14' }).success).toBe(false);
  });

  it('validates report export payload', () => {
    const res = createReportExportSchema.safeParse({
      reportType: ReportType.SALES_BY_DAY,
      format: ReportExportFormat.PDF,
      filters: { days: 30 },
    });
    expect(res.success).toBe(true);
  });
});
