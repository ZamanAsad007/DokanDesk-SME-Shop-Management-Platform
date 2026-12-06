import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { DashboardPage } from './DashboardPage';
import { reportsApi } from '@/lib/endpoints';
import type { DashboardSummaryResponse } from '@/lib/types';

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

const sampleDashboard: DashboardSummaryResponse = {
  today: {
    salesCount: 8,
    grossSalesPaisa: 120000,
    totalSalesPaisa: 125000,
    vatPaisa: 5000,
    returnsPaisa: 0,
    netSalesPaisa: 125000,
    cogsPaisa: 80000,
    grossProfitPaisa: 40000,
    expensesPaisa: 10000,
    profitPaisa: 30000,
  },
  cashInHandPaisa: 250000,
  accountsSummary: {
    cashTotalPaisa: 250000,
    bankTotalPaisa: 500000,
    mobileMoneyTotalPaisa: 75000,
    totalBalancePaisa: 825000,
  },
  dues: {
    totalCustomerReceivablesPaisa: 45000,
    customersWithDueCount: 3,
    totalSupplierPayablesPaisa: 18000,
    suppliersWithPayableCount: 1,
  },
  lowStock: {
    count: 2,
    items: [
      {
        productId: 'p-1',
        productName: 'Miniket Rice 5kg',
        sku: 'RICE-5K',
        branchId: 'b-1',
        branchName: 'Main Branch',
        currentQuantity: 2,
        reorderLevel: 10,
        shortfall: 8,
      },
    ],
  },
  topProducts: [
    {
      productId: 'p-2',
      productName: 'Soybean Oil 1L',
      sku: 'OIL-1L',
      categoryName: 'Groceries',
      quantitySold: 15,
      returnedQuantity: 0,
      netQuantity: 15,
      grossSalesPaisa: 270000,
      discountPaisa: 0,
      vatPaisa: 0,
      netRevenuePaisa: 270000,
      cogsPaisa: 225000,
      grossProfitPaisa: 45000,
      marginPercent: 16.67,
    },
  ],
  salesTrend: [
    { date: '2026-12-01', salesCount: 4, revenuePaisa: 85000, profitPaisa: 22000 },
    { date: '2026-12-02', salesCount: 8, revenuePaisa: 125000, profitPaisa: 30000 },
  ],
};

function renderDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DashboardPage (Phase 12)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays KPI cards, trend chart, top products, and low-stock watchlist', async () => {
    const dashSpy = vi.spyOn(reportsApi, 'getDashboard').mockResolvedValue(sampleDashboard);

    renderDashboard();

    expect(await screen.findByText('৳1,250.00')).toBeInTheDocument();
    expect(screen.getByText('৳300.00')).toBeInTheDocument();
    expect(screen.getAllByText('৳2,500.00').length).toBeGreaterThan(0);
    expect(screen.getByText('৳450.00')).toBeInTheDocument();
    expect(screen.getByText('Soybean Oil 1L')).toBeInTheDocument();
    expect(screen.getByText('Miniket Rice 5kg')).toBeInTheDocument();
    expect(screen.getByTestId('trend-chart')).toBeInTheDocument();

    expect(dashSpy).toHaveBeenCalledWith({ branchId: undefined, trendDays: 7 });

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '30 Days' }));

    await waitFor(() => {
      expect(dashSpy).toHaveBeenCalledWith({ branchId: undefined, trendDays: 30 });
    });
  });
});
