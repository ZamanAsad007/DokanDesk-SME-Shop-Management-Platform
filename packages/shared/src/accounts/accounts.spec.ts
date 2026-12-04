import { describe, it, expect } from 'vitest';
import {
  computeSimplePnl,
  mapPaymentMethodToAccountType,
  MoneyAccountType,
  transferMoneyAccountsSchema,
} from './accounts.js';

describe('Accounts Shared Helpers & Schemas', () => {
  it('computes Simple P&L cleanly in integer paisa', () => {
    const pnl = computeSimplePnl({
      grossSalesPaisa: 150000,
      saleReturnsPaisa: 10000,
      vatCollectedPaisa: 7000,
      cogsPaisa: 80000,
      expensesPaisa: 25000,
    });

    expect(pnl.netRevenuePaisa).toBe(140000);
    expect(pnl.grossProfitPaisa).toBe(60000);
    expect(pnl.netProfitPaisa).toBe(35000);
    expect(pnl.grossMarginPercent).toBe(42.86);
    expect(pnl.netMarginPercent).toBe(25);
  });

  it('handles zero net revenue without division by zero', () => {
    const pnl = computeSimplePnl({
      grossSalesPaisa: 0,
      saleReturnsPaisa: 0,
      vatCollectedPaisa: 0,
      cogsPaisa: 0,
      expensesPaisa: 5000,
    });

    expect(pnl.netProfitPaisa).toBe(-5000);
    expect(pnl.grossMarginPercent).toBe(0);
    expect(pnl.netMarginPercent).toBe(0);
  });

  it('rejects non-integer paisa inputs', () => {
    expect(() =>
      computeSimplePnl({
        grossSalesPaisa: 100.5,
        saleReturnsPaisa: 0,
        vatCollectedPaisa: 0,
        cogsPaisa: 0,
        expensesPaisa: 0,
      }),
    ).toThrow();
  });

  it('maps payment methods to account types', () => {
    expect(mapPaymentMethodToAccountType('CASH')).toBe(MoneyAccountType.CASH);
    expect(mapPaymentMethodToAccountType('MOBILE_MONEY')).toBe(MoneyAccountType.MOBILE_MONEY);
    expect(mapPaymentMethodToAccountType('CARD')).toBe(MoneyAccountType.BANK);
    expect(mapPaymentMethodToAccountType('BANK_TRANSFER')).toBe(MoneyAccountType.BANK);
  });

  it('rejects transfers between identical accounts', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const res = transferMoneyAccountsSchema.safeParse({
      fromAccountId: id,
      toAccountId: id,
      amountPaisa: 5000,
    });
    expect(res.success).toBe(false);
  });
});
