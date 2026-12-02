import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { CustomersPage } from './CustomersPage';
import { CustomerDetailPage } from './CustomerDetailPage';
import { CustomerAgingPage } from './CustomerAgingPage';
import { customersApi } from '@/lib/endpoints';
import type { Customer } from '@/lib/types';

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
        vatRatePercent: 0,
        allowNegativeStock: false,
      },
      branches: [{ id: 'b-1', name: 'Main Branch', code: 'MAIN', isMain: true }],
      activeBranchId: 'b-1',
      hasPermission: (p: Permission) => permissions.includes(p),
      hasAnyPermission: (ps: readonly Permission[]) => ps.some((p) => permissions.includes(p)),
    };
  },
}));

const sampleCustomer: Customer = {
  id: 'cust-1111-1111-4111-8111-111111111111',
  tenant_id: 't-1',
  name: 'Rahim Traders',
  phone: '01700000001',
  email: 'rahim@traders.test',
  address: 'Dhaka',
  notes: null,
  credit_limit_paisa: 100000,
  opening_due_paisa: 0,
  current_due_paisa: 25000,
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
};

function renderRoute(path: string, routePath: string, element: React.ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={routePath} element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Customers & Dues UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('lists customers and validates overpayment unless isAdvance is toggled', async () => {
    vi.spyOn(customersApi, 'list').mockResolvedValue({
      data: [sampleCustomer],
      meta: { total: 1, page: 1, limit: 20, hasMore: false },
    });
    const collectSpy = vi.spyOn(customersApi, 'collectPayment').mockResolvedValue({
      payment: {
        id: 'cp-1',
        tenant_id: 't-1',
        customer_id: sampleCustomer.id,
        branch_id: 'b-1',
        receipt_number: 'RCPT-101',
        amount_paisa: 30000,
        payment_method: 'CASH',
        payment_date: '2026-01-03T00:00:00Z',
        is_advance: true,
        reference_number: null,
        notes: null,
        created_at: '2026-01-03T00:00:00Z',
      },
      ledgerEntry: {
        id: 'cl-1',
        tenant_id: 't-1',
        customer_id: sampleCustomer.id,
        branch_id: 'b-1',
        type: 'PAYMENT',
        amount_paisa: -30000,
        balance_after_paisa: -5000,
        reference_type: 'CUSTOMER_PAYMENT',
        reference_id: 'cp-1',
        parent_entry_id: null,
        notes: null,
        created_by: 'u-1',
        created_at: '2026-01-03T00:00:00Z',
      },
      customer: { ...sampleCustomer, current_due_paisa: -5000 },
    });

    renderRoute('/customers', '/customers', <CustomersPage />);

    expect(await screen.findByText('Rahim Traders')).toBeInTheDocument();
    expect(screen.getByText('৳250.00')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Collect/i }));

    const amountInput = await screen.findByLabelText('Amount');
    await user.clear(amountInput);
    await user.type(amountInput, '300');

    expect(await screen.findByText(/exceeds outstanding due/i)).toBeInTheDocument();
    const submitBtn = screen.getByRole('button', { name: /Collect Payment/i });
    expect(submitBtn).toBeDisabled();

    await user.click(screen.getByRole('switch', { name: /Allow Advance Credit/i }));
    expect(submitBtn).toBeEnabled();

    await user.click(submitBtn);
    await waitFor(() => {
      expect(collectSpy).toHaveBeenCalledWith(
        sampleCustomer.id,
        expect.objectContaining({
          amountPaisa: 30000,
          isAdvance: true,
        }),
      );
    });
  });

  it('shows customer profile with ledger, aging breakdown, and downloads statement PDF', async () => {
    vi.spyOn(customersApi, 'getById').mockResolvedValue(sampleCustomer);
    vi.spyOn(customersApi, 'getCustomerAging').mockResolvedValue({
      customer: sampleCustomer,
      asOfDate: '2026-01-05T00:00:00Z',
      aging: {
        days0To30Paisa: 15000,
        days31To60Paisa: 10000,
        days61PlusPaisa: 0,
        totalDuePaisa: 25000,
        advanceCreditPaisa: 0,
        netBalancePaisa: 25000,
      },
    });
    vi.spyOn(customersApi, 'getLedger').mockResolvedValue({
      data: [
        {
          id: 'le-1',
          tenant_id: 't-1',
          customer_id: sampleCustomer.id,
          branch_id: 'b-1',
          type: 'SALE_DUE',
          amount_paisa: 25000,
          balance_after_paisa: 25000,
          reference_type: 'SALE',
          reference_id: 'sale-1',
          parent_entry_id: null,
          notes: 'Invoice MAIN-000001',
          created_by: 'u-1',
          created_at: '2026-01-02T00:00:00Z',
        },
      ],
      meta: { total: 1, page: 1, limit: 20, hasMore: false },
    });
    vi.spyOn(customersApi, 'listPayments').mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 15, hasMore: false },
    });
    vi.spyOn(customersApi, 'getStatement').mockResolvedValue({
      tenant: { name: 'Demo Mart', currency: 'BDT' },
      customer: {
        id: sampleCustomer.id,
        name: sampleCustomer.name,
        phone: sampleCustomer.phone,
        email: sampleCustomer.email,
        address: sampleCustomer.address,
        creditLimitPaisa: sampleCustomer.credit_limit_paisa,
        currentDuePaisa: sampleCustomer.current_due_paisa,
      },
      period: { startDate: null, endDate: null },
      summary: {
        openingBalancePaisa: 0,
        totalChargesPaisa: 25000,
        totalCreditsPaisa: 0,
        closingBalancePaisa: 25000,
      },
      aging: {
        days0To30Paisa: 15000,
        days31To60Paisa: 10000,
        days61PlusPaisa: 0,
        totalDuePaisa: 25000,
        advanceCreditPaisa: 0,
        netBalancePaisa: 25000,
      },
      entries: [],
      generatedAt: '2026-01-05T00:00:00Z',
    });

    const pdfSpy = vi.spyOn(customersApi, 'downloadStatementPdf').mockResolvedValue({
      blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      filename: 'customer-statement-rahim.pdf',
    });
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-pdf');
    URL.revokeObjectURL = vi.fn();

    renderRoute(`/customers/${sampleCustomer.id}`, '/customers/:id', <CustomerDetailPage />);

    expect(await screen.findByText('Invoice MAIN-000001')).toBeInTheDocument();
    expect(screen.getByText('৳150.00')).toBeInTheDocument();
    expect(screen.getByText('৳100.00')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Statement PDF/i }));

    await waitFor(() => {
      expect(pdfSpy).toHaveBeenCalledWith(sampleCustomer.id, {
        startDate: undefined,
        endDate: undefined,
      });
    });

    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it('renders shop-wide due aging breakdown', async () => {
    vi.spyOn(customersApi, 'getShopAging').mockResolvedValue({
      asOfDate: '2026-01-05T00:00:00Z',
      customerCount: 1,
      totalDuePaisa: 40000,
      totalDays0To30Paisa: 15000,
      totalDays31To60Paisa: 10000,
      totalDays61PlusPaisa: 15000,
      totalAdvanceCreditPaisa: 0,
      customers: [
        {
          customerId: sampleCustomer.id,
          name: sampleCustomer.name,
          phone: sampleCustomer.phone,
          creditLimitPaisa: 100000,
          currentDuePaisa: 40000,
          aging: {
            days0To30Paisa: 15000,
            days31To60Paisa: 10000,
            days61PlusPaisa: 15000,
            totalDuePaisa: 40000,
            advanceCreditPaisa: 0,
            netBalancePaisa: 40000,
          },
        },
      ],
    });

    renderRoute('/customers/aging', '/customers/aging', <CustomerAgingPage />);

    expect(await screen.findByText('Customer Due Aging')).toBeInTheDocument();
    expect(await screen.findByText('Rahim Traders')).toBeInTheDocument();
    expect(screen.getAllByText('৳400.00').length).toBeGreaterThanOrEqual(1);
  });
});
