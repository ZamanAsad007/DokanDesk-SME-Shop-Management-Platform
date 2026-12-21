import { describe, it, expect } from 'vitest';
import {
  createCustomerSchema,
  collectPaymentBodySchema,
  checkCustomerCreditLimit,
  validateCustomerPaymentCollection,
  calculateCustomerDueAging,
} from './customers.js';

describe('Customer Schemas & Pure Domain Helpers', () => {
  describe('createCustomerSchema', () => {
    it('validates a customer with credit limit and opening due', () => {
      const parsed = createCustomerSchema.safeParse({
        name: 'Md. Rafiqul Islam',
        phone: '+8801700000101',
        email: 'rafiq@example.fake',
        address: 'Mirpur 10, Dhaka',
        notes: 'Regular wholesale buyer',
        creditLimitPaisa: 500000,
        openingDuePaisa: 25000,
      });

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.creditLimitPaisa).toBe(500000);
        expect(parsed.data.openingDuePaisa).toBe(25000);
      }
    });

    it('rejects negative credit limit or empty name', () => {
      const parsed = createCustomerSchema.safeParse({
        name: '   ',
        creditLimitPaisa: -100,
      });
      expect(parsed.success).toBe(false);
    });
  });

  describe('collectPaymentBodySchema', () => {
    it('validates payment with explicit isAdvance flag', () => {
      const parsed = collectPaymentBodySchema.safeParse({
        amountPaisa: 15000,
        paymentMethod: 'CASH',
        isAdvance: true,
        notes: 'Advance deposit',
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.isAdvance).toBe(true);
      }
    });

    it('defaults isAdvance to false and rejects non-positive amount', () => {
      const valid = collectPaymentBodySchema.safeParse({
        amountPaisa: 1000,
        paymentMethod: 'MOBILE_MONEY',
      });
      expect(valid.success).toBe(true);
      if (valid.success) {
        expect(valid.data.isAdvance).toBe(false);
      }

      const invalid = collectPaymentBodySchema.safeParse({
        amountPaisa: 0,
        paymentMethod: 'CASH',
      });
      expect(invalid.success).toBe(false);
    });
  });

  describe('checkCustomerCreditLimit', () => {
    it('allows due within credit limit and blocks exceeding credit limit', () => {
      const within = checkCustomerCreditLimit({
        currentDuePaisa: 30000,
        creditLimitPaisa: 50000,
        additionalDuePaisa: 20000,
      });
      expect(within.allowed).toBe(true);
      expect(within.projectedDuePaisa).toBe(50000);
      expect(within.exceededByPaisa).toBe(0);

      const exceeded = checkCustomerCreditLimit({
        currentDuePaisa: 30000,
        creditLimitPaisa: 50000,
        additionalDuePaisa: 20001,
      });
      expect(exceeded.allowed).toBe(false);
      expect(exceeded.projectedDuePaisa).toBe(50001);
      expect(exceeded.exceededByPaisa).toBe(1);
    });

    it('allows unlimited due when creditLimitPaisa is null and blocks all due when 0', () => {
      const unlimited = checkCustomerCreditLimit({
        currentDuePaisa: 1000000,
        creditLimitPaisa: null,
        additionalDuePaisa: 500000,
      });
      expect(unlimited.allowed).toBe(true);

      const zeroLimit = checkCustomerCreditLimit({
        currentDuePaisa: 0,
        creditLimitPaisa: 0,
        additionalDuePaisa: 100,
      });
      expect(zeroLimit.allowed).toBe(false);
      expect(zeroLimit.exceededByPaisa).toBe(100);
    });
  });

  describe('validateCustomerPaymentCollection (Invariant 5)', () => {
    it('allows partial or exact due collection without advance flag', () => {
      const partial = validateCustomerPaymentCollection({
        currentDuePaisa: 50000,
        paymentAmountPaisa: 20000,
        isAdvance: false,
      });
      expect(partial.allowed).toBe(true);
      expect(partial.balanceAfterPaisa).toBe(30000);
      expect(partial.excessAmountPaisa).toBe(0);

      const exact = validateCustomerPaymentCollection({
        currentDuePaisa: 50000,
        paymentAmountPaisa: 50000,
        isAdvance: false,
      });
      expect(exact.allowed).toBe(true);
      expect(exact.balanceAfterPaisa).toBe(0);
    });

    it('rejects overpayment unless isAdvance is true', () => {
      const blocked = validateCustomerPaymentCollection({
        currentDuePaisa: 50000,
        paymentAmountPaisa: 60000,
        isAdvance: false,
      });
      expect(blocked.allowed).toBe(false);
      expect(blocked.excessAmountPaisa).toBe(10000);

      const allowedAdvance = validateCustomerPaymentCollection({
        currentDuePaisa: 50000,
        paymentAmountPaisa: 60000,
        isAdvance: true,
      });
      expect(allowedAdvance.allowed).toBe(true);
      expect(allowedAdvance.balanceAfterPaisa).toBe(-10000);
      expect(allowedAdvance.excessAmountPaisa).toBe(10000);
    });

    it('rejects payment when customer has zero/negative due unless isAdvance is true', () => {
      const blocked = validateCustomerPaymentCollection({
        currentDuePaisa: 0,
        paymentAmountPaisa: 5000,
        isAdvance: false,
      });
      expect(blocked.allowed).toBe(false);

      const allowed = validateCustomerPaymentCollection({
        currentDuePaisa: -2000,
        paymentAmountPaisa: 5000,
        isAdvance: true,
      });
      expect(allowed.allowed).toBe(true);
      expect(allowed.balanceAfterPaisa).toBe(-7000);
    });
  });

  describe('calculateCustomerDueAging', () => {
    it('allocates payments FIFO against oldest charges and computes 0-30, 31-60, 60+ buckets', () => {
      const asOf = new Date('2026-11-29T12:00:00Z');
      const daysAgo = (d: number) => new Date(asOf.getTime() - d * 24 * 60 * 60 * 1000);

      const aging = calculateCustomerDueAging(
        [
          { amountPaisa: 10000, createdAt: daysAgo(75) }, // 60+ days
          { amountPaisa: 20000, createdAt: daysAgo(45) }, // 31-60 days
          { amountPaisa: 15000, createdAt: daysAgo(10) }, // 0-30 days
          { amountPaisa: -12000, createdAt: daysAgo(5) }, // clears 75d (10k) + 2k of 45d
        ],
        asOf,
      );

      expect(aging.days61PlusPaisa).toBe(0);
      expect(aging.days31To60Paisa).toBe(18000);
      expect(aging.days0To30Paisa).toBe(15000);
      expect(aging.totalDuePaisa).toBe(33000);
      expect(aging.netBalancePaisa).toBe(33000);
      expect(aging.advanceCreditPaisa).toBe(0);
    });

    it('handles zero or advance balances cleanly', () => {
      const asOf = new Date('2026-11-29T12:00:00Z');
      const aging = calculateCustomerDueAging(
        [
          { amountPaisa: 10000, createdAt: asOf },
          { amountPaisa: -15000, createdAt: asOf },
        ],
        asOf,
      );

      expect(aging.days0To30Paisa).toBe(0);
      expect(aging.days31To60Paisa).toBe(0);
      expect(aging.days61PlusPaisa).toBe(0);
      expect(aging.totalDuePaisa).toBe(0);
      expect(aging.advanceCreditPaisa).toBe(5000);
      expect(aging.netBalancePaisa).toBe(-5000);
    });

    it('tracks credit terms dueDate (Net 15 / Net 30) into notDueYetPaisa and overdue buckets', () => {
      const asOf = new Date('2026-11-29T12:00:00Z');
      const daysOffset = (d: number) => new Date(asOf.getTime() + d * 24 * 60 * 60 * 1000);

      const aging = calculateCustomerDueAging(
        [
          { amountPaisa: 25000, createdAt: daysOffset(-10), dueDate: daysOffset(20) },
          { amountPaisa: 15000, createdAt: daysOffset(-25), dueDate: daysOffset(-10) },
          { amountPaisa: 10000, createdAt: daysOffset(-70), dueDate: daysOffset(-40) },
        ],
        asOf,
      );

      expect(aging.totalDuePaisa).toBe(50000);
      expect(aging.notDueYetPaisa).toBe(25000);
      expect(aging.overduePaisa).toBe(25000);
      expect(aging.overdue1To30Paisa).toBe(15000);
      expect(aging.overdue31To60Paisa).toBe(10000);
      expect(aging.overdue61PlusPaisa).toBe(0);
    });
  });
});
