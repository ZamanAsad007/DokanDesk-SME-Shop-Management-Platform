import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { PublicReceiptPage } from './PublicReceiptPage';
import { PublicStatementPage } from './PublicStatementPage';
import { PendingCollectionsPage } from '../customers/PendingCollectionsPage';
import { SatisfactionReportPage } from '../customers/SatisfactionReportPage';
import { branchesApi, customerPortalApi, customersApi } from '@/lib/endpoints';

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

describe('Phase 30 Customer-Facing Web Pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders public digital receipt and submits post-purchase feedback', async () => {
    const user = userEvent.setup();
    vi.spyOn(customerPortalApi, 'getPublicReceipt').mockResolvedValue({
      shop: { name: 'Demo Mart', slug: 'demo-mart', currency: 'BDT' },
      branch: { name: 'Main Branch', code: 'MAIN', address: 'Dhaka', phone: '+8801700000000' },
      invoice: {
        invoiceNumber: 'MAIN-000042',
        status: 'COMPLETED',
        createdAt: '2026-12-30T10:00:00Z',
        cashierName: 'Amina',
        customerName: 'Nadia Rahman',
        maskedCustomerPhone: '+880****46',
        subtotalPaisa: 20000,
        discountPaisa: 0,
        vatPaisa: 1000,
        deliveryChargePaisa: 0,
        totalPaisa: 21000,
        paidPaisa: 21000,
        duePaisa: 0,
        changePaisa: 0,
        notes: null,
        items: [
          {
            productName: 'Green Tea Pack',
            sku: 'TEA-01',
            quantity: 1,
            unitPricePaisa: 20000,
            discountPaisa: 0,
            vatRatePercent: 5,
            vatPaisa: 1000,
            totalPaisa: 21000,
            serialNumbers: [],
          },
        ],
        payments: [{ method: 'CASH', amountPaisa: 21000, referenceNumber: null }],
      },
      link: { expiresAt: '2027-01-30T00:00:00Z' },
      feedback: null,
    });

    const submitSpy = vi.spyOn(customerPortalApi, 'submitReceiptFeedback').mockResolvedValue({
      id: 'fb-1',
      rating: 4,
      comment: 'Great service!',
      createdAt: '2026-12-30T10:05:00Z',
    });

    renderWithClient(
      <Routes>
        <Route path="/r/:token" element={<PublicReceiptPage />} />
      </Routes>,
      ['/r/sample-token'],
    );

    expect(await screen.findByText('MAIN-000042')).toBeInTheDocument();
    expect(screen.getByText('Green Tea Pack')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Rate 4 stars'));
    await user.type(screen.getByLabelText('Comment (optional)'), 'Great service!');
    await user.click(screen.getByRole('button', { name: 'Submit Feedback' }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith('sample-token', {
        rating: 4,
        comment: 'Great service!',
      });
    });
  });

  it('renders public e-statement, submits Pay My Due request, and toggles opt-out', async () => {
    const user = userEvent.setup();
    vi.spyOn(customerPortalApi, 'getPublicStatement').mockResolvedValue({
      shop: { name: 'Demo Mart', slug: 'demo-mart', currency: 'BDT' },
      customer: {
        name: 'Nadia Rahman',
        maskedPhone: '+880****46',
        currentDuePaisa: 15000,
        creditLimitPaisa: 50000,
        smsOptOut: false,
        whatsappOptOut: false,
      },
      period: { startDate: null, endDate: null },
      summary: {
        openingBalancePaisa: 0,
        totalChargesPaisa: 15000,
        totalCreditsPaisa: 0,
        closingBalancePaisa: 15000,
      },
      aging: {
        totalDuePaisa: 15000,
        notDueYetPaisa: 0,
        days0To30Paisa: 15000,
        days31To60Paisa: 0,
        days61PlusPaisa: 0,
        overduePaisa: 0,
        advanceCreditPaisa: 0,
        netBalancePaisa: 15000,
      },
      entries: [],
      pendingCollections: [],
      link: { expiresAt: '2027-01-30T00:00:00Z' },
    });

    const payDueSpy = vi.spyOn(customerPortalApi, 'submitPublicPayDue').mockResolvedValue({
      id: 'pc-1',
      referenceCode: 'PAYREQ-001',
      amountPaisa: 15000,
      paymentMethod: 'MOBILE_MONEY',
      providerName: 'bKash (Mock)',
      payerReference: 'TRX-999',
      status: 'PENDING',
      reviewedAt: null,
      reviewNotes: null,
      createdAt: '2026-12-30T11:00:00Z',
    });

    const optOutSpy = vi
      .spyOn(customerPortalApi, 'togglePublicOptOut')
      .mockResolvedValue({ channel: 'SMS', isActive: true });

    renderWithClient(
      <Routes>
        <Route path="/s/:token" element={<PublicStatementPage />} />
      </Routes>,
      ['/s/stmt-token'],
    );

    expect(await screen.findByText(/Demo Mart — Customer E-Statement/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Pay Full Due' }));
    await user.type(screen.getByLabelText('Transaction / Reference ID'), 'TRX-999');
    await user.click(screen.getByRole('button', { name: 'Submit Payment for Approval' }));

    await waitFor(() => {
      expect(payDueSpy).toHaveBeenCalledWith(
        'stmt-token',
        expect.objectContaining({
          amountPaisa: 15000,
          paymentMethod: 'MOBILE_MONEY',
          payerReference: 'TRX-999',
        }),
      );
    });

    await user.click(screen.getByRole('button', { name: 'Opt Out of SMS' }));
    await waitFor(() => {
      expect(optOutSpy).toHaveBeenCalledWith('stmt-token', { channel: 'SMS', optedOut: true });
    });
  });

  it('renders PendingCollectionsPage and approves pending payment', async () => {
    const user = userEvent.setup();
    vi.spyOn(branchesApi, 'list').mockResolvedValue([
      {
        id: 'b-1',
        tenant_id: 't-1',
        name: 'Main Branch',
        code: 'MAIN',
        is_main: true,
        address: null,
        phone: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ]);
    vi.spyOn(customersApi, 'listPendingCollections').mockResolvedValue({
      data: [
        {
          id: 'pc-1',
          referenceCode: 'PAYREQ-001',
          customerId: 'c-1',
          customer: {
            id: 'c-1',
            name: 'Nadia Rahman',
            phone: '+8801711111111',
            current_due_paisa: 15000,
          },
          amountPaisa: 15000,
          paymentMethod: 'MOBILE_MONEY',
          providerName: 'bKash (Mock)',
          payerReference: 'TRX-999',
          status: 'PENDING',
          reviewedAt: null,
          reviewNotes: null,
          createdAt: '2026-12-30T11:00:00Z',
        },
      ],
      meta: { total: 1, page: 1, limit: 20, hasMore: false },
    });
    const approveSpy = vi
      .spyOn(customersApi, 'approvePendingCollection')
      .mockResolvedValue({ ok: true });

    renderWithClient(<PendingCollectionsPage />);

    expect(await screen.findByText('PAYREQ-001')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Approval' }));

    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('pc-1', expect.objectContaining({ branchId: 'b-1' }));
    });
  });

  it('renders SatisfactionReportPage with ratings and feedback comments', async () => {
    vi.spyOn(branchesApi, 'list').mockResolvedValue([]);
    vi.spyOn(customersApi, 'getSatisfactionReport').mockResolvedValue({
      totalResponses: 2,
      averageRating: 4.5,
      positiveCount: 2,
      neutralCount: 0,
      negativeCount: 0,
      positivePercent: 100,
      neutralPercent: 0,
      negativePercent: 0,
      distribution: { '1': 0, '2': 0, '3': 0, '4': 1, '5': 1 },
      byBranch: [{ branchId: 'b-1', branchName: 'Main Branch', count: 2, averageRating: 4.5 }],
      byCashier: [{ cashierId: 'u-2', cashierName: 'Amina', count: 2, averageRating: 4.5 }],
      trend: [],
      recentComments: [],
    });
    vi.spyOn(customersApi, 'listFeedback').mockResolvedValue({
      data: [
        {
          id: 'fb-1',
          rating: 5,
          comment: 'Very smooth checkout',
          channel: 'DIGITAL_RECEIPT',
          createdAt: '2026-12-30T12:00:00Z',
          branch: { id: 'b-1', name: 'Main Branch', code: 'MAIN' },
          cashier: { id: 'u-2', name: 'Amina' },
          customer: { id: 'c-1', name: 'Nadia Rahman' },
          sale: {
            id: 's-1',
            invoiceNumber: 'MAIN-000042',
            totalPaisa: 21000,
            createdAt: '2026-12-30T11:55:00Z',
          },
        },
      ],
      meta: { total: 1, page: 1, limit: 15, hasMore: false },
    });

    renderWithClient(<SatisfactionReportPage />);

    expect(await screen.findByText('Customer Satisfaction Report')).toBeInTheDocument();
    expect(await screen.findByText('4.50')).toBeInTheDocument();
    expect(await screen.findByText('Very smooth checkout')).toBeInTheDocument();
  });
});
