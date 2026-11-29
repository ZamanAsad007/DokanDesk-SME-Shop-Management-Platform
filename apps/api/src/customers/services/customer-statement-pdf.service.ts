import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { formatPaisa, CustomerDueAgingResult } from '@dokandesk/shared';

export interface CustomerStatementEntryItem {
  id: string;
  createdAt: Date;
  type: string;
  referenceType: string | null;
  referenceId: string | null;
  notes: string | null;
  amountPaisa: number;
  balanceAfterPaisa: number;
}

export interface CustomerStatementPdfData {
  tenant: {
    name: string;
    currency: string;
  };
  customer: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    creditLimitPaisa: number | null;
    currentDuePaisa: number;
  };
  period: {
    startDate: Date | null;
    endDate: Date | null;
  };
  summary: {
    openingBalancePaisa: number;
    totalChargesPaisa: number;
    totalCreditsPaisa: number;
    closingBalancePaisa: number;
  };
  aging: CustomerDueAgingResult;
  entries: CustomerStatementEntryItem[];
  generatedAt: Date;
}

@Injectable()
export class CustomerStatementPdfService {
  async generatePdf(data: CustomerStatementPdfData): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `Customer Statement - ${data.customer.name}`,
          Author: data.tenant.name,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err: Error) => reject(err));

      const currencyPrefix = `${data.tenant.currency} `;
      const fmt = (paisa: number) =>
        formatPaisa(paisa, { currencySymbol: currencyPrefix, showCurrency: true });

      const formatDate = (d: Date) => d.toISOString().slice(0, 10);

      // Header
      doc.fontSize(18).font('Helvetica-Bold').text(data.tenant.name, { align: 'left' });
      doc.fontSize(12).font('Helvetica').text('CUSTOMER ACCOUNT STATEMENT', { align: 'left' });
      doc.moveDown(0.5);

      const periodStr =
        data.period.startDate || data.period.endDate
          ? `${data.period.startDate ? formatDate(data.period.startDate) : 'Beginning'} to ${
              data.period.endDate ? formatDate(data.period.endDate) : formatDate(data.generatedAt)
            }`
          : 'All Time';

      doc.fontSize(9).text(`Statement Period: ${periodStr}`);
      doc.text(`Generated At: ${data.generatedAt.toISOString()}`);
      doc.moveDown(0.8);

      // Divider
      doc.moveTo(40, doc.y).lineTo(555, doc.y).stroke('#cccccc');
      doc.moveDown(0.8);

      // Customer Details & Summary
      const topY = doc.y;
      doc.fontSize(10).font('Helvetica-Bold').text('Customer Details', 40, topY);
      doc.font('Helvetica').fontSize(9);
      doc.text(`Name: ${data.customer.name}`, 40, topY + 15);
      if (data.customer.phone) doc.text(`Phone: ${data.customer.phone}`);
      if (data.customer.email) doc.text(`Email: ${data.customer.email}`);
      if (data.customer.address) doc.text(`Address: ${data.customer.address}`, { width: 250 });
      doc.text(
        `Credit Limit: ${
          data.customer.creditLimitPaisa !== null
            ? fmt(data.customer.creditLimitPaisa)
            : 'Unlimited'
        }`,
      );

      doc.fontSize(10).font('Helvetica-Bold').text('Statement Summary', 320, topY);
      doc.font('Helvetica').fontSize(9);
      doc.text(`Opening Balance: ${fmt(data.summary.openingBalancePaisa)}`, 320, topY + 15);
      doc.text(`Total Charges (Due): ${fmt(data.summary.totalChargesPaisa)}`, 320);
      doc.text(`Total Payments / Credits: ${fmt(data.summary.totalCreditsPaisa)}`, 320);
      doc.font('Helvetica-Bold').text(`Closing Due: ${fmt(data.summary.closingBalancePaisa)}`, 320);
      doc.font('Helvetica');

      doc.y = Math.max(doc.y, topY + 95);
      doc.moveDown(0.8);

      // Aging Summary Box
      doc.fontSize(10).font('Helvetica-Bold').text('Due Aging Breakdown', 40);
      doc.moveDown(0.3);
      doc
        .font('Helvetica')
        .fontSize(9)
        .text(
          `0-30 Days: ${fmt(data.aging.days0To30Paisa)}   |   31-60 Days: ${fmt(
            data.aging.days31To60Paisa,
          )}   |   60+ Days: ${fmt(data.aging.days61PlusPaisa)}   |   Advance Credit: ${fmt(
            data.aging.advanceCreditPaisa,
          )}`,
        );

      doc.moveDown(1);

      // Ledger Table Header
      const drawTableHeader = (yPos: number) => {
        doc.font('Helvetica-Bold').fontSize(8.5);
        doc.text('Date', 40, yPos, { width: 65 });
        doc.text('Type', 108, yPos, { width: 65 });
        doc.text('Reference / Notes', 176, yPos, { width: 175 });
        doc.text('Debit (+)', 355, yPos, { width: 65, align: 'right' });
        doc.text('Credit (-)', 423, yPos, { width: 65, align: 'right' });
        doc.text('Balance', 490, yPos, { width: 65, align: 'right' });
        doc
          .moveTo(40, yPos + 13)
          .lineTo(555, yPos + 13)
          .stroke('#999999');
        return yPos + 18;
      };

      let rowY = drawTableHeader(doc.y);
      doc.font('Helvetica').fontSize(8.5);

      if (data.entries.length === 0) {
        doc.text('No ledger transactions found for this period.', 40, rowY);
      } else {
        for (const entry of data.entries) {
          if (rowY > 755) {
            doc.addPage();
            rowY = drawTableHeader(40);
            doc.font('Helvetica').fontSize(8.5);
          }

          const debit = entry.amountPaisa > 0 ? fmt(entry.amountPaisa) : '-';
          const credit = entry.amountPaisa < 0 ? fmt(Math.abs(entry.amountPaisa)) : '-';
          const descParts = [entry.referenceType, entry.notes].filter(Boolean);
          const desc = descParts.length > 0 ? descParts.join(' - ') : '-';

          doc.text(formatDate(entry.createdAt), 40, rowY, { width: 65 });
          doc.text(entry.type, 108, rowY, { width: 65 });
          doc.text(desc, 176, rowY, { width: 175, ellipsis: true, lineBreak: false });
          doc.text(debit, 355, rowY, { width: 65, align: 'right' });
          doc.text(credit, 423, rowY, { width: 65, align: 'right' });
          doc.text(fmt(entry.balanceAfterPaisa), 490, rowY, { width: 65, align: 'right' });

          rowY += 16;
        }
      }

      doc.end();
    });
  }
}
