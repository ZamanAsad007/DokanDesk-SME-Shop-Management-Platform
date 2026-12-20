import { describe, it, expect } from 'vitest';
import { ReportExportRendererService } from './report-export-renderer.service.js';
import { ReportExportFormat, ReportType } from '@dokandesk/shared';

describe('ReportExportRendererService', () => {
  const renderer = new ReportExportRendererService();

  it('renders valid CSV output for SALES_BY_PRODUCT', async () => {
    const res = await renderer.render({
      tenantName: 'Dhaka General Store',
      currency: 'BDT',
      reportType: ReportType.SALES_BY_PRODUCT,
      format: ReportExportFormat.CSV,
      data: {
        items: [
          {
            sku: 'SKU-1',
            productName: 'Rice, 5kg',
            categoryName: 'Grains',
            netQuantity: 3,
            netRevenuePaisa: 120000,
            cogsPaisa: 90000,
            grossProfitPaisa: 30000,
            marginPercent: 25,
          },
        ],
        summary: { totalProducts: 1, netQuantity: 3, netRevenuePaisa: 120000, grossProfitPaisa: 30000 },
      },
    });

    expect(res.extension).toBe('csv');
    expect(res.mimeType).toContain('text/csv');
    expect(res.rowCount).toBe(1);
    const text = res.buffer.toString('utf-8');
    expect(text).toContain('"Rice, 5kg"');
    expect(text).toContain('120000');
  });

  it('renders valid PDF binary output for PROFIT_AND_LOSS', async () => {
    const res = await renderer.render({
      tenantName: 'Dhaka General Store',
      currency: 'BDT',
      reportType: ReportType.PROFIT_AND_LOSS,
      format: ReportExportFormat.PDF,
      data: {
        grossSalesPaisa: 150000,
        saleReturnsPaisa: 0,
        netRevenuePaisa: 150000,
        cogsPaisa: 100000,
        grossProfitPaisa: 50000,
        expensesPaisa: 20000,
        netProfitPaisa: 30000,
        expensesByCategory: [{ categoryName: 'Rent', totalPaisa: 20000 }],
      },
    });

    expect(res.extension).toBe('pdf');
    expect(res.mimeType).toBe('application/pdf');
    expect(res.buffer.subarray(0, 5).toString('utf-8')).toBe('%PDF-');
    expect(res.buffer.length).toBeGreaterThan(500);
  });

  it('renders DUES_AGING CSV using customer aging report fields', async () => {
    const res = await renderer.render({
      tenantName: 'Dhaka General Store',
      currency: 'BDT',
      reportType: ReportType.DUES_AGING,
      format: ReportExportFormat.CSV,
      data: {
        totalDuePaisa: 150000,
        totalDays0To30Paisa: 50000,
        totalDays31To60Paisa: 60000,
        totalDays61PlusPaisa: 40000,
        customers: [
          {
            name: 'Rahim Traders',
            phone: '+8801700000000',
            currentDuePaisa: 150000,
            aging: {
              days0To30Paisa: 50000,
              days31To60Paisa: 60000,
              days61PlusPaisa: 40000,
            },
          },
        ],
      },
    });

    const text = res.buffer.toString('utf-8');
    expect(text).toContain('Rahim Traders');
    expect(text).toContain('50000');
    expect(text).toContain('60000');
    expect(text).toContain('40000');
  });
});
