import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { PublicCatalogPage } from './PublicCatalogPage';
import { OnlineOrdersPage } from './OnlineOrdersPage';
import { ShipmentsPage } from './ShipmentsPage';
import { CodReconciliationPage } from './CodReconciliationPage';
import { accountsApi, catalogApi, commerceApi } from '@/lib/endpoints';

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

function renderWithClient(ui: React.ReactElement, initialEntries = ['/']) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 29 Social Commerce, Couriers & COD Web Pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders public catalog, adds product to order request, and submits with empty honeypot', async () => {
    const user = userEvent.setup();
    vi.spyOn(commerceApi, 'getPublicCatalog').mockResolvedValue({
      shop: {
        name: 'Demo Mart',
        slug: 'demo-mart',
        currency: 'BDT',
        vatRatePercent: 0,
        branches: [{ id: 'b-1', name: 'Main Branch', code: 'MAIN', isMain: true, address: 'Dhaka' }],
      },
      categories: [{ id: 'cat-1', name: 'Apparel' }],
      items: [
        {
          id: 'prod-1',
          name: 'Cotton Panjabi',
          description: 'Soft summer wear',
          sku: 'PNJ-001',
          sellingPricePaisa: 120_000,
          mrpPaisa: 150_000,
          vatRatePercent: 0,
          imageUrl: null,
          isBundle: false,
          availableQty: 10,
          inStock: true,
          category: { id: 'cat-1', name: 'Apparel' },
          brand: null,
          unit: { id: 'unit-1', name: 'Piece', code: 'PCS' },
          variants: [],
        },
      ],
      meta: { total: 1, page: 1, limit: 50, hasMore: false },
    });

    const submitSpy = vi.spyOn(commerceApi, 'submitPublicOrder').mockResolvedValue({
      orderNumber: 'ONL-000001',
      publicToken: 'tok-123',
      status: 'PENDING',
      shopName: 'Demo Mart',
      shopSlug: 'demo-mart',
      currency: 'BDT',
      subtotalPaisa: 120_000,
      vatPaisa: 0,
      deliveryChargePaisa: 0,
      totalPaisa: 120_000,
      createdAt: new Date().toISOString(),
      items: [
        {
          productName: 'Cotton Panjabi',
          sku: 'PNJ-001',
          quantity: 1,
          unitPricePaisa: 120_000,
          vatPaisa: 0,
          totalPaisa: 120_000,
        },
      ],
    });

    renderWithClient(
      <Routes>
        <Route path="/shop/:slug" element={<PublicCatalogPage />} />
      </Routes>,
      ['/shop/demo-mart'],
    );

    expect(await screen.findByText('Cotton Panjabi')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /add to order/i }));
    await user.type(screen.getByLabelText(/your name/i), 'Test Buyer');
    await user.type(screen.getByLabelText(/phone number/i), '01700000001');
    await user.type(screen.getByLabelText(/delivery address/i), 'Dhanmondi, Dhaka');
    await user.click(screen.getByRole('button', { name: /submit order request/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith(
        'demo-mart',
        expect.objectContaining({
          customerName: 'Test Buyer',
          customerPhone: '01700000001',
          website: '',
          items: [{ productId: 'prod-1', variantId: null, quantity: 1 }],
        }),
      );
    });

    expect(await screen.findByText('Order Request Received!')).toBeInTheDocument();
  });

  it('renders Online Orders inbox and confirms & converts an order to invoice', async () => {
    const user = userEvent.setup();
    vi.spyOn(catalogApi, 'listProducts').mockResolvedValue({
      products: [],
      meta: { total: 0, page: 1, limit: 100, hasMore: false },
    });
    vi.spyOn(commerceApi, 'listProviders').mockResolvedValue([]);
    vi.spyOn(commerceApi, 'listOrders').mockResolvedValue({
      data: [
        {
          id: 'ord-1',
          tenant_id: 't-1',
          branch_id: 'b-1',
          customer_id: null,
          sale_id: null,
          order_number: 'ONL-000001',
          public_token: 'tok-1',
          source: 'PUBLIC_CATALOG',
          status: 'PENDING',
          customer_name: 'Tariq Mahmud',
          customer_phone: '01700000001',
          customer_email: null,
          delivery_address: 'Mirpur, Dhaka',
          delivery_area: 'Dhaka',
          notes: null,
          is_cod: true,
          subtotal_paisa: 120_000,
          discount_paisa: 0,
          delivery_charge_paisa: 6_000,
          vat_paisa: 0,
          total_paisa: 126_000,
          cancel_reason: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          items: [],
        },
      ],
      meta: { total: 1, page: 1, limit: 50, hasMore: false },
    });

    const confirmSpy = vi.spyOn(commerceApi, 'confirmOrder').mockResolvedValue({} as any);
    const convertSpy = vi.spyOn(commerceApi, 'convertOrderToInvoice').mockResolvedValue({
      order_number: 'ONL-000001',
      sale: { invoice_number: 'MAIN-00001' },
    } as any);

    renderWithClient(<OnlineOrdersPage />);

    expect(await screen.findByText('ONL-000001')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /confirm/i }));
    expect(confirmSpy).toHaveBeenCalledWith('ord-1');

    await user.click(screen.getByRole('button', { name: /invoice/i }));
    expect(convertSpy).toHaveBeenCalledWith('ord-1', {});
  });

  it('renders Shipments page and simulates webhook status update', async () => {
    const user = userEvent.setup();
    vi.spyOn(commerceApi, 'listProviders').mockResolvedValue([
      {
        providerCode: 'STEADFAST_MOCK',
        displayName: 'Steadfast Courier (Mock)',
        isActive: true,
        supportsWebhook: true,
        defaultChargePaisa: 6000,
        hasWebhookSecret: false,
        configured: false,
      },
    ]);
    vi.spyOn(commerceApi, 'listShipments').mockResolvedValue({
      data: [
        {
          id: 'shp-1',
          tenant_id: 't-1',
          branch_id: 'b-1',
          online_order_id: 'ord-1',
          sale_id: 'sale-1',
          shipment_number: 'SHP-000001',
          provider_code: 'STEADFAST_MOCK',
          tracking_code: 'SF-1234',
          recipient_name: 'Tariq Mahmud',
          recipient_phone: '01700000001',
          delivery_address: 'Mirpur',
          delivery_area: 'Dhaka',
          status: 'PENDING',
          cod_status: 'PENDING_COLLECTION',
          cod_expected_paisa: 126_000,
          cod_collected_paisa: 0,
          cod_remitted_paisa: 0,
          courier_fee_paisa: 6_000,
          dispute_status: 'NONE',
          dispute_reason: null,
          dispute_expected_paisa: null,
          dispute_actual_paisa: null,
          dispute_resolution: null,
          delivered_at: null,
          returned_at: null,
          rto_restocked_at: null,
          rto_sale_return_id: null,
          cod_remitted_at: null,
          notes: null,
          created_at: new Date().toISOString(),
          events: [
            {
              id: 'ev-1',
              status: 'PENDING',
              source: 'CREATE',
              notes: 'Booked',
              occurred_at: new Date().toISOString(),
            },
          ],
        },
      ],
      meta: { total: 1, page: 1, limit: 50, hasMore: false },
    });

    const simSpy = vi.spyOn(commerceApi, 'simulateWebhook').mockResolvedValue({
      id: 'shp-1',
      shipment_number: 'SHP-000001',
      tracking_code: 'SF-1234',
      status: 'DELIVERED',
      cod_status: 'COLLECTED',
      events: [],
    } as any);

    renderWithClient(<ShipmentsPage />);

    expect(await screen.findByText('SHP-000001')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /track \/ webhook/i }));
    await user.click(screen.getByRole('button', { name: /mark delivered/i }));

    expect(simSpy).toHaveBeenCalledWith(
      'shp-1',
      expect.objectContaining({ status: 'DELIVERED', codCollectedPaisa: 126_000 }),
    );
  });

  it('renders COD Reconciliation page and resolves an open dispute', async () => {
    const user = userEvent.setup();
    vi.spyOn(accountsApi, 'listMoneyAccounts').mockResolvedValue({
      accounts: [],
      summary: { totalBalancePaisa: 0, cashTotalPaisa: 0, bankTotalPaisa: 0, mobileMoneyTotalPaisa: 0 },
    });
    vi.spyOn(commerceApi, 'listCodRemittances').mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 50, hasMore: false },
    });
    vi.spyOn(commerceApi, 'getCodReconciliation').mockResolvedValue({
      summary: {
        totalShipments: 1,
        totalExpectedPaisa: 100_000,
        totalCollectedPaisa: 90_000,
        totalRemittedPaisa: 0,
        totalCourierFeePaisa: 6_000,
        pendingCollectionPaisa: 0,
        pendingRemittancePaisa: 90_000,
        totalVariancePaisa: 10_000,
        openDisputesCount: 1,
      },
      items: [
        {
          id: 'shp-2',
          shipmentNumber: 'SHP-000002',
          providerCode: 'STEADFAST_MOCK',
          trackingCode: 'SF-9999',
          recipientName: 'Dispute Buyer',
          recipientPhone: '01700000004',
          branch: { id: 'b-1', name: 'Main Branch', code: 'MAIN' },
          onlineOrder: null,
          sale: null,
          status: 'DELIVERED',
          codStatus: 'DISPUTED',
          disputeStatus: 'OPEN',
          disputeReason: 'Short collection',
          disputeResolution: null,
          codExpectedPaisa: 100_000,
          codCollectedPaisa: 90_000,
          codRemittedPaisa: 0,
          courierFeePaisa: 6_000,
          pendingCollectionPaisa: 0,
          pendingRemittancePaisa: 90_000,
          collectionVariancePaisa: 10_000,
          remittanceVariancePaisa: 0,
          hasMismatch: true,
          deliveredAt: new Date().toISOString(),
          codRemittedAt: null,
          createdAt: new Date().toISOString(),
        },
      ],
      meta: { total: 1, page: 1, limit: 50, hasMore: false },
    });

    const resolveSpy = vi.spyOn(commerceApi, 'resolveCodDispute').mockResolvedValue({} as any);

    renderWithClient(<CodReconciliationPage />);

    expect(await screen.findByText('SHP-000002')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /resolve/i }));
    await user.type(screen.getByLabelText(/resolution note/i), 'Courier settled shortfall');
    await user.click(screen.getByRole('button', { name: /resolve dispute/i }));

    expect(resolveSpy).toHaveBeenCalledWith(
      'shp-2',
      expect.objectContaining({
        resolution: 'Courier settled shortfall',
        adjustedCollectedPaisa: 100_000,
      }),
    );
  });
});
