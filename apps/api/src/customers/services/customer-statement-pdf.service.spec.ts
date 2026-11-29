import { describe, it, expect } from 'vitest';
import { CustomerStatementPdfService } from './customer-statement-pdf.service.js';

describe('CustomerStatementPdfService', () => {
  it('generates a valid PDF buffer for a customer statement', async () => {
    const service = new CustomerStatementPdfService();
    const now = new Date('2026-11-29T12:00:00Z');

    const pdf = await service.generatePdf({
      tenant: {
        name: 'DokanDesk Demo Shop',
        currency: 'BDT',
      },
      customer: {
        id: '11111111-1111-1111-1111-111111111111',
        name: 'Karim Enterprise',
        phone: '+8801700000999',
        email: 'karim@example.fake',
        address: 'Motijheel, Dhaka',
        creditLimitPaisa: 500000,
        currentDuePaisa: 125000,
      },
      period: {
        startDate: new Date('2026-11-01T00:00:00Z'),
        endDate: now,
      },
      summary: {
        openingBalancePaisa: 50000,
        totalChargesPaisa: 100000,
        totalCreditsPaisa: 25000,
        closingBalancePaisa: 125000,
      },
      aging: {
        days0To30Paisa: 75000,
        days31To60Paisa: 50000,
        days61PlusPaisa: 0,
        totalDuePaisa: 125000,
        advanceCreditPaisa: 0,
        netBalancePaisa: 125000,
      },
      entries: [
        {
          id: '22222222-2222-2222-2222-222222222222',
          createdAt: new Date('2026-11-10T10:00:00Z'),
          type: 'SALE_DUE',
          referenceType: 'SALE',
          referenceId: 'INV-001',
          notes: 'Credit invoice INV-001',
          amountPaisa: 100000,
          balanceAfterPaisa: 150000,
        },
        {
          id: '33333333-3333-3333-3333-333333333333',
          createdAt: new Date('2026-11-20T15:30:00Z'),
          type: 'PAYMENT',
          referenceType: 'CUSTOMER_PAYMENT',
          referenceId: 'RCPT-001',
          notes: 'Cash collection',
          amountPaisa: -25000,
          balanceAfterPaisa: 125000,
        },
      ],
      generatedAt: now,
    });

    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.length).toBeGreaterThan(500);
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });
});
