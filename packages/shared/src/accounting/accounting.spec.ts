import { describe, it, expect } from 'vitest';
import {
  ChartAccountType,
  NormalBalance,
  computeTrialBalance,
  parseBankStatementCsv,
  validateBalancedJournalLines,
} from './accounting.js';

describe('Double-Entry Accounting Pure Helpers', () => {
  it('validates balanced journal lines and rejects unbalanced or malformed lines', () => {
    const ok = validateBalancedJournalLines([
      { debitPaisa: 15000, creditPaisa: 0 },
      { debitPaisa: 0, creditPaisa: 12000 },
      { debitPaisa: 0, creditPaisa: 3000 },
    ]);
    expect(ok).toEqual({
      totalDebitPaisa: 15000,
      totalCreditPaisa: 15000,
      isBalanced: true,
    });

    expect(() =>
      validateBalancedJournalLines([
        { debitPaisa: 10000, creditPaisa: 0 },
        { debitPaisa: 0, creditPaisa: 9000 },
      ]),
    ).toThrow(/unbalanced/i);

    expect(() =>
      validateBalancedJournalLines([
        { debitPaisa: 1000, creditPaisa: 1000 },
        { debitPaisa: 0, creditPaisa: 1000 },
      ]),
    ).toThrow(/exactly one positive/i);
  });

  it('computes trial balance with matching closing debits and credits', () => {
    const tb = computeTrialBalance([
      {
        accountId: '1',
        code: '1010',
        name: 'Cash in Hand',
        type: ChartAccountType.ASSET,
        normalBalance: NormalBalance.DEBIT,
        debitPaisa: 50000,
        creditPaisa: 12000,
      },
      {
        accountId: '2',
        code: '4010',
        name: 'Sales Revenue',
        type: ChartAccountType.REVENUE,
        normalBalance: NormalBalance.CREDIT,
        debitPaisa: 0,
        creditPaisa: 50000,
      },
      {
        accountId: '3',
        code: '5100',
        name: 'Operating Expenses',
        type: ChartAccountType.EXPENSE,
        normalBalance: NormalBalance.DEBIT,
        debitPaisa: 12000,
        creditPaisa: 0,
      },
    ]);

    expect(tb.totalDebitsPaisa).toBe(62000);
    expect(tb.totalCreditsPaisa).toBe(62000);
    expect(tb.totalClosingDebitPaisa).toBe(50000);
    expect(tb.totalClosingCreditPaisa).toBe(50000);
    expect(tb.isBalanced).toBe(true);
  });

  it('parses CSV bank statements with debit/credit columns or signed amount column', () => {
    const csv = [
      'Date,Description,Reference,Debit,Credit,Balance',
      '2026-12-01,"POS Settlement, Batch #12",REF-001,0,1500.50,1500.50',
      '2026-12-02,Monthly Bank Charge,CHG-01,25.00,0,1475.50',
    ].join('\n');

    const lines = parseBankStatementCsv(csv);
    expect(lines).toHaveLength(2);
    expect(lines[0].creditPaisa).toBe(150050);
    expect(lines[0].debitPaisa).toBe(0);
    expect(lines[0].description).toBe('POS Settlement, Batch #12');
    expect(lines[1].debitPaisa).toBe(2500);
    expect(lines[1].balancePaisa).toBe(147550);

    const signedCsv = [
      'Transaction Date,Particulars,Amount',
      '2026-12-05,Deposit,250.00',
      '2026-12-06,Fee,-10.25',
    ].join('\n');
    const signedLines = parseBankStatementCsv(signedCsv);
    expect(signedLines[0].creditPaisa).toBe(25000);
    expect(signedLines[1].debitPaisa).toBe(1025);
  });
});
