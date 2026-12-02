import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { SalesHistoryPage } from './SalesHistoryPage';
import { SaleDetailPage } from './SaleDetailPage';
import { ShiftsPage } from '../shifts/ShiftsPage';
import { branchesApi, salesApi } from '@/lib/endpoints';
import type { SaleDetail, SaleListItem, ShiftSummary, ShiftZReport } from '@/lib/types';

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

const sampleSaleListItem: SaleListItem = {
  id: 'sale-1111-1111-4111-8111-111111111111',
  tenant_id: 't-1',
  branch_id: 'b-1',
  customer_id: null,
  cashier_id: 'u-1',
  shift_id: 'shift-1',
  invoice_number: 'MAIN-000042',
  status: 'COMPLETED',
  subtotal_paisa: 50000,
  discount_paisa: 0,
  vat_paisa: 0,
  total_paisa: 50000,
  paid_paisa: 50000,
  due_paisa: 0,
  change_paisa: 0,
  notes: null,
  created_at: '2026-01-04T10:00:00Z',
  branch: { id: 'b-1', name: 'Main Branch', code: 'MAIN' },
  customer: null,
  cashier: { id: 'u-1', name: 'Owner' },
  payments: [],
};

const sampleSaleDetail: SaleDetail = {
  ...sampleSaleListItem,
  idempotency_key: null,
  line_discount_paisa: 0,
  order_discount_paisa: 0,
  updated_at: '2026-01-04T10:00:00Z',
  branch: { id: 'b-1', name: 'Main Branch', code: 'MAIN', address: null, phone: null },
  customer: null,
  cashier: { id: 'u-1', name: 'Owner', email: 'owner@demo.test', role: Role.OWNER },
  items: [
    {
      id: 'si-1',
      sale_id: sampleSaleListItem.id,
      product_id: 'p-1',
      variant_id: null,
      product_name: 'Basmati Rice 5kg',
      sku: 'RICE-5KG',
      quantity: 2,
      unit_price_paisa: 25000,
      unit_cost_paisa: 20000,
      gross_paisa: 50000,
      discount_paisa: 0,
      vat_rate_percent: 0,
      vat_paisa: 0,
      total_paisa: 50000,
      returned_quantity: 0,
    },
  ],
  payments: [
    {
      id: 'sp-1',
      sale_id: sampleSaleListItem.id,
      method: 'CASH',
      amount_paisa: 50000,
      reference_number: null,
      created_at: '2026-01-04T10:00:00Z',
    },
  ],
  returns: [],
};

const sampleOpenShift: ShiftSummary = {
  id: 'shift-1',
  branch_id: 'b-1',
  cashier_id: 'u-1',
  status: 'OPEN',
  opening_float_paisa: 100000,
  opened_at: '2026-01-04T08:00:00Z',
  closed_at: null,
  notes: null,
  branch: { id: 'b-1', name: 'Main Branch', code: 'MAIN' },
  cashier: { id: 'u-1', name: 'Owner', role: Role.OWNER },
};

const sampleZReport: ShiftZReport = {
  shift: sampleOpenShift,
  salesCount: 3,
  voidedCount: 0,
  grossSalesPaisa: 50000,
  totalDiscountsPaisa: 0,
  totalVatPaisa: 0,
  netSalesPaisa: 50000,
  totalReturnsPaisa: 0,
  cashRefundsPaisa: 0,
  paymentBreakdown: { CASH: 50000, CARD: 0, MOBILE_MONEY: 0, BANK_TRANSFER: 0, DUE: 0 },
  openingFloatPaisa: 100000,
  cashInPaisa: 0,
  cashOutPaisa: 0,
  expectedCashPaisa: 150000,
  cashMovements: [],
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

describe('Sales History, Returns, Void & Shifts UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders sales history list with invoice status and totals', async () => {
    vi.spyOn(branchesApi, 'list').mockResolvedValue([
      {
        id: 'b-1',
        tenant_id: 't-1',
        name: 'Main Branch',
        code: 'MAIN',
        is_main: true,
        address: null,
        phone: null,
        created_at: '',
        updated_at: '',
      },
    ]);
    vi.spyOn(salesApi, 'listSales').mockResolvedValue({
      data: [sampleSaleListItem],
      meta: { total: 1, page: 1, limit: 20, hasMore: false },
    });

    renderRoute('/sales', '/sales', <SalesHistoryPage />);

    expect(await screen.findByText('MAIN-000042')).toBeInTheDocument();
    expect(screen.getByText('৳500.00')).toBeInTheDocument();
  });

  it('processes partial return and voids sale with Manager PIN on SaleDetailPage', async () => {
    vi.spyOn(salesApi, 'getSale').mockResolvedValue(sampleSaleDetail);
    const returnSpy = vi.spyOn(salesApi, 'createReturn').mockResolvedValue({
      id: 'ret-1',
      sale_id: sampleSaleDetail.id,
      branch_id: 'b-1',
      return_number: 'SRET-101',
      total_paisa: 25000,
      due_reversed_paisa: 0,
      cash_refund_paisa: 25000,
      refund_method: 'AUTO',
      reason: 'Damaged bag',
      created_at: '2026-01-04T11:00:00Z',
    });
    const voidSpy = vi.spyOn(salesApi, 'voidSale').mockResolvedValue({
      ...sampleSaleDetail,
      status: 'VOIDED',
    });

    renderRoute(`/sales/${sampleSaleDetail.id}`, '/sales/:id', <SaleDetailPage />);

    expect(await screen.findByText('Invoice MAIN-000042')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Return Items/i }));

    const qtyInput = await screen.findByLabelText('Return quantity for Basmati Rice 5kg');
    await user.clear(qtyInput);
    await user.type(qtyInput, '1');
    await user.type(screen.getByLabelText(/Return Reason/i), 'Damaged bag');
    await user.click(screen.getByRole('button', { name: /Confirm Return/i }));

    await waitFor(() => {
      expect(returnSpy).toHaveBeenCalledWith(
        sampleSaleDetail.id,
        expect.objectContaining({
          reason: 'Damaged bag',
          refundMethod: 'AUTO',
          items: [{ saleItemId: 'si-1', quantity: 1 }],
        }),
      );
    });

    await user.click(screen.getByRole('button', { name: /Void Invoice/i }));
    await user.type(await screen.findByLabelText(/Void Reason/i), 'Duplicate entry');
    await user.type(screen.getByLabelText(/Manager PIN/i), '9876');
    await user.click(screen.getByRole('button', { name: /Approve & Void/i }));

    await waitFor(() => {
      expect(voidSpy).toHaveBeenCalledWith(sampleSaleDetail.id, {
        reason: 'Duplicate entry',
        managerPin: '9876',
      });
    });
  });

  it('closes open shift with cash count variance preview and displays Z report', async () => {
    vi.spyOn(branchesApi, 'list').mockResolvedValue([
      {
        id: 'b-1',
        tenant_id: 't-1',
        name: 'Main Branch',
        code: 'MAIN',
        is_main: true,
        address: null,
        phone: null,
        created_at: '',
        updated_at: '',
      },
    ]);
    vi.spyOn(salesApi, 'getCurrentShift').mockResolvedValue(sampleOpenShift);
    vi.spyOn(salesApi, 'listShifts').mockResolvedValue({
      data: [sampleOpenShift],
      meta: { total: 1, page: 1, limit: 20, hasMore: false },
    });
    vi.spyOn(salesApi, 'getShiftZReport').mockResolvedValue(sampleZReport);

    const closedShift: ShiftSummary = {
      ...sampleOpenShift,
      status: 'CLOSED',
      expected_cash_paisa: 150000,
      counted_cash_paisa: 148000,
      variance_paisa: -2000,
      closed_at: '2026-01-04T20:00:00Z',
    };

    const closeSpy = vi.spyOn(salesApi, 'closeShift').mockResolvedValue({
      shift: closedShift,
      zReport: { ...sampleZReport, shift: closedShift },
    });

    renderRoute('/shifts', '/shifts', <ShiftsPage />);

    expect(await screen.findByText('OPEN SHIFT')).toBeInTheDocument();
    expect(await screen.findByText('৳1,500.00')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Close Shift/i }));

    const countedInput = await screen.findByLabelText(/Counted Cash/i);
    await user.clear(countedInput);
    await user.type(countedInput, '1480');

    expect(await screen.findByText('৳-20.00')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Close Shift & Generate Z Report/i }));

    await waitFor(() => {
      expect(closeSpy).toHaveBeenCalledWith('shift-1', {
        countedCashPaisa: 148000,
        notes: undefined,
      });
    });

    expect(await screen.findByText('Shift Z Report')).toBeInTheDocument();
  });
});
