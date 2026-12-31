import { describe, it, expect } from 'vitest';
import { SaleInvoicePdfService } from './sale-invoice-pdf.service.js';

describe('SaleInvoicePdfService', () => {
  const sampleData = {
    tenant: { name: 'DokanDesk Demo Mart', currency: 'BDT' },
    branch: {
      name: 'Main Branch',
      code: 'MAIN',
      address: 'Motijheel, Dhaka',
      phone: '+8801700000000',
    },
    customer: {
      name: 'Walk-in Buyer',
      phone: '+8801700000111',
      address: 'Dhaka',
    },
    cashier: { name: 'Cashier One' },
    sale: {
      id: '11111111-1111-1111-1111-111111111111',
      invoiceNumber: 'MAIN-000001',
      status: 'COMPLETED',
      createdAt: new Date('2026-11-30T10:00:00Z'),
      subtotalPaisa: 20000,
      discountPaisa: 2000,
      vatPaisa: 1350,
      totalPaisa: 19350,
      paidPaisa: 19350,
      duePaisa: 0,
      changePaisa: 650,
      notes: null,
    },
    items: [
      {
        productName: 'Premium Rice <5kg>',
        sku: 'RICE-5KG',
        quantity: 2,
        unitPricePaisa: 10000,
        discountPaisa: 2000,
        vatPaisa: 1350,
        totalPaisa: 19350,
      },
    ],
    payments: [{ method: 'CASH', amountPaisa: 19350, referenceNumber: null }],
  };

  it('generates escaped 80mm thermal receipt HTML', () => {
    const service = new SaleInvoicePdfService();
    const html = service.generateThermalReceiptHtml(sampleData);

    expect(html).toContain('size: 80mm auto');
    expect(html).toContain('MAIN-000001');
    expect(html).toContain('Premium Rice &lt;5kg&gt;');
    expect(html).toContain('BDT 193.50');
  });

  it('includes QR code block on thermal receipt when digitalReceipt is provided', () => {
    const service = new SaleInvoicePdfService();
    const html = service.generateThermalReceiptHtml({
      ...sampleData,
      digitalReceipt: {
        url: 'http://localhost:5173/r/v1.r.abc123.xyz.sig',
        qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112"></svg>',
        expiresAt: new Date('2027-01-30T00:00:00Z'),
      },
    });

    expect(html).toContain('Scan for digital receipt');
    expect(html).toContain('<svg');
    expect(html).toContain('2027-01-30');
  });

  it('generates valid A4 PDF invoice buffer', async () => {
    const service = new SaleInvoicePdfService();
    const pdf = await service.generateA4InvoicePdf(sampleData);

    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.length).toBeGreaterThan(500);
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });
});
