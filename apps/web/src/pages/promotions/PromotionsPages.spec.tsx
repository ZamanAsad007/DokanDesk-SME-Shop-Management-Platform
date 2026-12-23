import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { PromotionsPage } from './PromotionsPage';
import { BundlesPage } from './BundlesPage';
import { promotionsApi } from '@/lib/endpoints';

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

describe('Phase 24 Promotions & Bundles Pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders PromotionsPage with active promotions and offer rules', async () => {
    vi.spyOn(promotionsApi, 'listPromotions').mockResolvedValue({
      data: [
        {
          id: 'promo-1',
          tenantId: 'tenant-1',
          name: 'Happy Hour Drinks 15%',
          code: 'HAPPY15',
          description: 'Afternoon drinks deal',
          type: 'PERCENTAGE_OFF',
          scope: 'CATEGORY',
          conditions: { discountPercent: 15, categoryIds: ['cat-1'] },
          priority: 1,
          stackable: true,
          validFrom: null,
          validTo: null,
          happyHourStart: '14:00',
          happyHourEnd: '17:00',
          happyHourDays: [1, 3, 5],
          minCartPaisa: 0,
          usageLimit: 100,
          perCustomerLimit: 2,
          redemptionCount: 12,
          isActive: true,
          createdBy: 'user-1',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      meta: { total: 1, page: 1, limit: 100, hasMore: false },
    });

    renderWithQuery(<PromotionsPage />);

    expect(await screen.findByText('Happy Hour Drinks 15%')).toBeInTheDocument();
    expect(screen.getByText(/15% off \(CATEGORY\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Happy Hour: 14:00–17:00/i)).toBeInTheDocument();
  });

  it('renders BundlesPage with component breakdown and savings', async () => {
    vi.spyOn(promotionsApi, 'listBundles').mockResolvedValue({
      data: [
        {
          id: 'bundle-1',
          tenantId: 'tenant-1',
          productId: 'prod-bundle-1',
          notes: 'Combo kit',
          product: {
            id: 'prod-bundle-1',
            name: 'Breakfast Combo Pack',
            sku: 'COMBO-01',
            barcode: '890111',
            description: null,
            costPricePaisa: 12000,
            sellingPricePaisa: 15000,
            vatRatePercent: 0,
            isActive: true,
            category: null,
            brand: null,
            unit: { id: 'u1', name: 'Pack', code: 'pk' },
          },
          componentTotalCostPaisa: 12000,
          componentTotalSellingPaisa: 18000,
          savingsPaisa: 3000,
          items: [
            {
              id: 'bi-1',
              componentProductId: 'prod-1',
              quantity: 2,
              componentProduct: {
                id: 'prod-1',
                name: 'Butter Biscuits',
                sku: 'BISC-01',
                costPricePaisa: 6000,
                sellingPricePaisa: 9000,
                unit: { id: 'u2', name: 'Piece', code: 'pc' },
              },
            },
          ],
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      meta: { total: 1, page: 1, limit: 100, hasMore: false },
    });

    renderWithQuery(<BundlesPage />);

    expect(await screen.findByText('Breakfast Combo Pack')).toBeInTheDocument();
    expect(screen.getByText(/2 × Butter Biscuits \(BISC-01\)/i)).toBeInTheDocument();
  });
});
