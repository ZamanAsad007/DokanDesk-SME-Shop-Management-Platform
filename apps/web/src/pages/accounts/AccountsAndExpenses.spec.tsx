import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  ExpenseStatus,
  MoneyAccountType,
  Permission,
  Role,
  getRolePermissions,
} from '@dokandesk/shared';
import { ExpensesPage } from './ExpensesPage';
import { AccountsPage } from './AccountsPage';
import { CashBookPage } from './CashBookPage';
import { accountsApi, branchesApi } from '@/lib/endpoints';
import type {
  CashBookResponse,
  DayBookResponse,
  Expense,
  ExpenseCategory,
  MoneyAccount,
  SimplePnlResponse,
} from '@/lib/types';

if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
}
if (!Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = () => {};
}
if (!Element.prototype.releasePointerCapture) {
  Element.prototype.releasePointerCapture = () => {};
}
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => {
    const permissions = getRolePermissions(Role.OWNER);
    return {
      user: { id: 'u-1', email: 'owner@demo.test', name: 'Owner', role: Role.OWNER, permissions },
      tenant: {
        id: 't-1',
        name: 'Demo Mart',
        slug: 'demo-mart',
        currency: 'BDT',
        vatRatePercent: 5,
        allowNegativeStock: false,
      },
      branches: [{ id: 'b-1', name: 'Main Branch', code: 'MAIN', isMain: true }],
      activeBranchId: 'b-1',
      hasPermission: (p: Permission) => permissions.includes(p),
      hasAnyPermission: (ps: readonly Permission[]) => ps.some((p) => permissions.includes(p)),
    };
  },
}));

const cashAccount: MoneyAccount = {
  id: 'acc-cash',
  tenant_id: 't-1',
  branch_id: null,
  name: 'Cash in Hand',
  type: MoneyAccountType.CASH,
  provider: 'Cash',
  account_number: null,
  opening_balance_paisa: 100000,
  current_balance_paisa: 150000,
  is_default: true,
  is_active: true,
  created_by: 'u-1',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

const bankAccount: MoneyAccount = {
  ...cashAccount,
  id: 'acc-bank',
  name: 'City Bank',
  type: MoneyAccountType.BANK,
  provider: 'City Bank',
  current_balance_paisa: 300000,
};

const sampleCategory: ExpenseCategory = {
  id: 'cat-rent',
  tenant_id: 't-1',
  name: 'Shop Rent',
  description: null,
  is_active: true,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  _count: { expenses: 1 },
};

const sampleExpense: Expense = {
  id: 'exp-1',
  tenant_id: 't-1',
  branch_id: 'b-1',
  category_id: 'cat-rent',
  money_account_id: 'acc-cash',
  expense_number: 'EXP-1001',
  title: 'December Rent',
  amount_paisa: 50000,
  expense_date: '2026-12-05T10:00:00Z',
  vendor_name: 'Landlord',
  reference_number: 'R-99',
  notes: null,
  status: ExpenseStatus.POSTED,
  voided_at: null,
  void_reason: null,
  created_at: '2026-12-05T10:00:00Z',
  category: { id: 'cat-rent', name: 'Shop Rent' },
  money_account: { id: 'acc-cash', name: 'Cash in Hand', type: MoneyAccountType.CASH },
  attachments: [],
};

function renderPage(ui: React.ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Accounts, Expenses & Cash Book UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('lists and records expenses in integer paisa on ExpensesPage', async () => {
    vi.spyOn(branchesApi, 'list').mockResolvedValue([]);
    vi.spyOn(accountsApi, 'listExpenseCategories').mockResolvedValue([sampleCategory]);
    vi.spyOn(accountsApi, 'listMoneyAccounts').mockResolvedValue({
      accounts: [cashAccount],
      summary: {
        cashTotalPaisa: 150000,
        bankTotalPaisa: 0,
        mobileMoneyTotalPaisa: 0,
        totalBalancePaisa: 150000,
      },
    });
    vi.spyOn(accountsApi, 'listExpenses').mockResolvedValue({
      data: [sampleExpense],
      meta: { total: 1, page: 1, limit: 20, postedTotalPaisa: 50000 },
    });
    const createSpy = vi.spyOn(accountsApi, 'createExpense').mockResolvedValue({
      ...sampleExpense,
      id: 'exp-2',
      expense_number: 'EXP-1002',
      title: 'Electricity Bill',
      amount_paisa: 12550,
    });

    renderPage(<ExpensesPage />);

    expect(await screen.findByText('December Rent')).toBeInTheDocument();
    expect(screen.getAllByText('৳500.00').length).toBeGreaterThan(0);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Record Expense/i }));
    await user.type(await screen.findByLabelText(/Expense Title/i), 'Electricity Bill');
    await user.type(screen.getByLabelText(/Amount \(BDT\)/i), '125.50');
    await user.click(screen.getByRole('button', { name: /Save Expense/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          categoryId: 'cat-rent',
          moneyAccountId: 'acc-cash',
          title: 'Electricity Bill',
          amountPaisa: 12550,
        }),
      );
    });
  });

  it('displays accounts summary and submits atomic transfer on AccountsPage', async () => {
    vi.spyOn(branchesApi, 'list').mockResolvedValue([]);
    vi.spyOn(accountsApi, 'listMoneyAccounts').mockResolvedValue({
      accounts: [cashAccount, bankAccount],
      summary: {
        cashTotalPaisa: 150000,
        bankTotalPaisa: 300000,
        mobileMoneyTotalPaisa: 0,
        totalBalancePaisa: 450000,
      },
    });
    const transferSpy = vi
      .spyOn(accountsApi, 'transferBetweenAccounts')
      .mockResolvedValue({} as never);

    renderPage(<AccountsPage />);

    expect(await screen.findByText('৳4,500.00')).toBeInTheDocument();
    expect(screen.getAllByText('City Bank').length).toBeGreaterThan(0);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Transfer Funds/i }));
    await user.type(await screen.findByLabelText(/Amount \(BDT\)/i), '250');
    await user.click(screen.getByRole('button', { name: /Confirm Transfer/i }));

    await waitFor(() => {
      expect(transferSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          fromAccountId: 'acc-cash',
          toAccountId: 'acc-bank',
          amountPaisa: 25000,
        }),
      );
    });
  });

  it('renders Cash Book, Day Book, and Simple P&L tabs on CashBookPage', async () => {
    vi.spyOn(branchesApi, 'list').mockResolvedValue([]);
    vi.spyOn(accountsApi, 'listMoneyAccounts').mockResolvedValue({
      accounts: [cashAccount],
      summary: {
        cashTotalPaisa: 150000,
        bankTotalPaisa: 0,
        mobileMoneyTotalPaisa: 0,
        totalBalancePaisa: 150000,
      },
    });
    const cashBookRes: CashBookResponse = {
      accounts: [{ id: 'acc-cash', name: 'Cash in Hand', type: MoneyAccountType.CASH, current_balance_paisa: 150000 }],
      summary: {
        openingBalancePaisa: 100000,
        totalInflowPaisa: 80000,
        totalOutflowPaisa: 30000,
        netChangePaisa: 50000,
        closingBalancePaisa: 150000,
      },
      entries: [
        {
          id: 'tx-1',
          tenant_id: 't-1',
          account_id: 'acc-cash',
          branch_id: 'b-1',
          type: AccountTransactionType.SALE_RECEIPT,
          direction: AccountTransactionDirection.INFLOW,
          amount_paisa: 80000,
          signed_amount_paisa: 80000,
          balance_after_paisa: 180000,
          reference_type: 'SALE',
          reference_id: 'sale-1',
          parent_entry_id: null,
          notes: 'Invoice MAIN-0001',
          occurred_at: '2026-12-05T09:00:00Z',
          created_by: 'u-1',
          created_at: '2026-12-05T09:00:00Z',
          account: { id: 'acc-cash', name: 'Cash in Hand', type: MoneyAccountType.CASH },
        },
      ],
      meta: { total: 1, page: 1, limit: 20 },
    };
    const dayBookRes: DayBookResponse = {
      date: '2026-12-05',
      branchId: null,
      sales: { count: 4, subtotalPaisa: 80000, discountPaisa: 0, vatPaisa: 0, totalPaisa: 80000, paidPaisa: 80000, duePaisa: 0 },
      saleReturns: { count: 0, totalPaisa: 0, cashRefundPaisa: 0, dueReversedPaisa: 0 },
      customerCollections: { count: 1, totalPaisa: 15000 },
      purchases: { count: 0, totalPaisa: 0, paidPaisa: 0 },
      supplierPayments: { count: 0, totalPaisa: 0 },
      expenses: { count: 1, totalPaisa: 10000 },
      cashFlow: { totalInflowsPaisa: 95000, totalOutflowsPaisa: 10000, netCashFlowPaisa: 85000 },
      transactions: [],
    };
    const pnlRes: SimplePnlResponse = {
      period: { startDate: null, endDate: null, branchId: null },
      grossSalesPaisa: 100000,
      saleReturnsPaisa: 0,
      netRevenuePaisa: 100000,
      vatCollectedPaisa: 5000,
      cogsPaisa: 60000,
      grossProfitPaisa: 40000,
      grossMarginPercent: 40,
      expensesPaisa: 10000,
      netProfitPaisa: 30000,
      netMarginPercent: 30,
      expensesByCategory: [{ categoryId: 'cat-rent', categoryName: 'Shop Rent', totalPaisa: 10000 }],
    };

    vi.spyOn(accountsApi, 'getCashBook').mockResolvedValue(cashBookRes);
    vi.spyOn(accountsApi, 'getDayBook').mockResolvedValue(dayBookRes);
    vi.spyOn(accountsApi, 'getSimplePnl').mockResolvedValue(pnlRes);

    renderPage(<CashBookPage />);

    expect(await screen.findByText('Invoice MAIN-0001')).toBeInTheDocument();
    expect(screen.getByText('৳1,500.00')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: /Day Book/i }));
    expect(await screen.findByText('৳850.00')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Simple P&L/i }));
    expect(await screen.findByText('Shop Rent')).toBeInTheDocument();
    expect(screen.getByText('৳300.00')).toBeInTheDocument();
  });
});
