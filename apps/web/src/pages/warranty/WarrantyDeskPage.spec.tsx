import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { WarrantyDeskPage } from './WarrantyDeskPage';
import { branchesApi, warrantyApi } from '@/lib/endpoints';

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => {
    const permissions = getRolePermissions(Role.OWNER);
    return {
      user: {
        id: 'user-1',
        email: 'owner@demo-shop.test',
        name: 'Shop Owner',
        role: Role.OWNER,
        permissions,
      },
      tenant: { id: 'tenant-1', name: 'Demo Mart', slug: 'demo-mart', currency: 'BDT' },
      branches: [{ id: 'branch-1', name: 'Main Branch', code: 'MAIN', isMain: true }],
      activeBranchId: 'branch-1',
      hasPermission: (perm: Permission) => permissions.includes(perm),
      hasAnyPermission: (perms: readonly Permission[]) =>
        perms.some((p) => permissions.includes(p)),
    };
  },
}));

function renderWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 25 WarrantyDeskPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(branchesApi, 'list').mockResolvedValue([
      {
        id: 'branch-1',
        tenant_id: 'tenant-1',
        name: 'Main Branch',
        code: 'MAIN',
        is_main: true,
        address: null,
        phone: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ]);
  });

  it('looks up warranty by serial/phone, shows timeline, and displays claims desk', async () => {
    const lookupSpy = vi.spyOn(warrantyApi, 'lookup').mockResolvedValue({
      items: [
        {
          id: 'ser-1',
          tenant_id: 'tenant-1',
          product_id: 'prod-1',
          branch_id: 'branch-1',
          serial_number: 'IMEI-99887766',
          imei_secondary: null,
          status: 'SOLD',
          supplier_id: null,
          purchase_invoice_id: null,
          cost_price_paisa: 1500000,
          sale_id: 'sale-1',
          sale_item_id: 'si-1',
          customer_id: 'cust-1',
          received_at: '2026-12-01T00:00:00Z',
          sold_at: '2026-12-10T00:00:00Z',
          warranty_months: 12,
          warranty_start_at: '2026-12-10T00:00:00Z',
          warranty_end_at: '2027-12-10T00:00:00Z',
          notes: null,
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-10T00:00:00Z',
          product: {
            id: 'prod-1',
            name: 'Galaxy X10 Smartphone',
            sku: 'GX10',
            warranty_months: 12,
            warranty_terms: '12 months official warranty',
          },
          customer: {
            id: 'cust-1',
            name: 'Nadia Rahman',
            phone: '+8801700000099',
          },
          sale: {
            id: 'sale-1',
            invoice_number: 'MAIN-000042',
          },
          warrantyEvaluation: {
            status: 'ACTIVE',
            remainingDays: 351,
          },
          history: [
            {
              id: 'h-1',
              tenant_id: 'tenant-1',
              serial_id: 'ser-1',
              product_id: 'prod-1',
              branch_id: 'branch-1',
              event_type: 'PURCHASE_RECEIVED',
              reference_type: 'PURCHASE_INVOICE',
              reference_id: 'pinv-1',
              customer_id: null,
              supplier_id: null,
              notes: 'Received from distributor',
              metadata: null,
              created_by: null,
              created_at: '2026-12-01T00:00:00Z',
            },
            {
              id: 'h-2',
              tenant_id: 'tenant-1',
              serial_id: 'ser-1',
              product_id: 'prod-1',
              branch_id: 'branch-1',
              event_type: 'SOLD',
              reference_type: 'SALE',
              reference_id: 'sale-1',
              customer_id: 'cust-1',
              supplier_id: null,
              notes: 'Sold on MAIN-000042',
              metadata: null,
              created_by: null,
              created_at: '2026-12-10T00:00:00Z',
            },
          ],
        },
      ],
      meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
    });

    vi.spyOn(warrantyApi, 'listClaims').mockResolvedValue({
      items: [
        {
          id: 'claim-1',
          tenant_id: 'tenant-1',
          branch_id: 'branch-1',
          claim_number: 'WC-TEST-001',
          serial_id: 'ser-1',
          product_id: 'prod-1',
          customer_id: 'cust-1',
          sale_id: 'sale-1',
          replacement_serial_id: null,
          status: 'RECEIVED',
          is_under_warranty: true,
          customer_name: 'Nadia Rahman',
          customer_phone: '+8801700000099',
          issue_description: 'Microphone not working',
          diagnosis_notes: null,
          resolution_notes: null,
          repair_cost_paisa: 0,
          parts_cost_paisa: 0,
          customer_charge_paisa: 0,
          received_at: '2026-12-20T00:00:00Z',
          diagnosed_at: null,
          resolved_at: null,
          delivered_at: null,
          created_at: '2026-12-20T00:00:00Z',
          updated_at: '2026-12-20T00:00:00Z',
          product: { id: 'prod-1', name: 'Galaxy X10 Smartphone', sku: 'GX10', warranty_months: 12 },
          serial: {
            id: 'ser-1',
            tenant_id: 'tenant-1',
            product_id: 'prod-1',
            branch_id: 'branch-1',
            serial_number: 'IMEI-99887766',
            imei_secondary: null,
            status: 'IN_CLAIM',
            supplier_id: null,
            purchase_invoice_id: null,
            cost_price_paisa: 1500000,
            sale_id: 'sale-1',
            sale_item_id: 'si-1',
            customer_id: 'cust-1',
            received_at: '2026-12-01T00:00:00Z',
            sold_at: '2026-12-10T00:00:00Z',
            warranty_months: 12,
            warranty_start_at: '2026-12-10T00:00:00Z',
            warranty_end_at: '2027-12-10T00:00:00Z',
            notes: null,
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-10T00:00:00Z',
          },
        },
      ],
      meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
    });

    const user = userEvent.setup();
    renderWithQuery(<WarrantyDeskPage />);

    expect(await screen.findByText('IMEI-99887766')).toBeInTheDocument();
    expect(screen.getByText('ACTIVE')).toBeInTheDocument();
    expect(screen.getByText('351 days left')).toBeInTheDocument();

    // Lookup by customer phone
    const searchInput = screen.getByLabelText(/lookup by serial, imei, customer phone/i);
    await user.type(searchInput, '+8801700000099');
    await user.click(screen.getByRole('button', { name: /lookup warranty/i }));

    await waitFor(() => {
      expect(lookupSpy).toHaveBeenCalledWith(
        expect.objectContaining({ q: '+8801700000099' }),
      );
    });

    // Open timeline modal
    await user.click(screen.getByRole('button', { name: /timeline/i }));
    expect(await screen.findByText('PURCHASE_RECEIVED')).toBeInTheDocument();
    expect(screen.getByText('Sold on MAIN-000042')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Switch to Claims Desk tab
    await user.click(screen.getByRole('tab', { name: /claims desk/i }));
    expect(await screen.findByText('WC-TEST-001')).toBeInTheDocument();
    expect(screen.getByText('Microphone not working')).toBeInTheDocument();
  });
});
