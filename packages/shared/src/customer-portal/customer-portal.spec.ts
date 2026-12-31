import { describe, it, expect } from 'vitest';
import {
  calculateSatisfactionMetrics,
  normalizePhoneForOptOut,
  validatePublicDuePaymentAmount,
} from './customer-portal.js';

describe('customer-portal shared helpers', () => {
  it('normalizes phone numbers consistently for opt-out matching', () => {
    expect(normalizePhoneForOptOut('+880 1712-345678')).toBe('+8801712345678');
    expect(normalizePhoneForOptOut('01712 345 678')).toBe('01712345678');
    expect(normalizePhoneForOptOut('   ')).toBe('');
  });

  it('computes satisfaction metrics accurately', () => {
    const metrics = calculateSatisfactionMetrics([
      { rating: 5, createdAt: new Date(), branchId: 'b1', branchName: 'Main', cashierId: 'c1', cashierName: 'Amina' },
      { rating: 4, createdAt: new Date(), branchId: 'b1', branchName: 'Main', cashierId: 'c1', cashierName: 'Amina' },
      { rating: 3, createdAt: new Date(), branchId: 'b2', branchName: 'Uttara', cashierId: 'c2', cashierName: 'Karim' },
      { rating: 1, createdAt: new Date(), branchId: 'b2', branchName: 'Uttara', cashierId: 'c2', cashierName: 'Karim' },
    ]);

    expect(metrics.totalResponses).toBe(4);
    expect(metrics.averageRating).toBe(3.25);
    expect(metrics.positiveCount).toBe(2);
    expect(metrics.neutralCount).toBe(1);
    expect(metrics.negativeCount).toBe(1);
    expect(metrics.positivePercent).toBe(50);
    expect(metrics.distribution[5]).toBe(1);
    expect(metrics.distribution[4]).toBe(1);
    expect(metrics.distribution[3]).toBe(1);
    expect(metrics.distribution[1]).toBe(1);
    expect(metrics.byBranch).toHaveLength(2);
    expect(metrics.byCashier).toHaveLength(2);
  });

  it('validates public due payment amounts against current due', () => {
    expect(() => validatePublicDuePaymentAmount(5000, 10000)).not.toThrow();
    expect(() => validatePublicDuePaymentAmount(10000, 10000)).not.toThrow();
    expect(() => validatePublicDuePaymentAmount(0, 10000)).toThrow();
    expect(() => validatePublicDuePaymentAmount(5000, 0)).toThrow();
    expect(() => validatePublicDuePaymentAmount(15000, 10000)).toThrow();
  });
});
