import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { SuppliersPage } from './SuppliersPage';
import { NewPurchaseInvoicePage } from './NewPurchaseInvoicePage';
import { branchesApi, catalogApi, purchasingApi } from '@/lib/endpoints';
import type { Branch, ProductListItem, Supplier } from '@/lib/types';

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

const sampleSupplier: Supplier = {
  id: 'sup-1111-1111-4111-8111-111111111111',
  tenant_id: 't-1',
  name: 'Padma Distributors',
  contact_person: 'Karim Mia',
  phone: '01700000111',
  email: 'sales@padma.test',
  address: 'Chawkbazar, Dhaka',
  opening_balance_paisa: 50000,
  current_balance_paisa: 125000,
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
};

const sampleProduct: ProductListItem = {
  id: 'prod-1111-1111-4111-8111-111111111111',
  name: 'Miniket Rice 25kg',
  sku: 'RICE-25KG',
  barcode: '8901111222233',
  description: null,
  costPricePaisa: 180000,
  sellingPricePaisa: 200000,
  mrpPaisa: 210000,
  vatRatePercent: 0,
  reorderLevel: 5,
  imageUrl: null,
  isActive: true,
  category: null,
  brand: null,
  unit: { id: 'u-1', name: 'Bag', code: 'bag' },
  variantsCount: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const sampleBranch: Branch = {
  id: 'b-1',
  tenant_id: 't-1',
  name: 'Main Branch',
  code: 'MAIN',
  is_main: true,
  address: null,
  phone: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

function renderWithRouter(ui: React.ReactNode, initialEntry = '/') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="*" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Purchasing & Suppliers UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays payables summary, supplier list, and records supplier payment', async () => {
    vi.spyOn(purchasingApi, 'getPayables').mockResolvedValue({
      totalPayablesPaisa: 125000,
      payableSuppliersCount: 1,
      totalSuppliersCount: 1,
      suppliers: [
        {
          id: sampleSupplier.id,
          name: sampleSupplier.name,
          phone: sampleSupplier.phone,
          contact_person: sampleSupplier.contact_person,
          current_balance_paisa: 125000,
          updated_at: sampleSupplier.updated_at,
        },
      ],
    });
    vi.spyOn(purchasingApi, 'listSuppliers').mockResolvedValue({
      data: [sampleSupplier],
      meta: { total: 1, page: 1, limit: 20, hasMore: false },
    });
    const paySpy = vi.spyOn(purchasingApi, 'createPayment').mockResolvedValue({
      id: 'pay-1',
      tenant_id: 't-1',
      supplier_id: sampleSupplier.id,
      payment_number: 'PAY-1001',
      amount_paisa: 125000,
      payment_method: 'CASH',
      payment_date: '2026-01-03T00:00:00Z',
      reference_number: null,
      notes: null,
      created_at: '2026-01-03T00:00:00Z',
    });

    renderWithRouter(<SuppliersPage />);

    expect(await screen.findByText('Padma Distributors')).toBeInTheDocument();
    expect(screen.getAllByText('৳1,250.00').length).toBeGreaterThanOrEqual(2);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^pay$/i }));

    expect(await screen.findByText(/Pay Supplier · Padma Distributors/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Record Payment/i }));

    await waitFor(() => {
      expect(paySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          supplierId: sampleSupplier.id,
          amountPaisa: 125000,
          paymentMethod: 'CASH',
        }),
      );
    });
  });

  it('supports fast line entry on NewPurchaseInvoicePage and submits integer paisa totals', async () => {
    vi.spyOn(purchasingApi, 'listSuppliers').mockResolvedValue({
      data: [sampleSupplier],
      meta: { total: 1, page: 1, limit: 100, hasMore: false },
    });
    vi.spyOn(branchesApi, 'list').mockResolvedValue([sampleBranch]);
    vi.spyOn(catalogApi, 'listProducts').mockResolvedValue({
      products: [sampleProduct],
      meta: { total: 1, page: 1, limit: 12, totalPages: 1 },
    });
    const createInvoiceSpy = vi.spyOn(purchasingApi, 'createInvoice').mockResolvedValue({
      id: 'inv-1',
      tenant_id: 't-1',
      supplier_id: sampleSupplier.id,
      branch_id: sampleBranch.id,
      po_id: null,
      invoice_number: 'PINV-001',
      status: 'RECEIVED',
      invoice_date: '2026-01-03T00:00:00Z',
      received_date: '2026-01-03T00:00:00Z',
      subtotal_paisa: 360000,
      discount_paisa: 0,
      tax_paisa: 0,
      shipping_cost_paisa: 0,
      total_paisa: 360000,
      paid_amount_paisa: 360000,
      notes: null,
      created_at: '2026-01-03T00:00:00Z',
    });

    renderWithRouter(
      <NewPurchaseInvoicePage />,
      `/purchasing/invoices/new?supplierId=${sampleSupplier.id}`,
    );

    const searchInput = await screen.findByPlaceholderText(/Scan barcode or search product/i);
    const user = userEvent.setup();
    await user.type(searchInput, '8901111222233{Enter}');

    expect(await screen.findByText('Miniket Rice 25kg')).toBeInTheDocument();

    const qtyInput = screen.getByLabelText('Quantity for Miniket Rice 25kg');
    await user.clear(qtyInput);
    await user.type(qtyInput, '2');

    // Total = 2 * 1800.00 = 3600.00 (shown in line total, subtotal, net total, remaining)
    expect((await screen.findAllByText('৳3,600.00')).length).toBeGreaterThanOrEqual(3);

    await user.click(screen.getByRole('button', { name: /Pay Full/i }));
    await user.click(screen.getByRole('button', { name: /Save Purchase Invoice/i }));

    await waitFor(() => {
      expect(createInvoiceSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          supplierId: sampleSupplier.id,
          branchId: sampleBranch.id,
          paidAmountPaisa: 360000,
          items: [
            {
              productId: sampleProduct.id,
              quantity: 2,
              unitCostPaisa: 180000,
            },
          ],
        }),
      );
    });
  });
});
