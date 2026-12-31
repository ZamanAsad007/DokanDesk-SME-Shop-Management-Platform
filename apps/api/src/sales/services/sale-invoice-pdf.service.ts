import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { formatPaisa } from '@dokandesk/shared';

export interface SaleDocumentData {
  tenant: {
    name: string;
    currency: string;
  };
  branch: {
    name: string;
    code: string;
    address: string | null;
    phone: string | null;
  };
  customer: {
    name: string;
    phone: string | null;
    address: string | null;
  } | null;
  cashier: {
    name: string;
  };
  sale: {
    id: string;
    invoiceNumber: string;
    status: string;
    createdAt: Date;
    subtotalPaisa: number;
    discountPaisa: number;
    vatPaisa: number;
    totalPaisa: number;
    paidPaisa: number;
    duePaisa: number;
    changePaisa: number;
    notes: string | null;
  };
  items: Array<{
    productName: string;
    sku: string;
    quantity: number;
    unitPricePaisa: number;
    discountPaisa: number;
    vatPaisa: number;
    totalPaisa: number;
    serialNumbers?: string[];
  }>;
  payments: Array<{
    method: string;
    amountPaisa: number;
    referenceNumber: string | null;
  }>;
  digitalReceipt?: {
    url: string;
    qrSvg: string;
    expiresAt: Date;
  };
}

@Injectable()
export class SaleInvoicePdfService {
  /**
   * Generates an 80mm thermal POS receipt HTML string with print CSS.
   */
  generateThermalReceiptHtml(data: SaleDocumentData): string {
    const currencyPrefix = `${data.tenant.currency} `;
    const fmt = (paisa: number) =>
      formatPaisa(paisa, { currencySymbol: currencyPrefix, showCurrency: true });

    const itemRows = data.items
      .map(
        (item) => `
      <tr>
        <td colspan="3" class="item-name">${this.escapeHtml(item.productName)}</td>
      </tr>
      ${
        item.serialNumbers && item.serialNumbers.length > 0
          ? `<tr><td colspan="3" class="item-meta">S/N: ${this.escapeHtml(item.serialNumbers.join(', '))}</td></tr>`
          : ''
      }
      <tr class="item-meta">
        <td>${item.quantity} x ${this.escapeHtml(fmt(item.unitPricePaisa))}</td>
        <td class="right">${item.discountPaisa > 0 ? `-${this.escapeHtml(fmt(item.discountPaisa))}` : ''}</td>
        <td class="right">${this.escapeHtml(fmt(item.totalPaisa))}</td>
      </tr>`,
      )
      .join('\n');

    const paymentRows = data.payments
      .map(
        (p) => `
      <tr>
        <td>${this.escapeHtml(p.method)}${p.referenceNumber ? ` (${this.escapeHtml(p.referenceNumber)})` : ''}</td>
        <td class="right">${this.escapeHtml(fmt(p.amountPaisa))}</td>
      </tr>`,
      )
      .join('\n');

    const voidBanner =
      data.sale.status === 'VOIDED' ? `<div class="void-banner">*** VOIDED INVOICE ***</div>` : '';

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Receipt ${this.escapeHtml(data.sale.invoiceNumber)}</title>
  <style>
    @page { size: 80mm auto; margin: 4mm; }
    body {
      font-family: 'Courier New', Courier, monospace;
      width: 72mm;
      margin: 0 auto;
      padding: 6px;
      font-size: 11px;
      color: #111;
    }
    .center { text-align: center; }
    .right { text-align: right; }
    .bold { font-weight: bold; }
    .shop-name { font-size: 15px; font-weight: bold; margin-bottom: 2px; }
    .divider { border-top: 1px dashed #333; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
    td { padding: 1px 0; vertical-align: top; }
    .item-name { font-weight: bold; padding-top: 3px; }
    .item-meta { font-size: 10px; color: #333; }
    .total-row td { font-size: 13px; font-weight: bold; padding-top: 4px; }
    .void-banner {
      border: 1px solid #000;
      text-align: center;
      font-weight: bold;
      padding: 3px;
      margin: 6px 0;
    }
    .qr-section {
      text-align: center;
      margin-top: 8px;
    }
    .qr-label {
      font-size: 9px;
      margin-bottom: 4px;
    }
    .qr-section svg {
      display: inline-block;
      max-width: 112px;
      height: auto;
    }
    .footer { text-align: center; font-size: 10px; margin-top: 8px; }
  </style>
</head>
<body>
  <div class="center">
    <div class="shop-name">${this.escapeHtml(data.tenant.name)}</div>
    <div>${this.escapeHtml(data.branch.name)} (${this.escapeHtml(data.branch.code)})</div>
    ${data.branch.address ? `<div>${this.escapeHtml(data.branch.address)}</div>` : ''}
    ${data.branch.phone ? `<div>Tel: ${this.escapeHtml(data.branch.phone)}</div>` : ''}
  </div>
  ${voidBanner}
  <div class="divider"></div>
  <div>
    <div>Invoice: <span class="bold">${this.escapeHtml(data.sale.invoiceNumber)}</span></div>
    <div>Date: ${this.escapeHtml(data.sale.createdAt.toISOString().replace('T', ' ').slice(0, 19))}</div>
    <div>Cashier: ${this.escapeHtml(data.cashier.name)}</div>
    ${data.customer ? `<div>Customer: ${this.escapeHtml(data.customer.name)}${data.customer.phone ? ` (${this.escapeHtml(data.customer.phone)})` : ''}</div>` : '<div>Customer: Walk-in</div>'}
  </div>
  <div class="divider"></div>
  <table>
    <thead>
      <tr class="bold">
        <td>Item</td>
        <td class="right">Disc</td>
        <td class="right">Total</td>
      </tr>
    </thead>
    <tbody>
      ${itemRows}
    </tbody>
  </table>
  <div class="divider"></div>
  <table>
    <tr><td>Subtotal</td><td class="right">${this.escapeHtml(fmt(data.sale.subtotalPaisa))}</td></tr>
    <tr><td>Discount</td><td class="right">-${this.escapeHtml(fmt(data.sale.discountPaisa))}</td></tr>
    <tr><td>VAT</td><td class="right">${this.escapeHtml(fmt(data.sale.vatPaisa))}</td></tr>
    <tr class="total-row"><td>TOTAL</td><td class="right">${this.escapeHtml(fmt(data.sale.totalPaisa))}</td></tr>
  </table>
  <div class="divider"></div>
  <table>
    ${paymentRows}
    ${data.sale.changePaisa > 0 ? `<tr><td>Change</td><td class="right">${this.escapeHtml(fmt(data.sale.changePaisa))}</td></tr>` : ''}
    ${data.sale.duePaisa > 0 ? `<tr class="bold"><td>Due Balance</td><td class="right">${this.escapeHtml(fmt(data.sale.duePaisa))}</td></tr>` : ''}
  </table>
  <div class="divider"></div>
  ${
    data.digitalReceipt
      ? `<div class="qr-section">
    <div class="qr-label">Scan for digital receipt &amp; feedback</div>
    ${data.digitalReceipt.qrSvg}
    <div class="qr-label">Valid until ${this.escapeHtml(data.digitalReceipt.expiresAt.toISOString().slice(0, 10))}</div>
  </div>
  <div class="divider"></div>`
      : ''
  }
  <div class="footer">Thank you for shopping with us!</div>
</body>
</html>`;
  }

  /**
   * Generates an A4 PDF invoice buffer using pdfkit.
   */
  async generateA4InvoicePdf(data: SaleDocumentData): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `Invoice ${data.sale.invoiceNumber}`,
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

      // Header
      doc.fontSize(18).font('Helvetica-Bold').text(data.tenant.name, 40, 40);
      doc.fontSize(10).font('Helvetica').text(`${data.branch.name} (${data.branch.code})`);
      if (data.branch.address) doc.text(data.branch.address);
      if (data.branch.phone) doc.text(`Phone: ${data.branch.phone}`);

      doc.fontSize(16).font('Helvetica-Bold').text('TAX INVOICE', 380, 40, { align: 'right' });
      doc
        .fontSize(10)
        .font('Helvetica')
        .text(`Invoice #: ${data.sale.invoiceNumber}`, 350, 62, { align: 'right' });
      doc.text(`Date: ${data.sale.createdAt.toISOString().slice(0, 10)}`, 350, 76, {
        align: 'right',
      });
      doc.text(`Status: ${data.sale.status}`, 350, 90, { align: 'right' });
      doc.text(`Cashier: ${data.cashier.name}`, 350, 104, { align: 'right' });

      doc.y = 130;
      doc.moveTo(40, doc.y).lineTo(555, doc.y).stroke('#cccccc');
      doc.moveDown(0.7);

      // Customer info
      doc.fontSize(10).font('Helvetica-Bold').text('Bill To:');
      doc.font('Helvetica').fontSize(9.5);
      if (data.customer) {
        doc.text(data.customer.name);
        if (data.customer.phone) doc.text(`Phone: ${data.customer.phone}`);
        if (data.customer.address) doc.text(`Address: ${data.customer.address}`);
      } else {
        doc.text('Walk-in Customer');
      }

      doc.moveDown(1);

      // Table header
      const drawHeader = (yPos: number) => {
        doc.font('Helvetica-Bold').fontSize(8.5);
        doc.text('Item / SKU', 40, yPos, { width: 200 });
        doc.text('Qty', 245, yPos, { width: 45, align: 'right' });
        doc.text('Unit Price', 295, yPos, { width: 65, align: 'right' });
        doc.text('Discount', 365, yPos, { width: 55, align: 'right' });
        doc.text('VAT', 425, yPos, { width: 55, align: 'right' });
        doc.text('Total', 485, yPos, { width: 70, align: 'right' });
        doc
          .moveTo(40, yPos + 13)
          .lineTo(555, yPos + 13)
          .stroke('#999999');
        return yPos + 18;
      };

      let rowY = drawHeader(doc.y);
      doc.font('Helvetica').fontSize(8.5);

      for (const item of data.items) {
        if (rowY > 710) {
          doc.addPage();
          rowY = drawHeader(40);
          doc.font('Helvetica').fontSize(8.5);
        }

        doc.text(`${item.productName} (${item.sku})`, 40, rowY, {
          width: 200,
          ellipsis: true,
          lineBreak: false,
        });
        doc.text(String(item.quantity), 245, rowY, { width: 45, align: 'right' });
        doc.text(fmt(item.unitPricePaisa), 295, rowY, { width: 65, align: 'right' });
        doc.text(fmt(item.discountPaisa), 365, rowY, { width: 55, align: 'right' });
        doc.text(fmt(item.vatPaisa), 425, rowY, { width: 55, align: 'right' });
        doc.text(fmt(item.totalPaisa), 485, rowY, { width: 70, align: 'right' });
        rowY += 16;
        if (item.serialNumbers && item.serialNumbers.length > 0) {
          doc.fontSize(7.5).text(`S/N: ${item.serialNumbers.join(', ')}`, 48, rowY - 3, {
            width: 480,
          });
          doc.fontSize(8.5);
          rowY += 12;
        }
      }

      doc
        .moveTo(40, rowY + 4)
        .lineTo(555, rowY + 4)
        .stroke('#cccccc');

      const summaryY = rowY + 14;
      doc.font('Helvetica').fontSize(9.5);
      doc.text(`Subtotal:`, 370, summaryY, { width: 100 });
      doc.text(fmt(data.sale.subtotalPaisa), 475, summaryY, { width: 80, align: 'right' });

      doc.text(`Discount:`, 370, summaryY + 15, { width: 100 });
      doc.text(`-${fmt(data.sale.discountPaisa)}`, 475, summaryY + 15, {
        width: 80,
        align: 'right',
      });

      doc.text(`VAT:`, 370, summaryY + 30, { width: 100 });
      doc.text(fmt(data.sale.vatPaisa), 475, summaryY + 30, { width: 80, align: 'right' });

      doc.font('Helvetica-Bold').fontSize(11);
      doc.text(`Total:`, 370, summaryY + 48, { width: 100 });
      doc.text(fmt(data.sale.totalPaisa), 475, summaryY + 48, { width: 80, align: 'right' });

      // Payments breakdown
      doc.font('Helvetica-Bold').fontSize(9.5).text('Payments:', 40, summaryY);
      doc.font('Helvetica').fontSize(9);
      let payY = summaryY + 15;
      for (const p of data.payments) {
        doc.text(
          `${p.method}${p.referenceNumber ? ` (${p.referenceNumber})` : ''}: ${fmt(p.amountPaisa)}`,
          40,
          payY,
        );
        payY += 13;
      }
      if (data.sale.changePaisa > 0) {
        doc.text(`Change Given: ${fmt(data.sale.changePaisa)}`, 40, payY);
        payY += 13;
      }
      if (data.sale.duePaisa > 0) {
        doc.font('Helvetica-Bold').text(`Due Balance: ${fmt(data.sale.duePaisa)}`, 40, payY);
      }

      doc.end();
    });
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}
