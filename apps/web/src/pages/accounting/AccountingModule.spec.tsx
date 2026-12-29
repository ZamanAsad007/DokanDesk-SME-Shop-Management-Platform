import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { ChartOfAccountsPage } from './ChartOfAccountsPage';
import { JournalEntriesPage } from './JournalEntriesPage';
import { FinancialStatementsPage } from './FinancialStatementsPage';
import { AccountingPeriodsPage } from './AccountingPeriodsPage';
import { BankReconciliationPage } from './BankReconciliationPage';
import { accountingApi, accountsApi, branchesApi } from '@/lib/endpoints';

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

const sampleCoa = [
  {
    id: 'coa-1',
    tenant_id: 't-1',
    code: '1010',
    name: 'Cash in Hand',
    type: 'ASSET' as const,
    normal_balance: 'DEBIT' as const,
    parent_id: null,
    system_key: 'CASH',
    description: 'Cash register',
    is_system: true,
    is_active: true,
    debitPaisa: 50000,
    creditPaisa: 10000,
    netBalancePaisa: 40000,
  },
  {
    id: 'coa-2',
    tenant_id: 't-1',
    code: '4010',
    name: 'Sales Revenue',
    type: 'REVENUE' as const,
    normal_balance: 'CREDIT' as const,
    parent_id: null,
    system_key: 'SALES_REVENUE',
    description: 'Sales',
    is_system: true,
    is_active: true,
    debitPaisa: 0,
    creditPaisa: 50000,
    netBalancePaisa: 50000,
  },
  {
    id: 'coa-3',
    tenant_id: 't-1',
    code: '5400',
    name: 'Bank Charges & Fees',
    type: 'EXPENSE' as const,
    normal_balance: 'DEBIT' as const,
    parent_id: null,
    system_key: 'BANK_CHARGES',
    description: 'Bank charges',
    is_system: true,
    is_active: true,
    debitPaisa: 10000,
    creditPaisa: 0,
    netBalancePaisa: 10000,
  },
];

function renderWithClient(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 28 Double-Entry Accounting Web Pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(branchesApi, 'list').mockResolvedValue([]);
    vi.spyOn(accountingApi, 'listChartOfAccounts').mockResolvedValue(sampleCoa);
  });

  it('renders Chart of Accounts and creates a custom account', async () => {
    const createSpy = vi
      .spyOn(accountingApi, 'createChartAccount')
      .mockResolvedValue({ ...sampleCoa[2], id: 'coa-4', code: '5150', name: 'Marketing' });

    const user = userEvent.setup();
    renderWithClient(<ChartOfAccountsPage />);

    expect(await screen.findByText('Cash in Hand')).toBeInTheDocument();
    expect(screen.getByText('Sales Revenue')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /New Account/i }));
    await user.type(screen.getByLabelText('Account Code'), '5150');
    await user.type(screen.getByLabelText('Account Name'), 'Marketing');
    await user.click(screen.getByRole('button', { name: /Create Account/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ code: '5150', name: 'Marketing' }),
      );
    });
  });

  it('renders Journal Entries and approves pending manual voucher', async () => {
    vi.spyOn(accountingApi, 'listJournalEntries').mockResolvedValue({
      data: [
        {
          id: 'je-1',
          tenant_id: 't-1',
          branch_id: null,
          period_id: null,
          entry_number: 'JE-000001',
          entry_date: '2026-12-10T00:00:00Z',
          source: 'MANUAL',
          status: 'PENDING_APPROVAL',
          reference_type: null,
          reference_id: null,
          description: 'Bank fee adjustment',
          total_debit_paisa: 10000,
          total_credit_paisa: 10000,
          reversed_entry_id: null,
          is_compensating: false,
          approved_by: null,
          approved_at: null,
          rejected_by: null,
          rejected_at: null,
          rejection_reason: null,
          posted_at: null,
          created_at: '2026-12-10T00:00:00Z',
          lines: [],
        },
      ],
      meta: { total: 1, page: 1, limit: 20 },
    });
    const approveSpy = vi
      .spyOn(accountingApi, 'approveJournalEntry')
      .mockResolvedValue({} as any);

    const user = userEvent.setup();
    renderWithClient(<JournalEntriesPage />);

    expect(await screen.findByText('JE-000001')).toBeInTheDocument();
    await user.click(screen.getByTitle('Approve & Post'));

    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('je-1');
    });
  });

  it('renders Financial Statements tabs including Trial Balance and Balance Sheet', async () => {
    vi.spyOn(accountingApi, 'getTrialBalance').mockResolvedValue({
      period: { startDate: null, asOfDate: '2026-12-29', branchId: null },
      rows: [
        {
          accountId: 'coa-1',
          code: '1010',
          name: 'Cash in Hand',
          type: 'ASSET',
          normalBalance: 'DEBIT',
          debitPaisa: 50000,
          creditPaisa: 0,
          netBalancePaisa: 50000,
          closingDebitPaisa: 50000,
          closingCreditPaisa: 0,
        },
      ],
      totalDebitsPaisa: 50000,
      totalCreditsPaisa: 50000,
      totalClosingDebitPaisa: 50000,
      totalClosingCreditPaisa: 50000,
      isBalanced: true,
    });
    vi.spyOn(accountingApi, 'getGeneralLedger').mockResolvedValue({
      account: null,
      openingBalancePaisa: 0,
      periodDebitPaisa: 0,
      periodCreditPaisa: 0,
      closingBalancePaisa: 0,
      entries: [],
      meta: { total: 0, page: 1, limit: 50 },
    });
    vi.spyOn(accountingApi, 'getProfitAndLoss').mockResolvedValue({
      period: { startDate: null, endDate: null, branchId: null },
      revenueAccounts: [],
      netRevenuePaisa: 50000,
      cogsAccounts: [],
      cogsPaisa: 20000,
      grossProfitPaisa: 30000,
      grossMarginPercent: 60,
      operatingExpenseAccounts: [],
      operatingExpensesPaisa: 5000,
      netProfitPaisa: 25000,
      netMarginPercent: 50,
    });
    vi.spyOn(accountingApi, 'getBalanceSheet').mockResolvedValue({
      asOfDate: '2026-12-29',
      branchId: null,
      assets: [{ accountId: 'coa-1', code: '1010', name: 'Cash in Hand', balancePaisa: 50000 }],
      totalAssetsPaisa: 50000,
      liabilities: [],
      totalLiabilitiesPaisa: 0,
      equity: [],
      currentNetIncomePaisa: 50000,
      totalEquityPaisa: 50000,
      totalLiabilitiesAndEquityPaisa: 50000,
      isBalanced: true,
    });
    vi.spyOn(accountingApi, 'getCashFlowSummary').mockResolvedValue({
      period: { startDate: null, endDate: null, branchId: null },
      openingCashPaisa: 0,
      totalInflowsPaisa: 50000,
      totalOutflowsPaisa: 0,
      operatingNetPaisa: 50000,
      financingAndOtherNetPaisa: 0,
      netCashChangePaisa: 50000,
      closingCashPaisa: 50000,
      breakdownBySource: [],
    });

    const user = userEvent.setup();
    renderWithClient(<FinancialStatementsPage />);

    expect(await screen.findByText(/Balanced \(Debits = Credits\)/i)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Balance Sheet/i }));
    expect(await screen.findByText(/Total Liabilities & Equity/i)).toBeInTheDocument();
  });

  it('renders Accounting Periods and closes an open month', async () => {
    vi.spyOn(accountingApi, 'listAccountingPeriods').mockResolvedValue([
      {
        id: 'per-1',
        tenant_id: 't-1',
        year: 2026,
        month: 11,
        name: '2026-11',
        start_date: '2026-11-01T00:00:00Z',
        end_date: '2026-11-30T23:59:59Z',
        status: 'OPEN',
        closed_by: null,
        closed_at: null,
        notes: null,
        _count: { journal_entries: 12 },
      },
    ]);
    const closeSpy = vi.spyOn(accountingApi, 'closeAccountingPeriod').mockResolvedValue({
      id: 'per-1',
      tenant_id: 't-1',
      year: 2026,
      month: 11,
      name: '2026-11',
      start_date: '2026-11-01T00:00:00Z',
      end_date: '2026-11-30T23:59:59Z',
      status: 'CLOSED',
      closed_by: 'u-1',
      closed_at: '2026-12-01T00:00:00Z',
      notes: null,
    });

    const user = userEvent.setup();
    renderWithClient(<AccountingPeriodsPage />);

    expect(await screen.findByText('2026-11')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Close Month/i }));
    await user.click(screen.getByRole('button', { name: /Confirm Close & Lock/i }));

    await waitFor(() => {
      expect(closeSpy).toHaveBeenCalledWith(
        expect.objectContaining({ year: 2026, month: 11 }),
      );
    });
  });

  it('renders Bank Reconciliation and triggers Auto-Match', async () => {
    vi.spyOn(accountsApi, 'listMoneyAccounts').mockResolvedValue({
      accounts: [],
      summary: { cashTotalPaisa: 0, bankTotalPaisa: 0, mobileMoneyTotalPaisa: 0, totalBalancePaisa: 0 },
    });
    vi.spyOn(accountingApi, 'listBankStatements').mockResolvedValue([
      {
        id: 'stmt-1',
        money_account_id: 'acc-bank',
        statement_name: 'Dec 2026 Bank',
        file_name: 'dec.csv',
        period_start: '2026-12-01T00:00:00Z',
        period_end: '2026-12-20T00:00:00Z',
        opening_balance_paisa: 0,
        closing_balance_paisa: 100000,
        total_lines: 1,
        matched_lines: 0,
        status: 'IMPORTED',
        created_at: '2026-12-20T00:00:00Z',
        money_account: {
          id: 'acc-bank',
          name: 'Bank Account',
          type: 'BANK' as any,
          current_balance_paisa: 100000,
        },
      },
    ]);
    vi.spyOn(accountingApi, 'getBankStatementDetail').mockResolvedValue({
      statement: {
        id: 'stmt-1',
        money_account_id: 'acc-bank',
        statement_name: 'Dec 2026 Bank',
        file_name: 'dec.csv',
        period_start: '2026-12-01T00:00:00Z',
        period_end: '2026-12-20T00:00:00Z',
        opening_balance_paisa: 0,
        closing_balance_paisa: 100000,
        total_lines: 1,
        matched_lines: 0,
        status: 'IMPORTED',
        created_at: '2026-12-20T00:00:00Z',
        money_account: {
          id: 'acc-bank',
          name: 'Bank Account',
          type: 'BANK' as any,
          current_balance_paisa: 100000,
        },
        lines: [
          {
            id: 'line-1',
            statement_id: 'stmt-1',
            line_number: 1,
            tx_date: '2026-12-05T00:00:00Z',
            description: 'POS Settlement',
            reference: 'REF-1',
            debit_paisa: 0,
            credit_paisa: 100000,
            balance_paisa: 100000,
            status: 'UNMATCHED',
            matched_account_tx_id: null,
            matched_journal_entry_id: null,
            notes: null,
          },
        ],
      },
      bookTransactions: [],
    });
    const autoSpy = vi
      .spyOn(accountingApi, 'autoMatchBankStatement')
      .mockResolvedValue({} as any);

    const user = userEvent.setup();
    renderWithClient(<BankReconciliationPage />);

    expect(await screen.findByText('Dec 2026 Bank')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reconcile' }));
    expect(await screen.findByText('POS Settlement')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Auto-Match/i }));

    await waitFor(() => {
      expect(autoSpy).toHaveBeenCalledWith('stmt-1');
    });
  });
});
