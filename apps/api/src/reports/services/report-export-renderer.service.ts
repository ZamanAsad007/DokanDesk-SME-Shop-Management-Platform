import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import {
  buildCsvContent,
  formatPaisa,
  ReportExportFormat,
  ReportType,
} from '@dokandesk/shared';

export interface TabularReportModel {
  title: string;
  subtitle: string;
  summaryPairs: Array<[string, string]>;
  headers: string[];
  rows: Array<Array<string | number>>;
}

@Injectable()
export class ReportExportRendererService {
  async render(params: {
    tenantName: string;
    currency: string;
    reportType: ReportType;
    format: ReportExportFormat;
    data: any;
  }): Promise<{
    buffer: Buffer;
    mimeType: string;
    extension: 'csv' | 'pdf';
    rowCount: number;
  }> {
    const model = this.toTabularModel(params.reportType, params.data, params.currency);

    if (params.format === ReportExportFormat.CSV) {
      const csv = buildCsvContent(model.headers, model.rows);
      return {
        buffer: Buffer.from(csv, 'utf-8'),
        mimeType: 'text/csv; charset=utf-8',
        extension: 'csv',
        rowCount: model.rows.length,
      };
    }

    const pdfBuffer = await this.renderPdf(params.tenantName, model);
    return {
      buffer: pdfBuffer,
      mimeType: 'application/pdf',
      extension: 'pdf',
      rowCount: model.rows.length,
    };
  }

  private fmtMoney(paisa: number, currency: string): string {
    return formatPaisa(paisa, { currencySymbol: `${currency} `, showCurrency: true });
  }

  private toTabularModel(
    reportType: ReportType,
    data: any,
    currency: string,
  ): TabularReportModel {
    const money = (p: number) => this.fmtMoney(p ?? 0, currency);
    const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');

    switch (reportType) {
      case ReportType.SALES_BY_DAY: {
        const items: any[] = data.items ?? [];
        const s = data.summary ?? {};
        return {
          title: 'Sales by Day Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Sales Count', String(s.salesCount ?? 0)],
            ['Net Sales', money(s.netSalesPaisa ?? 0)],
            ['VAT', money(s.vatPaisa ?? 0)],
            ['Gross Profit', money(s.grossProfitPaisa ?? 0)],
          ],
          headers: [
            'Date',
            'Sales Count',
            'Gross Sales (Paisa)',
            'Discount (Paisa)',
            'VAT (Paisa)',
            'Net Sales (Paisa)',
            'Paid (Paisa)',
            'Due (Paisa)',
            'COGS (Paisa)',
            'Gross Profit (Paisa)',
          ],
          rows: items.map((r) => [
            r.date,
            r.salesCount,
            r.grossSalesPaisa,
            r.discountPaisa,
            r.vatPaisa,
            r.netSalesPaisa,
            r.paidPaisa,
            r.duePaisa,
            r.cogsPaisa,
            r.grossProfitPaisa,
          ]),
        };
      }

      case ReportType.SALES_BY_PRODUCT:
      case ReportType.PROFIT_BY_PRODUCT: {
        const items: any[] = data.items ?? [];
        const s = data.summary ?? {};
        return {
          title:
            reportType === ReportType.PROFIT_BY_PRODUCT
              ? 'Profit by Product Report'
              : 'Sales by Product Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Products', String(s.totalProducts ?? items.length)],
            ['Net Qty', String(s.netQuantity ?? 0)],
            ['Net Revenue', money(s.netRevenuePaisa ?? 0)],
            ['Gross Profit', money(s.grossProfitPaisa ?? 0)],
          ],
          headers: [
            'SKU',
            'Product',
            'Category',
            'Net Qty',
            'Net Revenue (Paisa)',
            'COGS (Paisa)',
            'Gross Profit (Paisa)',
            'Margin %',
          ],
          rows: items.map((r) => [
            r.sku,
            r.productName,
            r.categoryName,
            r.netQuantity,
            r.netRevenuePaisa,
            r.cogsPaisa,
            r.grossProfitPaisa,
            r.marginPercent,
          ]),
        };
      }

      case ReportType.SALES_BY_CATEGORY: {
        const items: any[] = data.items ?? [];
        const s = data.summary ?? {};
        return {
          title: 'Sales by Category Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Net Revenue', money(s.netRevenuePaisa ?? 0)],
            ['COGS', money(s.cogsPaisa ?? 0)],
            ['Gross Profit', money(s.grossProfitPaisa ?? 0)],
          ],
          headers: [
            'Category',
            'Products',
            'Qty Sold',
            'Net Revenue (Paisa)',
            'VAT (Paisa)',
            'COGS (Paisa)',
            'Gross Profit (Paisa)',
          ],
          rows: items.map((r) => [
            r.categoryName,
            r.productCount,
            r.quantitySold,
            r.netRevenuePaisa,
            r.vatPaisa,
            r.cogsPaisa,
            r.grossProfitPaisa,
          ]),
        };
      }

      case ReportType.SALES_BY_CASHIER: {
        const items: any[] = data.items ?? [];
        return {
          title: 'Sales by Cashier Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [['Cashiers', String(items.length)]],
          headers: [
            'Cashier',
            'Email',
            'Sales Count',
            'Voided',
            'Total Sales (Paisa)',
            'Paid (Paisa)',
            'Due (Paisa)',
          ],
          rows: items.map((r) => [
            r.cashierName,
            r.cashierEmail,
            r.salesCount,
            r.voidedCount,
            r.totalSalesPaisa,
            r.paidPaisa,
            r.duePaisa,
          ]),
        };
      }

      case ReportType.SALES_BY_BRANCH: {
        const items: any[] = data.items ?? [];
        return {
          title: 'Sales by Branch Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [['Branches', String(items.length)]],
          headers: [
            'Branch Code',
            'Branch Name',
            'Sales Count',
            'Net Revenue (Paisa)',
            'VAT (Paisa)',
            'Total Sales (Paisa)',
            'Gross Profit (Paisa)',
          ],
          rows: items.map((r) => [
            r.branchCode,
            r.branchName,
            r.salesCount,
            r.netRevenuePaisa,
            r.vatPaisa,
            r.totalSalesPaisa,
            r.grossProfitPaisa,
          ]),
        };
      }

      case ReportType.STOCK_VALUATION: {
        const items: any[] = data.items ?? [];
        const s = data.summary ?? {};
        return {
          title: 'Stock Valuation Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['SKUs', String(s.skuCount ?? 0)],
            ['Total Units', String(s.totalUnits ?? 0)],
            ['Cost Valuation', money(s.totalCostValuationPaisa ?? 0)],
            ['Retail Valuation', money(s.totalRetailValuationPaisa ?? 0)],
          ],
          headers: [
            'Branch',
            'SKU',
            'Product',
            'Qty',
            'Unit Cost (Paisa)',
            'Selling Price (Paisa)',
            'Cost Value (Paisa)',
            'Retail Value (Paisa)',
          ],
          rows: items.map((r) => [
            r.branchName,
            r.sku,
            r.productName,
            r.currentQuantity,
            r.unitCostPaisa,
            r.sellingPricePaisa,
            r.costValuationPaisa,
            r.retailValuationPaisa,
          ]),
        };
      }

      case ReportType.DEAD_STOCK: {
        const items: any[] = data.items ?? [];
        return {
          title: `Dead Stock Report (${data.thresholdDays ?? 30}+ Days)`,
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Items', String(data.totalCount ?? items.length)],
            ['Dead Stock Value', money(data.totalDeadStockValuePaisa ?? 0)],
          ],
          headers: [
            'Branch',
            'SKU',
            'Product',
            'Qty on Hand',
            'Cost Value (Paisa)',
            'Last Sold At',
            'Days Idle',
          ],
          rows: items.map((r) => [
            r.branchName,
            r.sku,
            r.productName,
            r.currentQuantity,
            r.costValuationPaisa,
            r.lastSoldAt ?? 'Never',
            r.daysSinceLastSale ?? 'Never',
          ]),
        };
      }

      case ReportType.LOW_STOCK: {
        const items: any[] = data.items ?? [];
        return {
          title: 'Low Stock Alert Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [['Low Stock Items', String(data.totalCount ?? items.length)]],
          headers: ['Branch', 'SKU', 'Product', 'Current Qty', 'Reorder Level', 'Shortfall'],
          rows: items.map((r) => [
            r.branchName,
            r.sku,
            r.productName,
            r.currentQuantity,
            r.reorderLevel,
            r.shortfall,
          ]),
        };
      }

      case ReportType.VAT_SUMMARY: {
        const byRate: any[] = data.byRate ?? [];
        return {
          title: 'VAT Summary Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Net Output VAT', money(data.netOutputVatPaisa ?? 0)],
            ['Input VAT', money(data.inputVatPaisa ?? 0)],
            ['Net VAT Payable', money(data.netVatPayablePaisa ?? 0)],
          ],
          headers: ['VAT Rate %', 'Taxable Sales (Paisa)', 'Output VAT (Paisa)'],
          rows: byRate.map((r) => [r.vatRatePercent, r.taxableSalesPaisa, r.outputVatPaisa]),
        };
      }

      case ReportType.DUES_AGING: {
        const items: any[] = data.customers ?? [];
        return {
          title: 'Customer Dues Aging Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Total Due', money(data.totalDuePaisa ?? 0)],
            ['0-30 Days', money(data.totalDays0To30Paisa ?? 0)],
            ['31-60 Days', money(data.totalDays31To60Paisa ?? 0)],
            ['60+ Days', money(data.totalDays61PlusPaisa ?? 0)],
          ],
          headers: [
            'Customer',
            'Phone',
            'Current Due (Paisa)',
            '0-30 Days',
            '31-60 Days',
            '60+ Days',
          ],
          rows: items.map((r) => [
            r.name ?? '',
            r.phone ?? '',
            r.currentDuePaisa ?? 0,
            r.aging?.days0To30Paisa ?? 0,
            r.aging?.days31To60Paisa ?? 0,
            r.aging?.days61PlusPaisa ?? 0,
          ]),
        };
      }

      case ReportType.SUPPLIER_PAYABLES: {
        const items: any[] = data.items ?? [];
        const s = data.summary ?? {};
        return {
          title: 'Supplier Payables Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Suppliers', String(s.supplierCount ?? items.length)],
            ['Total Payable', money(s.totalPayablePaisa ?? 0)],
            ['Total Advance', money(s.totalAdvancePaisa ?? 0)],
          ],
          headers: [
            'Supplier',
            'Contact Person',
            'Phone',
            'Opening Balance (Paisa)',
            'Current Balance (Paisa)',
          ],
          rows: items.map((r) => [
            r.name,
            r.contactPerson ?? '',
            r.phone ?? '',
            r.openingBalancePaisa,
            r.currentBalancePaisa,
          ]),
        };
      }

      case ReportType.SHIFT_SUMMARY: {
        const items: any[] = data.data ?? [];
        return {
          title: 'Cashier Shift Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [['Shifts', String(items.length)]],
          headers: [
            'Branch',
            'Cashier',
            'Status',
            'Opened At',
            'Opening Float (Paisa)',
            'Expected Cash (Paisa)',
            'Counted Cash (Paisa)',
            'Variance (Paisa)',
          ],
          rows: items.map((r) => [
            r.branch?.name ?? '',
            r.cashier?.name ?? '',
            r.status,
            r.opened_at instanceof Date ? r.opened_at.toISOString() : String(r.opened_at),
            Number(r.opening_float_paisa ?? 0),
            Number(r.expected_cash_paisa ?? 0),
            Number(r.counted_cash_paisa ?? 0),
            Number(r.variance_paisa ?? 0),
          ]),
        };
      }

      case ReportType.PROFIT_AND_LOSS: {
        const categories: any[] = data.expensesByCategory ?? [];
        return {
          title: 'Simple Profit & Loss Statement',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Net Revenue', money(data.netRevenuePaisa ?? 0)],
            ['COGS', money(data.cogsPaisa ?? 0)],
            ['Gross Profit', money(data.grossProfitPaisa ?? 0)],
            ['Expenses', money(data.expensesPaisa ?? 0)],
            ['Net Profit', money(data.netProfitPaisa ?? 0)],
          ],
          headers: ['Line Item', 'Amount (Paisa)', 'Formatted'],
          rows: [
            ['Gross Sales (Excl. VAT)', data.grossSalesPaisa ?? 0, money(data.grossSalesPaisa ?? 0)],
            ['Less: Sale Returns', data.saleReturnsPaisa ?? 0, money(data.saleReturnsPaisa ?? 0)],
            ['Net Revenue', data.netRevenuePaisa ?? 0, money(data.netRevenuePaisa ?? 0)],
            ['Less: COGS', data.cogsPaisa ?? 0, money(data.cogsPaisa ?? 0)],
            ['Gross Profit', data.grossProfitPaisa ?? 0, money(data.grossProfitPaisa ?? 0)],
            ...categories.map((c) => [
              `Expense - ${c.categoryName}`,
              c.totalPaisa,
              money(c.totalPaisa),
            ]),
            ['Total Expenses', data.expensesPaisa ?? 0, money(data.expensesPaisa ?? 0)],
            ['Net Profit', data.netProfitPaisa ?? 0, money(data.netProfitPaisa ?? 0)],
          ],
        };
      }

      case ReportType.PROMOTION_PERFORMANCE: {
        const items: any[] = data.items ?? [];
        const s = data.summary ?? {};
        return {
          title: 'Promotion Performance Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Promotions', String(s.totalPromotions ?? items.length)],
            ['Redemptions', String(s.totalRedemptions ?? 0)],
            ['Discount Given', money(s.totalDiscountGivenPaisa ?? 0)],
            ['Promo Net Sales', money(s.totalPromoNetSalesPaisa ?? 0)],
          ],
          headers: [
            'Promotion',
            'Code',
            'Type',
            'Scope',
            'Redemptions',
            'Discount Given (Paisa)',
            'Promo Gross Sales (Paisa)',
            'Promo Net Sales (Paisa)',
            'Incremental Lift (Paisa)',
          ],
          rows: items.map((r) => [
            r.name,
            r.code ?? '',
            r.type,
            r.scope,
            r.redemptionsCount,
            r.discountGivenPaisa,
            r.promoGrossSalesPaisa,
            r.promoNetSalesPaisa,
            r.incrementalLiftPaisa,
          ]),
        };
      }

      case ReportType.PRODUCTION_YIELD_VARIANCE: {
        const items: any[] = data.items ?? [];
        const s = data.summary ?? {};
        return {
          title: 'Production Yield Variance Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Completed Batches', String(s.totalOrders ?? items.length)],
            ['Planned Output', String(s.totalPlannedOutputQty ?? 0)],
            ['Actual Output', String(s.totalActualOutputQty ?? 0)],
            ['Yield Rate', `${s.averageYieldRatePercent ?? 0}%`],
            ['Total Cost', money(s.totalProductionCostPaisa ?? 0)],
          ],
          headers: [
            'Order #',
            'Recipe',
            'Product',
            'Branch',
            'Planned Qty',
            'Actual Qty',
            'Wastage Qty',
            'Variance Qty',
            'Yield %',
            'Total Cost (Paisa)',
            'Unit Cost (Paisa)',
          ],
          rows: items.map((r) => [
            r.orderNumber,
            r.recipeName,
            r.finishedProductName,
            r.branchName,
            r.plannedOutputQty,
            r.actualOutputQty,
            r.wastageOutputQty,
            r.yieldVarianceQty,
            r.yieldRatePercent,
            r.totalCostPaisa,
            r.unitCostPaisa,
          ]),
        };
      }

      case ReportType.PAYROLL_SUMMARY: {
        const items: any[] = data.items ?? [];
        const s = data.summary ?? {};
        return {
          title: 'Payroll Summary Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Payroll Runs', String(s.totalRuns ?? items.length)],
            ['Total Gross', money(s.totalGrossPaisa ?? 0)],
            ['Total Commissions', money(s.totalCommissionPaisa ?? 0)],
            ['Total Advance Recovery', money(s.totalAdvanceRecoveryPaisa ?? 0)],
            ['Paid Net Total', money(s.paidNetPaisa ?? 0)],
          ],
          headers: [
            'Run #',
            'Period',
            'Branch',
            'Status',
            'Employees',
            'Gross (Paisa)',
            'Commissions (Paisa)',
            'Advance Recovery (Paisa)',
            'Net Pay (Paisa)',
          ],
          rows: items.map((r) => [
            r.runNumber,
            `${r.year}-${String(r.month).padStart(2, '0')}`,
            r.branchName,
            r.status,
            r.totalEmployees,
            r.totalGrossPaisa,
            r.totalCommissionPaisa,
            r.totalAdvanceRecoveryPaisa,
            r.totalNetPaisa,
          ]),
        };
      }

      case ReportType.CASH_BOOK:
      default: {
        const entries: any[] = data.entries ?? [];
        const s = data.summary ?? {};
        return {
          title: 'Cash Book Report',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Opening', money(s.openingBalancePaisa ?? 0)],
            ['Inflows', money(s.totalInflowPaisa ?? 0)],
            ['Outflows', money(s.totalOutflowPaisa ?? 0)],
            ['Closing', money(s.closingBalancePaisa ?? 0)],
          ],
          headers: [
            'Date',
            'Account',
            'Type',
            'Direction',
            'Amount (Paisa)',
            'Balance After (Paisa)',
            'Notes',
          ],
          rows: entries.map((e) => [
            e.occurred_at instanceof Date ? e.occurred_at.toISOString() : String(e.occurred_at),
            e.account?.name ?? '',
            e.type,
            e.direction,
            Number(e.amount_paisa ?? 0),
            Number(e.balance_after_paisa ?? 0),
            e.notes ?? '',
          ]),
        };
      }

      case ReportType.TRIAL_BALANCE: {
        const rows: any[] = data.rows ?? [];
        return {
          title: 'Trial Balance',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Total Debits', money(data.totalDebitsPaisa ?? 0)],
            ['Total Credits', money(data.totalCreditsPaisa ?? 0)],
            ['Balanced', data.isBalanced ? 'YES' : 'NO'],
          ],
          headers: [
            'Code',
            'Account',
            'Type',
            'Debits (Paisa)',
            'Credits (Paisa)',
            'Closing Debit (Paisa)',
            'Closing Credit (Paisa)',
          ],
          rows: rows.map((r) => [
            r.code,
            r.name,
            r.type,
            r.debitPaisa ?? 0,
            r.creditPaisa ?? 0,
            r.closingDebitPaisa ?? 0,
            r.closingCreditPaisa ?? 0,
          ]),
        };
      }

      case ReportType.GENERAL_LEDGER: {
        const entries: any[] = data.entries ?? [];
        return {
          title: data.account
            ? `General Ledger — ${data.account.code} ${data.account.name}`
            : 'General Ledger',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: data.account
            ? [
                ['Opening Balance', money(data.openingBalancePaisa ?? 0)],
                ['Closing Balance', money(data.closingBalancePaisa ?? 0)],
              ]
            : [['Entries', String(entries.length)]],
          headers: ['Date', 'Entry #', 'Source', 'Description', 'Debit (Paisa)', 'Credit (Paisa)'],
          rows: entries.map((e) => [
            e.entryDate instanceof Date ? e.entryDate.toISOString() : String(e.entryDate),
            e.entryNumber,
            e.source,
            e.description,
            e.debitPaisa ?? 0,
            e.creditPaisa ?? 0,
          ]),
        };
      }

      case ReportType.BALANCE_SHEET: {
        const rows = [
          ...(data.assets ?? []).map((a: any) => ['ASSET', a.code, a.name, a.balancePaisa]),
          ...(data.liabilities ?? []).map((l: any) => ['LIABILITY', l.code, l.name, l.balancePaisa]),
          ...(data.equity ?? []).map((e: any) => ['EQUITY', e.code, e.name, e.balancePaisa]),
          ['EQUITY', 'NET-INC', 'Current Net Income', data.currentNetIncomePaisa ?? 0],
        ];
        return {
          title: 'Balance Sheet',
          subtitle: `As of ${data.asOfDate ?? nowStr}`,
          summaryPairs: [
            ['Total Assets', money(data.totalAssetsPaisa ?? 0)],
            ['Total Liabilities', money(data.totalLiabilitiesPaisa ?? 0)],
            ['Total Equity', money(data.totalEquityPaisa ?? 0)],
            ['Balanced', data.isBalanced ? 'YES' : 'NO'],
          ],
          headers: ['Section', 'Code', 'Account', 'Balance (Paisa)'],
          rows,
        };
      }

      case ReportType.CASH_FLOW_SUMMARY: {
        const items: any[] = data.breakdownBySource ?? [];
        return {
          title: 'Cash Flow Summary',
          subtitle: `Generated: ${nowStr} UTC`,
          summaryPairs: [
            ['Opening Cash', money(data.openingCashPaisa ?? 0)],
            ['Inflows', money(data.totalInflowsPaisa ?? 0)],
            ['Outflows', money(data.totalOutflowsPaisa ?? 0)],
            ['Closing Cash', money(data.closingCashPaisa ?? 0)],
          ],
          headers: ['Source', 'Inflows (Paisa)', 'Outflows (Paisa)', 'Net Cash Flow (Paisa)'],
          rows: items.map((i) => [i.source, i.inflowPaisa, i.outflowPaisa, i.netPaisa]),
        };
      }
    }
  }

  private async renderPdf(tenantName: string, model: TabularReportModel): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'landscape',
        margin: 36,
        info: {
          Title: model.title,
          Author: tenantName,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err: Error) => reject(err));

      const pageWidth = doc.page.width - 72; // 841.89 - 72 = 769.89

      doc.fontSize(16).font('Helvetica-Bold').text(tenantName);
      doc.fontSize(12).font('Helvetica-Bold').text(model.title);
      doc.fontSize(8.5).font('Helvetica').fillColor('#555555').text(model.subtitle);
      doc.fillColor('#000000').moveDown(0.5);

      if (model.summaryPairs.length > 0) {
        const summaryLine = model.summaryPairs.map(([k, v]) => `${k}: ${v}`).join('   |   ');
        doc.fontSize(9).font('Helvetica-Bold').text(summaryLine);
        doc.moveDown(0.6);
      }

      const colCount = Math.max(1, model.headers.length);
      const colWidth = pageWidth / colCount;

      const drawHeader = (y: number): number => {
        doc.font('Helvetica-Bold').fontSize(8);
        model.headers.forEach((h, idx) => {
          doc.text(h, 36 + idx * colWidth, y, {
            width: colWidth - 4,
            ellipsis: true,
          });
        });
        doc
          .moveTo(36, y + 14)
          .lineTo(36 + pageWidth, y + 14)
          .stroke('#888888');
        return y + 19;
      };

      let rowY = drawHeader(doc.y);
      doc.font('Helvetica').fontSize(7.8);

      for (const row of model.rows) {
        if (rowY > doc.page.height - 55) {
          doc.addPage({ size: 'A4', layout: 'landscape', margin: 36 });
          rowY = drawHeader(36);
          doc.font('Helvetica').fontSize(7.8);
        }

        row.forEach((cell, idx) => {
          doc.text(String(cell ?? ''), 36 + idx * colWidth, rowY, {
            width: colWidth - 4,
            ellipsis: true,
          });
        });
        rowY += 15;
      }

      if (model.rows.length === 0) {
        doc.font('Helvetica-Oblique').fontSize(9).text('No records found for selected filters.', 36, rowY);
      }

      doc.end();
    });
  }
}
