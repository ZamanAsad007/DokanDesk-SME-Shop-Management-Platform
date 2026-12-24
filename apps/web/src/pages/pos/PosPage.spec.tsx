import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { PosPage } from './PosPage';
import { catalogApi, customersApi, inventoryApi, promotionsApi, salesApi, tenantsApi } from '@/lib/endpoints';
import { ApiError } from '@/lib/api-client';
import type { Customer, HeldCart, ProductListItem, SaleDetail } from '@/lib/types';

let currentRole: Role = Role.OWNER;

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => {
    const permissions = getRolePermissions(currentRole);
    return {
      user: {
        id: 'user-1',
        email: 'cashier@demo-shop.test',
        name: 'Test Cashier',
        role: currentRole,
        permissions,
      },
      tenant: {
        id: 'tenant-1',
        name: 'Demo Mart',
        slug: 'demo-mart',
        currency: 'BDT',
        vatRatePercent: 0,
        allowNegativeStock: false,
      },
      branches: [
        { id: 'branch-1', name: 'Main Branch', code: 'MAIN', isMain: true },
      ],
      activeBranchId: 'branch-1',
      setActiveBranchId: vi.fn(),
      hasPermission: (perm: Permission) => permissions.includes(perm),
      hasAnyPermission: (perms: readonly Permission[]) =>
        perms.some((p) => permissions.includes(p)),
    };
  },
}));

const sampleProducts: ProductListItem[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Basmati Rice 5kg',
    sku: 'RICE-5KG',
    barcode: '8901234567890',
    description: null,
    costPricePaisa: 45000,
    sellingPricePaisa: 50000,
    mrpPaisa: 55000,
    vatRatePercent: 0,
    reorderLevel: 5,
    imageUrl: null,
    isActive: true,
    category: { id: 'cat-1', name: 'Grains' },
    brand: null,
    unit: { id: 'u-1', name: 'Bag', code: 'bag' },
    variantsCount: 0,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Soybean Oil 1L',
    sku: 'OIL-1L',
    barcode: '8909998887776',
    description: null,
    costPricePaisa: 16000,
    sellingPricePaisa: 20000,
    mrpPaisa: 22000,
    vatRatePercent: 0,
    reorderLevel: 5,
    imageUrl: null,
    isActive: true,
    category: { id: 'cat-2', name: 'Oils' },
    brand: null,
    unit: { id: 'u-2', name: 'Bottle', code: 'btl' },
    variantsCount: 0,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const sampleCustomer: Customer = {
  id: '33333333-3333-4333-8333-333333333333',
  tenant_id: 'tenant-1',
  name: 'Rahim Traders',
  phone: '01700000001',
  email: null,
  address: 'Dhaka',
  notes: null,
  credit_limit_paisa: 40000, // 400.00 BDT limit
  opening_due_paisa: 0,
  current_due_paisa: 10000, // 100.00 BDT existing due -> only 300.00 remaining
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const sampleSale: SaleDetail = {
  id: '44444444-4444-4444-8444-444444444444',
  tenant_id: 'tenant-1',
  branch_id: 'branch-1',
  customer_id: null,
  cashier_id: 'user-1',
  shift_id: null,
  invoice_number: 'MAIN-000001',
  idempotency_key: 'pos-test-key',
  status: 'COMPLETED',
  subtotal_paisa: 50000,
  line_discount_paisa: 0,
  order_discount_paisa: 0,
  discount_paisa: 0,
  vat_paisa: 0,
  total_paisa: 50000,
  paid_paisa: 50000,
  due_paisa: 0,
  change_paisa: 0,
  notes: null,
  created_at: '2026-01-01T10:00:00Z',
  updated_at: '2026-01-01T10:00:00Z',
  branch: { id: 'branch-1', name: 'Main Branch', code: 'MAIN', address: null, phone: null },
  customer: null,
  cashier: { id: 'user-1', name: 'Test Cashier', email: 'cashier@demo-shop.test', role: Role.OWNER },
  items: [],
  payments: [],
};

function renderPosPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <PosPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PosPage', () => {
  beforeEach(() => {
    currentRole = Role.OWNER;
    vi.restoreAllMocks();

    vi.spyOn(catalogApi, 'listCategories').mockResolvedValue([
      {
        id: 'cat-1',
        tenant_id: 'tenant-1',
        name: 'Grains',
        parent_id: null,
        description: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ]);
    vi.spyOn(catalogApi, 'listProducts').mockResolvedValue({
      products: sampleProducts,
      meta: { page: 1, limit: 48, total: 2, totalPages: 1 },
    });
    vi.spyOn(inventoryApi, 'getLevels').mockResolvedValue({
      items: [],
      meta: { page: 1, limit: 100, total: 0, totalPages: 0 },
    });
    vi.spyOn(tenantsApi, 'getSettings').mockResolvedValue({
      id: 'tenant-1',
      name: 'Demo Mart',
      slug: 'demo-mart',
      status: 'ACTIVE',
      currency: 'BDT',
      vatRatePercent: 0,
      allowNegativeStock: false,
      requireOpenShift: false,
      cashierMaxDiscountPercent: 5,
    });
    vi.spyOn(salesApi, 'getCurrentShift').mockResolvedValue(null);
    vi.spyOn(salesApi, 'listHeldCarts').mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 50, hasMore: false },
    });
    vi.spyOn(customersApi, 'list').mockResolvedValue({
      data: [sampleCustomer],
      meta: { total: 1, page: 1, limit: 25, hasMore: false },
    });
    vi.spyOn(promotionsApi, 'getBundleAvailability').mockResolvedValue([]);
    vi.spyOn(promotionsApi, 'previewPromotions').mockResolvedValue({
      subtotalPaisa: 0,
      totalPromoDiscountPaisa: 0,
      finalNetBeforeVatPaisa: 0,
      lines: [],
      appliedPromotions: [],
    });
  });

  it('keeps barcode search focused, scans exact barcode on Enter, and updates quantity', async () => {
    const user = userEvent.setup();
    renderPosPage();

    const searchInput = await screen.findByLabelText(/scan barcode or search products/i);
    expect(searchInput).toHaveFocus();

    await screen.findByText('Basmati Rice 5kg');

    // Simulate barcode scan + Enter
    await user.type(searchInput, '8901234567890{Enter}');

    await waitFor(() => {
      expect(screen.getByLabelText(/^quantity for basmati rice 5kg$/i)).toHaveValue(1);
      expect(searchInput).toHaveValue('');
    });

    // Increment quantity via '+' button
    await user.click(screen.getByLabelText(/increase quantity for basmati rice 5kg/i));
    expect(screen.getByLabelText(/^quantity for basmati rice 5kg$/i)).toHaveValue(2);
    expect(screen.getAllByText('৳1,000.00').length).toBeGreaterThan(0);
  });

  it('reuses single idempotency key per checkout attempt, disables submit while pending, and opens 80mm receipt + PDF download', async () => {
    const user = userEvent.setup();

    let resolveCheckout!: (sale: SaleDetail) => void;
    const checkoutSpy = vi
      .spyOn(salesApi, 'checkout')
      .mockRejectedValueOnce(new ApiError('Temporary network failure', 503, 'SERVICE_UNAVAILABLE'))
      .mockImplementationOnce(
        () =>
          new Promise<SaleDetail>((resolve) => {
            resolveCheckout = resolve;
          }),
      );

    vi.spyOn(salesApi, 'getReceiptHtml').mockResolvedValue(
      '<html><body><div>MAIN-000001</div><div>Thank you!</div></body></html>',
    );
    const pdfSpy = vi.spyOn(salesApi, 'downloadInvoicePdf').mockResolvedValue({
      blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      filename: 'invoice-MAIN-000001.pdf',
    });

    renderPosPage();

    const riceCard = await screen.findByRole('button', { name: /basmati rice 5kg/i });
    await user.click(riceCard);

    await user.click(screen.getByRole('button', { name: /pay & checkout/i }));
    await screen.findByText(/checkout & split payment/i);

    const completeBtn = screen.getByRole('button', { name: /complete sale/i });
    await user.click(completeBtn);

    // First attempt failed -> error banner shown
    await screen.findByText(/temporary network failure/i);
    const firstKey = checkoutSpy.mock.calls[0][1];
    expect(firstKey).toMatch(/^pos-/);

    // Retry same attempt -> reuses exact same idempotency key and disables button while pending
    await user.click(screen.getByRole('button', { name: /complete sale/i }));

    await waitFor(() => {
      expect(checkoutSpy).toHaveBeenCalledTimes(2);
      expect(checkoutSpy.mock.calls[1][1]).toBe(firstKey);
      expect(screen.getByRole('button', { name: /processing sale/i })).toBeDisabled();
    });

    // Resolve second attempt -> Receipt Modal opens with 80mm preview + A4 PDF download
    resolveCheckout(sampleSale);

    await screen.findByText(/sale completed · main-000001/i);
    const iframe = await screen.findByTitle('Receipt MAIN-000001');
    expect(iframe).toHaveAttribute('srcdoc', expect.stringContaining('MAIN-000001'));

    await user.click(screen.getByRole('button', { name: /download a4 pdf/i }));
    await waitFor(() => {
      expect(pdfSpy).toHaveBeenCalledWith(sampleSale.id);
    });
  });

  it('shows credit limit exceeded warning when due payment exceeds customer limit', async () => {
    const user = userEvent.setup();
    renderPosPage();

    await user.click(await screen.findByRole('button', { name: /basmati rice 5kg/i }));
    await user.click(screen.getByRole('button', { name: /customer \(f4\)/i }));

    await user.click(await screen.findByRole('button', { name: /rahim traders/i }));
    await user.click(screen.getByRole('button', { name: /pay & checkout/i }));

    // Full Due (Baki) of 500 BDT + 100 existing due = 600 > 400 limit
    await user.click(screen.getByRole('button', { name: /full due \(baki\)/i }));

    expect(await screen.findByText(/credit limit exceeded!/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /complete sale/i })).toBeDisabled();
  });

  it('holds and resumes a parked cart and toggles keyboard shortcuts help with F1', async () => {
    const user = userEvent.setup();
    const parkedCart: HeldCart = {
      id: '55555555-5555-4555-8555-555555555555',
      tenant_id: 'tenant-1',
      branch_id: 'branch-1',
      customer_id: null,
      cashier_id: 'user-1',
      reference_note: 'Counter 2 customer',
      cart_data: {
        items: [{ productId: sampleProducts[0].id, quantity: 3 }],
      },
      notes: null,
      created_at: '2026-01-01T10:00:00Z',
      updated_at: '2026-01-01T10:00:00Z',
      customer: null,
    };

    const createHeldSpy = vi.spyOn(salesApi, 'createHeldCart').mockResolvedValue(parkedCart);
    vi.spyOn(salesApi, 'listHeldCarts').mockResolvedValue({
      data: [parkedCart],
      meta: { total: 1, page: 1, limit: 50, hasMore: false },
    });
    const resumeSpy = vi.spyOn(salesApi, 'resumeHeldCart').mockResolvedValue(parkedCart);

    renderPosPage();

    // F1 toggles shortcut overlay
    await user.keyboard('{F1}');
    expect(await screen.findByText(/pos keyboard shortcuts/i)).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByText(/pos keyboard shortcuts/i)).not.toBeInTheDocument();
    });

    // Add item, hold cart
    await user.click(await screen.findByRole('button', { name: /basmati rice 5kg/i }));
    await user.keyboard('{F7}');
    await screen.findByText(/hold current cart/i);
    await user.type(screen.getByLabelText(/reference note/i), 'Counter 2 customer');
    await user.click(screen.getByRole('button', { name: /^hold cart$/i }));

    await waitFor(() => {
      expect(createHeldSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/cart is empty/i)).toBeInTheDocument();
    });

    // Open held carts (F6) and resume
    await user.keyboard('{F6}');
    await screen.findByText('Counter 2 customer');
    await user.click(screen.getByRole('button', { name: /resume/i }));

    await waitFor(() => {
      expect(resumeSpy).toHaveBeenCalledWith(parkedCart.id);
      expect(screen.getByLabelText(/^quantity for basmati rice 5kg$/i)).toHaveValue(3);
    });
  });

  it('prompts Cashier for Manager PIN when discount exceeds limit and supports quick-adding customer', async () => {
    currentRole = Role.CASHIER;
    const user = userEvent.setup();

    const quickCreatedCustomer: Customer = {
      ...sampleCustomer,
      id: '66666666-6666-4666-8666-666666666666',
      name: 'Karim Store',
      phone: '01800000002',
      current_due_paisa: 0,
      credit_limit_paisa: 100000,
    };
    const createCustSpy = vi
      .spyOn(customersApi, 'create')
      .mockResolvedValue(quickCreatedCustomer);

    const checkoutSpy = vi
      .spyOn(salesApi, 'checkout')
      .mockRejectedValueOnce(
        new ApiError(
          'Discount (20%) exceeds cashier limit (5%); Manager PIN required',
          403,
          'FORBIDDEN',
        ),
      )
      .mockResolvedValueOnce({ ...sampleSale, total_paisa: 40000, paid_paisa: 40000 });

    renderPosPage();

    // Quick add customer via F4
    await user.keyboard('{F4}');
    await user.click(await screen.findByRole('button', { name: /quick add/i }));
    await user.type(screen.getByLabelText(/name \*/i), 'Karim Store');
    await user.type(screen.getByLabelText(/^phone$/i), '01800000002');
    await user.click(screen.getByRole('button', { name: /create & select/i }));

    await waitFor(() => {
      expect(createCustSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Karim Store')).toBeInTheDocument();
    });

    // Add product and apply 20% order discount
    await user.click(await screen.findByRole('button', { name: /basmati rice 5kg/i }));
    await user.click(screen.getByRole('combobox', { name: /order discount type/i }));
    await user.click(await screen.findByRole('option', { name: /% percent/i }));
    await user.type(screen.getByLabelText(/order discount value/i), '20');

    // Open payment modal with F9 and submit
    await user.keyboard('{F9}');
    await user.click(await screen.findByRole('button', { name: /complete sale/i }));

    // Server returns 403 -> Manager PIN input appears
    const pinInput = await screen.findByLabelText(/manager pin required/i);
    await user.type(pinInput, '4321');
    await user.click(screen.getByRole('button', { name: /complete sale/i }));

    await waitFor(() => {
      expect(checkoutSpy).toHaveBeenCalledTimes(2);
      expect(checkoutSpy.mock.calls[1][0]).toMatchObject({
        customerId: quickCreatedCustomer.id,
        orderDiscountPercent: 20,
        managerPin: '4321',
      });
    });
  });

  it('displays live applied promotions preview and savings in the POS cart', async () => {
    vi.spyOn(promotionsApi, 'previewPromotions').mockResolvedValue({
      subtotalPaisa: 50000,
      totalPromoDiscountPaisa: 5000,
      finalNetBeforeVatPaisa: 45000,
      lines: [
        {
          lineIndex: 0,
          productId: sampleProducts[0].id,
          variantId: null,
          grossPaisa: 50000,
          promoDiscountPaisa: 5000,
          netAfterPromoPaisa: 45000,
          appliedPromotions: [
            { promotionId: 'promo-1', name: '10% Grains Promo', discountPaisa: 5000 },
          ],
        },
      ],
      appliedPromotions: [
        {
          promotionId: 'promo-1',
          name: '10% Grains Promo',
          code: 'GRAINS10',
          type: 'PERCENTAGE_OFF',
          scope: 'CATEGORY',
          stackable: true,
          priority: 1,
          discountPaisa: 5000,
        },
      ],
    });

    const user = userEvent.setup();
    renderPosPage();

    const riceButton = await screen.findByText('Basmati Rice 5kg');
    await user.click(riceButton);

    await screen.findByLabelText(/applied promotions/i);
    expect(screen.getByText(/10% Grains Promo \(GRAINS10\)/i)).toBeInTheDocument();
  });

  it('requires choosing an available serial number for serial-tracked products before checkout', async () => {
    const serializedProduct: ProductListItem = {
      id: '55555555-5555-4555-8555-555555555555',
      name: 'SmartPhone Z1',
      sku: 'SP-Z1',
      barcode: '8905555555555',
      description: null,
      costPricePaisa: 100000,
      sellingPricePaisa: 120000,
      mrpPaisa: 125000,
      vatRatePercent: 0,
      reorderLevel: 2,
      imageUrl: null,
      isSerialTracked: true,
      warrantyMonths: 12,
      isActive: true,
      category: null,
      brand: null,
      unit: { id: 'u-1', name: 'Piece', code: 'pc' },
      variantsCount: 0,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };

    vi.spyOn(catalogApi, 'listProducts').mockResolvedValue({
      products: [serializedProduct],
      meta: { total: 1, page: 1, limit: 48, totalPages: 1 },
    });
    vi.spyOn(inventoryApi, 'listAvailableSerials').mockResolvedValue({
      items: [
        {
          id: 'ser-1',
          serial_number: 'IMEI-Z1-001',
          branch_id: 'branch-1',
          product_id: serializedProduct.id,
          received_at: '2026-12-01T00:00:00Z',
        },
        {
          id: 'ser-2',
          serial_number: 'IMEI-Z1-002',
          branch_id: 'branch-1',
          product_id: serializedProduct.id,
          received_at: '2026-12-02T00:00:00Z',
        },
      ],
    });
    const checkoutSpy = vi
      .spyOn(salesApi, 'checkout')
      .mockResolvedValue({ ...sampleSale, total_paisa: 120000, paid_paisa: 120000 });

    const user = userEvent.setup();
    renderPosPage();

    // Clicking serial-tracked product opens SerialPickerDialog
    await user.click(await screen.findByText('SmartPhone Z1'));
    expect(await screen.findByText(/Select Serial \/ IMEI/i)).toBeInTheDocument();

    // Select IMEI-Z1-001 and confirm
    await user.click(await screen.findByRole('button', { name: 'IMEI-Z1-001' }));
    await user.click(screen.getByRole('button', { name: /confirm \(1\/1\)/i }));

    // Proceed to payment & checkout
    await user.click(screen.getByRole('button', { name: /pay & checkout/i }));
    await user.click(await screen.findByRole('button', { name: /complete sale/i }));

    await waitFor(() => {
      expect(checkoutSpy).toHaveBeenCalledTimes(1);
      expect(checkoutSpy.mock.calls[0][0].items[0]).toMatchObject({
        productId: serializedProduct.id,
        quantity: 1,
        serialNumbers: ['IMEI-Z1-001'],
      });
    });
  });
});
