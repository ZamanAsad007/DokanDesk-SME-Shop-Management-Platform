import { describe, it, expect } from 'vitest';
import {
  calculateSaleTotals,
  validateSalePaymentSum,
  formatBranchInvoiceNumber,
  SalePaymentMethod,
} from './sales.js';

describe('Sales Schemas & Pure Pricing Helpers', () => {
  describe('calculateSaleTotals (Invariant 3)', () => {
    it('computes subtotal, line discount, order discount, VAT, and exact total in integer paisa', () => {
      const result = calculateSaleTotals({
        lines: [
          {
            quantity: 2,
            unitPricePaisa: 10000, // 20,000
            vatRatePercent: 5,
            discountPaisa: 1000, // net 19,000
          },
          {
            quantity: 1,
            unitPricePaisa: 10000, // 10,000
            vatRatePercent: 10,
            discountPercent: 10, // -1,000 -> net 9,000
          },
        ],
        orderDiscountPaisa: 2800, // 10% of 28,000 -> proportional: 1,900 on line 1, 900 on line 2
      });

      expect(result.subtotalPaisa).toBe(30000);
      expect(result.lineDiscountPaisa).toBe(2000);
      expect(result.orderDiscountPaisa).toBe(2800);
      expect(result.totalDiscountPaisa).toBe(4800);
      expect(result.taxableSubtotalPaisa).toBe(25200);
      // Line 1 taxable: 17100 * 5% = 855; Line 2 taxable: 8100 * 10% = 810 -> VAT = 1665
      expect(result.vatPaisa).toBe(1665);
      expect(result.totalPaisa).toBe(30000 - 4800 + 1665);
      expect(result.totalPaisa).toBe(26865);
      expect(result.effectiveDiscountPercent).toBe(16);
    });

    it('caps discounts cleanly at gross amounts without going negative', () => {
      const result = calculateSaleTotals({
        lines: [
          {
            quantity: 1,
            unitPricePaisa: 5000,
            vatRatePercent: 7.5,
            discountPaisa: 9999,
          },
        ],
        orderDiscountPaisa: 5000,
      });

      expect(result.subtotalPaisa).toBe(5000);
      expect(result.totalDiscountPaisa).toBe(5000);
      expect(result.taxableSubtotalPaisa).toBe(0);
      expect(result.vatPaisa).toBe(0);
      expect(result.totalPaisa).toBe(0);
    });
  });

  describe('validateSalePaymentSum (Invariant 4)', () => {
    it('validates split payments sum exactly to sale total', () => {
      const valid = validateSalePaymentSum(26865, [
        { method: SalePaymentMethod.CASH, amountPaisa: 10000 },
        { method: SalePaymentMethod.MOBILE_MONEY, amountPaisa: 6865 },
        { method: SalePaymentMethod.DUE, amountPaisa: 10000 },
      ]);
      expect(valid.valid).toBe(true);
      expect(valid.sumPaisa).toBe(26865);
      expect(valid.duePaisa).toBe(10000);
      expect(valid.paidNonDuePaisa).toBe(16865);

      const invalid = validateSalePaymentSum(26865, [
        { method: SalePaymentMethod.CASH, amountPaisa: 26864 },
      ]);
      expect(invalid.valid).toBe(false);
    });
  });

  describe('formatBranchInvoiceNumber', () => {
    it('formats branch-scoped zero-padded invoice numbers', () => {
      expect(formatBranchInvoiceNumber('main', 1)).toBe('MAIN-000001');
      expect(formatBranchInvoiceNumber('gul-1', 42)).toBe('GUL-1-000042');
    });
  });
});
