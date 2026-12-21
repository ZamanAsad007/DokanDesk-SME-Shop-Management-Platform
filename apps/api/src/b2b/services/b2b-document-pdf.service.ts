import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { formatPaisa } from '@dokandesk/shared';

export interface B2bQuotePdfData {
  tenant: { name: string; currency: string };
  branch: { name: string; code: string; address: string | null; phone: string | null };
  customer: { name: string; phone: string | null; email: string | null; address: string | null };
  quotation: {
    quoteNumber: string;
    status: string;
    createdAt: Date;
    validUntil: Date | null;
    creditTermsDays: number | null;
    subtotalPaisa: number;
    discountPaisa: number;
    vatPaisa: number;
    totalPaisa: number;
    notes: string | null;
    termsAndConditions: string | null;
  };
  items: Array<{
    productName: string;
    sku: string;
    quantity: number;
    unitPricePaisa: number;
    discountPaisa: number;
    vatPaisa: number;
    totalPaisa: number;
  }>;
}

export interface B2bSalesOrderPdfData {
  tenant: { name: string; currency: string };
  branch: { name: string; code: string; address: string | null; phone: string | null };
  customer: { name: string; phone: string | null; address: string | null };
  order: {
    orderNumber: string;
    status: string;
    createdAt: Date;
    expectedDeliveryDate: Date | null;
    creditTermsDays: number | null;
    subtotalPaisa: number;
    discountPaisa: number;
    vatPaisa: number;
    totalPaisa: number;
    notes: string | null;
  };
  items: Array<{
    productName: string;
    sku: string;
    orderedQuantity: number;
    deliveredQuantity: number;
    invoicedQuantity: number;
    unitPricePaisa: number;
    discountPaisa: number;
    vatPaisa: number;
    totalPaisa: number;
  }>;
}

export interface B2bDeliveryChallanPdfData {
  tenant: { name: string; currency: string };
  branch: { name: string; code: string; address: string | null; phone: string | null };
  customer: { name: string; phone: string | null; address: string | null };
  challan: {
    challanNumber: string;
    orderNumber: string;
    status: string;
    dispatchedAt: Date;
    deliveryAddress: string | null;
    driverName: string | null;
    vehicleNumber: string | null;
    notes: string | null;
  };
  items: Array<{
    productName: string;
    sku: string;
    quantity: number;
    invoicedQuantity: number;
  }>;
}

@Injectable()
export class B2bDocumentPdfService {
  async generateQuotationPdf(data: B2bQuotePdfData): Promise<Buffer> {
    return this.renderPdf(`Quotation ${data.quotation.quoteNumber}`, data.tenant.name, (doc) => {
      const curr = `${data.tenant.currency} `;
      const fmt = (p: number) => formatPaisa(p, { currencySymbol: curr, showCurrency: true });

      this.drawHeader(doc, {
        tenantName: data.tenant.name,
        branch: data.branch,
        docTitle: 'QUOTATION',
        docNumberLabel: 'Quote #',
        docNumber: data.quotation.quoteNumber,
        date: data.quotation.createdAt,
        status: data.quotation.status,
        extraRightLines: [
          ...(data.quotation.validUntil
            ? [`Valid Until: ${data.quotation.validUntil.toISOString().slice(0, 10)}`]
            : []),
          ...(data.quotation.creditTermsDays !== null && data.quotation.creditTermsDays > 0
            ? [`Terms: Net ${data.quotation.creditTermsDays} days`]
            : []),
        ],
      });

      doc.fontSize(10).font('Helvetica-Bold').text('Prepared For:');
      doc.font('Helvetica').fontSize(9.5).text(data.customer.name);
      if (data.customer.phone) doc.text(`Phone: ${data.customer.phone}`);
      if (data.customer.email) doc.text(`Email: ${data.customer.email}`);
      if (data.customer.address) doc.text(`Address: ${data.customer.address}`);
      doc.moveDown(1);

      let rowY = this.drawPriceTableHeader(doc, doc.y);
      doc.font('Helvetica').fontSize(8.5);
      for (const item of data.items) {
        if (rowY > 700) {
          doc.addPage();
          rowY = this.drawPriceTableHeader(doc, 40);
          doc.font('Helvetica').fontSize(8.5);
        }
        doc.text(`${item.productName} (${item.sku})`, 40, rowY, { width: 195 });
        doc.text(String(item.quantity), 240, rowY, { width: 45, align: 'right' });
        doc.text(fmt(item.unitPricePaisa), 290, rowY, { width: 65, align: 'right' });
        doc.text(item.discountPaisa > 0 ? `-${fmt(item.discountPaisa)}` : '-', 360, rowY, {
          width: 55,
          align: 'right',
        });
        doc.text(fmt(item.vatPaisa), 420, rowY, { width: 55, align: 'right' });
        doc.text(fmt(item.totalPaisa), 480, rowY, { width: 75, align: 'right' });
        rowY += 18;
      }

      doc.moveTo(40, rowY + 4).lineTo(555, rowY + 4).stroke('#cccccc');
      rowY += 14;
      this.drawTotalsBlock(doc, rowY, fmt, {
        subtotalPaisa: data.quotation.subtotalPaisa,
        discountPaisa: data.quotation.discountPaisa,
        vatPaisa: data.quotation.vatPaisa,
        totalPaisa: data.quotation.totalPaisa,
      });

      if (data.quotation.notes || data.quotation.termsAndConditions) {
        doc.y = Math.max(doc.y, rowY + 85);
        if (data.quotation.notes) {
          doc.font('Helvetica-Bold').fontSize(9).text('Notes:', 40);
          doc.font('Helvetica').fontSize(8.5).text(data.quotation.notes, 40, doc.y, { width: 515 });
          doc.moveDown(0.5);
        }
        if (data.quotation.termsAndConditions) {
          doc.font('Helvetica-Bold').fontSize(9).text('Terms & Conditions:', 40);
          doc
            .font('Helvetica')
            .fontSize(8.5)
            .text(data.quotation.termsAndConditions, 40, doc.y, { width: 515 });
        }
      }
    });
  }

  async generateSalesOrderPdf(data: B2bSalesOrderPdfData): Promise<Buffer> {
    return this.renderPdf(`Sales Order ${data.order.orderNumber}`, data.tenant.name, (doc) => {
      const curr = `${data.tenant.currency} `;
      const fmt = (p: number) => formatPaisa(p, { currencySymbol: curr, showCurrency: true });

      this.drawHeader(doc, {
        tenantName: data.tenant.name,
        branch: data.branch,
        docTitle: 'SALES ORDER',
        docNumberLabel: 'Order #',
        docNumber: data.order.orderNumber,
        date: data.order.createdAt,
        status: data.order.status,
        extraRightLines: [
          ...(data.order.expectedDeliveryDate
            ? [`Expected: ${data.order.expectedDeliveryDate.toISOString().slice(0, 10)}`]
            : []),
          ...(data.order.creditTermsDays !== null && data.order.creditTermsDays > 0
            ? [`Terms: Net ${data.order.creditTermsDays} days`]
            : []),
        ],
      });

      doc.fontSize(10).font('Helvetica-Bold').text('Customer:');
      doc.font('Helvetica').fontSize(9.5).text(data.customer.name);
      if (data.customer.phone) doc.text(`Phone: ${data.customer.phone}`);
      if (data.customer.address) doc.text(`Address: ${data.customer.address}`);
      doc.moveDown(1);

      let rowY = this.drawPriceTableHeader(doc, doc.y);
      doc.font('Helvetica').fontSize(8.5);
      for (const item of data.items) {
        if (rowY > 700) {
          doc.addPage();
          rowY = this.drawPriceTableHeader(doc, 40);
          doc.font('Helvetica').fontSize(8.5);
        }
        doc.text(
          `${item.productName} (${item.sku}) — Del: ${item.deliveredQuantity}/${item.orderedQuantity}`,
          40,
          rowY,
          { width: 195 },
        );
        doc.text(String(item.orderedQuantity), 240, rowY, { width: 45, align: 'right' });
        doc.text(fmt(item.unitPricePaisa), 290, rowY, { width: 65, align: 'right' });
        doc.text(item.discountPaisa > 0 ? `-${fmt(item.discountPaisa)}` : '-', 360, rowY, {
          width: 55,
          align: 'right',
        });
        doc.text(fmt(item.vatPaisa), 420, rowY, { width: 55, align: 'right' });
        doc.text(fmt(item.totalPaisa), 480, rowY, { width: 75, align: 'right' });
        rowY += 20;
      }

      doc.moveTo(40, rowY + 4).lineTo(555, rowY + 4).stroke('#cccccc');
      rowY += 14;
      this.drawTotalsBlock(doc, rowY, fmt, {
        subtotalPaisa: data.order.subtotalPaisa,
        discountPaisa: data.order.discountPaisa,
        vatPaisa: data.order.vatPaisa,
        totalPaisa: data.order.totalPaisa,
      });
    });
  }

  async generateDeliveryChallanPdf(data: B2bDeliveryChallanPdfData): Promise<Buffer> {
    return this.renderPdf(
      `Delivery Challan ${data.challan.challanNumber}`,
      data.tenant.name,
      (doc) => {
        this.drawHeader(doc, {
          tenantName: data.tenant.name,
          branch: data.branch,
          docTitle: 'DELIVERY CHALLAN',
          docNumberLabel: 'Challan #',
          docNumber: data.challan.challanNumber,
          date: data.challan.dispatchedAt,
          status: data.challan.status,
          extraRightLines: [`Sales Order: ${data.challan.orderNumber}`],
        });

        doc.fontSize(10).font('Helvetica-Bold').text('Deliver To:');
        doc.font('Helvetica').fontSize(9.5).text(data.customer.name);
        if (data.customer.phone) doc.text(`Phone: ${data.customer.phone}`);
        if (data.challan.deliveryAddress || data.customer.address) {
          doc.text(`Address: ${data.challan.deliveryAddress ?? data.customer.address}`);
        }
        if (data.challan.driverName || data.challan.vehicleNumber) {
          doc.text(
            `Transport: ${[data.challan.driverName, data.challan.vehicleNumber].filter(Boolean).join(' · ')}`,
          );
        }
        doc.moveDown(1);

        const drawChallanHeader = (yPos: number) => {
          doc.font('Helvetica-Bold').fontSize(9);
          doc.text('#', 40, yPos, { width: 30 });
          doc.text('Product / Description', 75, yPos, { width: 250 });
          doc.text('SKU', 330, yPos, { width: 90 });
          doc.text('Dispatched Qty', 425, yPos, { width: 65, align: 'right' });
          doc.text('Billed Qty', 495, yPos, { width: 60, align: 'right' });
          doc.moveTo(40, yPos + 14).lineTo(555, yPos + 14).stroke('#999999');
          return yPos + 20;
        };

        let rowY = drawChallanHeader(doc.y);
        doc.font('Helvetica').fontSize(9);
        data.items.forEach((item, idx) => {
          if (rowY > 690) {
            doc.addPage();
            rowY = drawChallanHeader(40);
            doc.font('Helvetica').fontSize(9);
          }
          doc.text(String(idx + 1), 40, rowY, { width: 30 });
          doc.text(item.productName, 75, rowY, { width: 250 });
          doc.text(item.sku, 330, rowY, { width: 90 });
          doc.text(String(item.quantity), 425, rowY, { width: 65, align: 'right' });
          doc.text(String(item.invoicedQuantity), 495, rowY, { width: 60, align: 'right' });
          rowY += 20;
        });

        if (data.challan.notes) {
          doc.moveDown(1);
          doc.font('Helvetica-Bold').fontSize(9).text('Notes:', 40);
          doc.font('Helvetica').fontSize(8.5).text(data.challan.notes, 40, doc.y, { width: 515 });
        }

        const sigY = Math.max(doc.y + 45, 650);
        doc.moveTo(40, sigY).lineTo(200, sigY).stroke('#666666');
        doc.moveTo(360, sigY).lineTo(540, sigY).stroke('#666666');
        doc.fontSize(8.5).font('Helvetica');
        doc.text('Authorized Signature', 40, sigY + 5, { width: 160 });
        doc.text('Receiver Signature & Date', 360, sigY + 5, { width: 180 });
      },
    );
  }

  private renderPdf(
    title: string,
    author: string,
    build: (doc: PDFKit.PDFDocument) => void,
  ): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: { Title: title, Author: author },
      });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err: Error) => reject(err));
      build(doc);
      doc.end();
    });
  }

  private drawHeader(
    doc: PDFKit.PDFDocument,
    opts: {
      tenantName: string;
      branch: { name: string; code: string; address: string | null; phone: string | null };
      docTitle: string;
      docNumberLabel: string;
      docNumber: string;
      date: Date;
      status: string;
      extraRightLines?: string[];
    },
  ) {
    doc.fontSize(18).font('Helvetica-Bold').text(opts.tenantName, 40, 40);
    doc.fontSize(10).font('Helvetica').text(`${opts.branch.name} (${opts.branch.code})`);
    if (opts.branch.address) doc.text(opts.branch.address);
    if (opts.branch.phone) doc.text(`Phone: ${opts.branch.phone}`);

    doc.fontSize(16).font('Helvetica-Bold').text(opts.docTitle, 340, 40, { align: 'right' });
    doc
      .fontSize(9.5)
      .font('Helvetica')
      .text(`${opts.docNumberLabel}: ${opts.docNumber}`, 330, 62, { align: 'right' });
    doc.text(`Date: ${opts.date.toISOString().slice(0, 10)}`, 330, 76, { align: 'right' });
    doc.text(`Status: ${opts.status}`, 330, 90, { align: 'right' });
    let nextY = 104;
    for (const line of opts.extraRightLines ?? []) {
      doc.text(line, 330, nextY, { align: 'right' });
      nextY += 14;
    }

    doc.y = Math.max(132, nextY + 8);
    doc.moveTo(40, doc.y).lineTo(555, doc.y).stroke('#cccccc');
    doc.moveDown(0.7);
  }

  private drawPriceTableHeader(doc: PDFKit.PDFDocument, yPos: number): number {
    doc.font('Helvetica-Bold').fontSize(8.5);
    doc.text('Item / SKU', 40, yPos, { width: 195 });
    doc.text('Qty', 240, yPos, { width: 45, align: 'right' });
    doc.text('Unit Price', 290, yPos, { width: 65, align: 'right' });
    doc.text('Discount', 360, yPos, { width: 55, align: 'right' });
    doc.text('VAT', 420, yPos, { width: 55, align: 'right' });
    doc.text('Total', 480, yPos, { width: 75, align: 'right' });
    doc.moveTo(40, yPos + 13).lineTo(555, yPos + 13).stroke('#999999');
    return yPos + 18;
  }

  private drawTotalsBlock(
    doc: PDFKit.PDFDocument,
    rowY: number,
    fmt: (p: number) => string,
    totals: {
      subtotalPaisa: number;
      discountPaisa: number;
      vatPaisa: number;
      totalPaisa: number;
    },
  ) {
    doc.font('Helvetica').fontSize(9.5);
    doc.text('Subtotal:', 360, rowY, { width: 105, align: 'right' });
    doc.text(fmt(totals.subtotalPaisa), 470, rowY, { width: 85, align: 'right' });

    doc.text('Discount:', 360, rowY + 15, { width: 105, align: 'right' });
    doc.text(`-${fmt(totals.discountPaisa)}`, 470, rowY + 15, { width: 85, align: 'right' });

    doc.text('VAT:', 360, rowY + 30, { width: 105, align: 'right' });
    doc.text(fmt(totals.vatPaisa), 470, rowY + 30, { width: 85, align: 'right' });

    doc.font('Helvetica-Bold').fontSize(11);
    doc.text('Grand Total:', 360, rowY + 48, { width: 105, align: 'right' });
    doc.text(fmt(totals.totalPaisa), 470, rowY + 48, { width: 85, align: 'right' });
  }
}
