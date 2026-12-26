import { describe, expect, it } from 'vitest';
import {
  CommissionBasis,
  computeAdvanceRecovery,
  computeCommissionAmount,
  computePayableDaysForMonth,
  computePayslipTotals,
  computeProratedSalary,
} from './hr.js';

describe('HR & Payroll pure calculations', () => {
  it('computes mid-month joiner, half-day, and unpaid absence proration accurately', () => {
    // April has 30 days; joined on April 16 -> 15 eligible days; 1 absent + 1 half-day = 13.5 payable days
    const days = computePayableDaysForMonth({
      year: 2026,
      month: 4,
      joinedAt: new Date('2026-04-16T00:00:00Z'),
      absentDays: 1,
      halfDays: 1,
      unpaidLeaveDays: 0,
    });

    expect(days.totalDaysInMonth).toBe(30);
    expect(days.eligibleDays).toBe(15);
    expect(days.payableDays).toBe(13.5);

    const prorated = computeProratedSalary({
      baseSalaryPaisa: 2_000_000, // 20,000 BDT
      allowancesPaisa: 1_000_000, // 10,000 BDT -> 30,000 BDT full
      totalDaysInMonth: days.totalDaysInMonth,
      payableDays: days.payableDays,
    });

    expect(prorated.fullGrossSalaryPaisa).toBe(3_000_000);
    expect(prorated.proratedGrossPaisa).toBe(1_350_000); // 13.5 / 30 * 30,000 = 13,500 BDT
    expect(prorated.proratedBasePaisa + prorated.proratedAllowancesPaisa).toBe(
      prorated.proratedGrossPaisa,
    );
    expect(prorated.prorationDeductionPaisa).toBe(1_650_000);
  });

  it('recovers salary advances FIFO respecting monthly caps and never making net pay negative', () => {
    const res1 = computeAdvanceRecovery({
      advances: [
        { id: 'adv-1', remainingPaisa: 500_000, monthlyDeductionPaisa: 200_000 },
        { id: 'adv-2', remainingPaisa: 300_000, monthlyDeductionPaisa: null },
      ],
      maxRecoverablePaisa: 400_000,
    });

    expect(res1.totalRecoveredPaisa).toBe(400_000);
    expect(res1.allocations).toEqual([
      { advanceId: 'adv-1', amountPaisa: 200_000 },
      { advanceId: 'adv-2', amountPaisa: 200_000 },
    ]);

    // Low earnings guard: net pay stays >= 0
    const payslip = computePayslipTotals({
      proratedGrossPaisa: 300_000,
      taxDeductionPaisa: 50_000,
      advances: [{ id: 'adv-1', remainingPaisa: 500_000, monthlyDeductionPaisa: 400_000 }],
    });
    expect(payslip.advanceRecoveryPaisa).toBe(250_000);
    expect(payslip.netPayPaisa).toBe(0);
  });

  it('calculates sales revenue and gross profit commissions with threshold and cap', () => {
    // Revenue below threshold -> 0
    expect(
      computeCommissionAmount({
        basis: CommissionBasis.SALES_REVENUE,
        salesRevenuePaisa: 900_000,
        grossProfitPaisa: 200_000,
        ratePercent: 2,
        minThresholdPaisa: 1_000_000,
      }),
    ).toBe(0);

    // Revenue above threshold -> 2% of 2,500,000 = 50,000
    expect(
      computeCommissionAmount({
        basis: CommissionBasis.SALES_REVENUE,
        salesRevenuePaisa: 2_500_000,
        grossProfitPaisa: 500_000,
        ratePercent: 2,
        minThresholdPaisa: 1_000_000,
      }),
    ).toBe(50_000);

    // Gross profit excess-only with cap
    expect(
      computeCommissionAmount({
        basis: CommissionBasis.GROSS_PROFIT,
        salesRevenuePaisa: 5_000_000,
        grossProfitPaisa: 1_500_000,
        ratePercent: 10,
        minThresholdPaisa: 500_000,
        applyOnExcessOnly: true,
        maxCapPaisa: 80_000,
      }),
    ).toBe(80_000);

    // Negative gross profit -> 0 commission
    expect(
      computeCommissionAmount({
        basis: CommissionBasis.GROSS_PROFIT,
        salesRevenuePaisa: 100_000,
        grossProfitPaisa: -20_000,
        ratePercent: 5,
      }),
    ).toBe(0);
  });
});
