import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { CustomerGroupsPage } from './CustomerGroupsPage';
import { PriceListsPage } from './PriceListsPage';
import { QuotationsPage } from './QuotationsPage';
import { SalesOrderDetailPage } from './SalesOrderDetailPage';
import { b2bApi, catalogApi, customersApi } from '@/lib/endpoints';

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

function renderPage(ui: React.ReactNode, initialPath = '/', routePath = '/') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path={routePath} element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 23 B2B Pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('lists and creates customer groups', async () => {
    vi.spyOn(b2bApi, 'listCustomerGroups').mockResolvedValue({
      data: [
        {
          id: 'grp-1',
          tenant_id: 't-1',
          name: 'Wholesale',
          code: 'WHOLESALE',
          description: 'Bulk buyers',
          default_credit_terms_days: 15,
          is_default: false,
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          _count: { customers: 2, price_lists: 1 },
        },
      ],
      meta: { total: 1, page: 1, limit: 100, hasMore: false },
    });
    const createSpy = vi.spyOn(b2bApi, 'createCustomerGroup').mockResolvedValue({
      id: 'grp-2',
      tenant_id: 't-1',
      name: 'Dealer',
      code: 'DEALER',
      description: null,
      default_credit_terms_days: 30,
      is_default: false,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    });

    renderPage(<CustomerGroupsPage />);

    expect(await screen.findByText('Wholesale')).toBeInTheDocument();
    expect(screen.getByText('Net 15 days')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /New Customer Group/i }));
    await user.type(screen.getByLabelText(/Name/i), 'Dealer');
    await user.type(screen.getByLabelText(/Code/i), 'dealer');
    await user.click(screen.getByRole('button', { name: /Save Group/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Dealer', code: 'DEALER' }),
      );
    });
  });

  it('displays price lists and allows viewing tiered rules', async () => {
    vi.spyOn(b2bApi, 'listCustomerGroups').mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 100, hasMore: false },
    });
    vi.spyOn(b2bApi, 'listPriceLists').mockResolvedValue({
      data: [
        {
          id: 'pl-1',
          tenant_id: 't-1',
          customer_group_id: 'grp-1',
          name: 'Wholesale Tier 2026',
          description: null,
          priority: 10,
          valid_from: null,
          valid_to: null,
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          customer_group: { id: 'grp-1', name: 'Wholesale', code: 'WHOLESALE' },
          _count: { items: 1 },
        },
      ],
      meta: { total: 1, page: 1, limit: 100, hasMore: false },
    });
    vi.spyOn(b2bApi, 'getPriceList').mockResolvedValue({
      id: 'pl-1',
      tenant_id: 't-1',
      customer_group_id: 'grp-1',
      name: 'Wholesale Tier 2026',
      description: null,
      priority: 10,
      valid_from: null,
      valid_to: null,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      items: [
        {
          id: 'pli-1',
          price_list_id: 'pl-1',
          product_id: 'p-1',
          variant_id: null,
          min_qty: 10,
          unit_price_paisa: 85000,
          product: { id: 'p-1', name: 'Bulk Rice 50kg', sku: 'RICE-50', selling_price: 95000 },
        },
      ],
    });

    renderPage(<PriceListsPage />);
    expect(await screen.findByText('Wholesale Tier 2026')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByText('Wholesale Tier 2026'));
    expect(await screen.findByText('Bulk Rice 50kg')).toBeInTheDocument();
    expect(screen.getByText('10+')).toBeInTheDocument();
  });

  it('lists quotations and converts a sent quotation to a sales order', async () => {
    vi.spyOn(b2bApi, 'listQuotations').mockResolvedValue({
      data: [
        {
          id: 'q-1',
          tenant_id: 't-1',
          branch_id: 'b-1',
          customer_id: 'c-1',
          quote_number: 'QT-MAIN-000001',
          status: 'SENT',
          public_token: 'tok123',
          sent_at: '2026-01-01T00:00:00Z',
          valid_until: null,
          credit_terms_days: 15,
          subtotal_paisa: 850000,
          line_discount_paisa: 0,
          order_discount_paisa: 0,
          discount_paisa: 0,
          vat_paisa: 0,
          total_paisa: 850000,
          notes: null,
          terms_and_conditions: null,
          converted_order_id: null,
          created_at: '2026-01-01T00:00:00Z',
          customer: { id: 'c-1', name: 'Dhaka Wholesale', phone: '01700000000' },
        },
      ],
      meta: { total: 1, page: 1, limit: 20, hasMore: false },
    });
    vi.spyOn(customersApi, 'list').mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 100, hasMore: false },
    });
    vi.spyOn(catalogApi, 'listProducts').mockResolvedValue({
      products: [],
      meta: { total: 0, page: 1, limit: 100, hasMore: false },
    });
    const convertSpy = vi.spyOn(b2bApi, 'convertQuotation').mockResolvedValue({
      id: 'so-1',
      tenant_id: 't-1',
      branch_id: 'b-1',
      customer_id: 'c-1',
      quotation_id: 'q-1',
      order_number: 'SO-MAIN-000001',
      status: 'CONFIRMED',
      expected_delivery_date: null,
      credit_terms_days: 15,
      subtotal_paisa: 850000,
      discount_paisa: 0,
      vat_paisa: 0,
      total_paisa: 850000,
      notes: null,
      confirmed_at: '2026-01-01T00:00:00Z',
      cancelled_at: null,
      cancel_reason: null,
      created_at: '2026-01-01T00:00:00Z',
    });

    renderPage(<QuotationsPage />);
    expect(await screen.findByText('QT-MAIN-000001')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Convert/i }));
    await waitFor(() => {
      expect(convertSpy).toHaveBeenCalledWith('q-1', {});
    });
  });

  it('renders sales order detail with partial delivery progress and challan dispatch', async () => {
    vi.spyOn(b2bApi, 'getSalesOrder').mockResolvedValue({
      id: 'so-1',
      tenant_id: 't-1',
      branch_id: 'b-1',
      customer_id: 'c-1',
      quotation_id: null,
      order_number: 'SO-MAIN-000001',
      status: 'PARTIALLY_DELIVERED',
      expected_delivery_date: null,
      credit_terms_days: 30,
      subtotal_paisa: 850000,
      discount_paisa: 0,
      vat_paisa: 0,
      total_paisa: 850000,
      notes: null,
      confirmed_at: '2026-01-01T00:00:00Z',
      cancelled_at: null,
      cancel_reason: null,
      created_at: '2026-01-01T00:00:00Z',
      customer: { id: 'c-1', name: 'Dhaka Wholesale', phone: '01700000000', address: 'Dhaka' },
      items: [
        {
          id: 'soi-1',
          sales_order_id: 'so-1',
          product_id: 'p-1',
          variant_id: null,
          product_name: 'Bulk Rice 50kg',
          sku: 'RICE-50',
          ordered_quantity: 10,
          reserved_quantity: 6,
          delivered_quantity: 4,
          invoiced_quantity: 0,
          unit_price_paisa: 85000,
          unit_cost_paisa: 70000,
          gross_paisa: 850000,
          discount_paisa: 0,
          vat_rate_percent: 0,
          vat_paisa: 0,
          total_paisa: 850000,
        },
      ],
      sales: [],
    });
    vi.spyOn(b2bApi, 'listDeliveryChallans').mockResolvedValue({
      data: [
        {
          id: 'dc-1',
          tenant_id: 't-1',
          branch_id: 'b-1',
          customer_id: 'c-1',
          sales_order_id: 'so-1',
          challan_number: 'DC-MAIN-000001',
          status: 'DISPATCHED',
          dispatched_at: '2026-01-01T00:00:00Z',
          delivery_address: 'Dhaka',
          driver_name: 'Kamal',
          vehicle_number: null,
          notes: null,
          items: [],
        },
      ],
      meta: { total: 1, page: 1, limit: 50, hasMore: false },
    });

    renderPage(<SalesOrderDetailPage />, '/b2b/orders/so-1', '/b2b/orders/:id');
    expect(await screen.findByText(/Order SO-MAIN-000001/i)).toBeInTheDocument();
    expect(screen.getByText('DC-MAIN-000001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Dispatch Challan/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Invoice Challans/i })).toBeInTheDocument();
  });
});
