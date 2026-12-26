import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { ProductionPage } from './ProductionPage';
import { branchesApi, catalogApi, productionApi } from '@/lib/endpoints';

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

describe('Phase 26 ProductionPage', () => {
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
    vi.spyOn(catalogApi, 'listProducts').mockResolvedValue({
      products: [],
      pagination: { page: 1, limit: 100, total: 0, totalPages: 0 },
    } as any);
  });

  it('displays production orders, recipes, wastage logs, and yield variance tabs', async () => {
    vi.spyOn(productionApi, 'listRecipes').mockResolvedValue({
      items: [
        {
          id: 'rec-1',
          tenant_id: 'tenant-1',
          finished_product_id: 'prod-bread',
          code: 'RCP-0001',
          name: 'Artisan Bread Batch',
          description: null,
          expected_yield_qty: 20,
          default_additional_cost_paisa: 6000,
          is_active: true,
          created_at: '2026-12-20T00:00:00Z',
          updated_at: '2026-12-20T00:00:00Z',
          finished_product: {
            id: 'prod-bread',
            name: 'Artisan Bread',
            sku: 'BRD-01',
            cost_price: 3000,
            selling_price: 6000,
            unit: { id: 'u1', name: 'Piece', code: 'pc' },
          },
          items: [
            {
              id: 'ri-1',
              tenant_id: 'tenant-1',
              recipe_id: 'rec-1',
              raw_product_id: 'prod-flour',
              quantity: 5,
              wastage_percent: 0,
              notes: null,
              raw_product: {
                id: 'prod-flour',
                name: 'Wheat Flour',
                sku: 'FLR-01',
                cost_price: 6000,
                unit: { id: 'u2', name: 'Kilogram', code: 'kg' },
              },
            },
          ],
          estimated_material_cost_paisa: 30000,
          estimated_total_cost_paisa: 36000,
          estimated_unit_cost_paisa: 1800,
        },
      ],
      meta: { total: 1, page: 1, limit: 100, totalPages: 1 },
    });

    vi.spyOn(productionApi, 'listOrders').mockResolvedValue({
      items: [
        {
          id: 'ord-1',
          tenant_id: 'tenant-1',
          branch_id: 'branch-1',
          recipe_id: 'rec-1',
          finished_product_id: 'prod-bread',
          order_number: 'PROD-MAIN-000001',
          status: 'DRAFT',
          planned_output_qty: 20,
          actual_output_qty: 0,
          wastage_output_qty: 0,
          raw_material_cost_paisa: 0,
          additional_cost_paisa: 6000,
          total_cost_paisa: 0,
          unit_cost_paisa: 0,
          previous_product_cost_paisa: null,
          new_product_cost_paisa: null,
          notes: null,
          started_at: null,
          completed_at: null,
          cancelled_at: null,
          created_at: '2026-12-20T00:00:00Z',
          updated_at: '2026-12-20T00:00:00Z',
          branch: { id: 'branch-1', name: 'Main Branch', code: 'MAIN' },
          recipe: { id: 'rec-1', code: 'RCP-0001', name: 'Artisan Bread Batch', expected_yield_qty: 20 },
          finished_product: {
            id: 'prod-bread',
            name: 'Artisan Bread',
            sku: 'BRD-01',
            cost_price: 3000,
            selling_price: 6000,
            unit: { id: 'u1', name: 'Piece', code: 'pc' },
          },
          items: [],
          wastage_logs: [],
          yield_variance_qty: -20,
          yield_rate_percent: 0,
          yield_variance_percent: -100,
          wastage_rate_percent: 0,
        },
      ],
      meta: { total: 1, page: 1, limit: 100, totalPages: 1 },
    });

    vi.spyOn(productionApi, 'getYieldVariance').mockResolvedValue({
      items: [
        {
          orderId: 'ord-0',
          orderNumber: 'PROD-MAIN-000000',
          completedAt: '2026-12-19T00:00:00Z',
          branchId: 'branch-1',
          branchName: 'Main Branch',
          recipeId: 'rec-1',
          recipeCode: 'RCP-0001',
          recipeName: 'Artisan Bread Batch',
          finishedProductId: 'prod-bread',
          finishedProductName: 'Artisan Bread',
          finishedProductSku: 'BRD-01',
          unitCode: 'pc',
          plannedOutputQty: 20,
          actualOutputQty: 18,
          wastageOutputQty: 2,
          yieldVarianceQty: -2,
          yieldRatePercent: 90,
          yieldVariancePercent: -10,
          wastageRatePercent: 10,
          plannedRawQtyTotal: 5,
          consumedRawQtyTotal: 5,
          rawMaterialVarianceQty: 0,
          rawMaterialWastageQty: 0,
          rawMaterialCostPaisa: 30000,
          additionalCostPaisa: 6000,
          totalCostPaisa: 36000,
          unitCostPaisa: 2000,
          wastageCostPaisa: 4000,
        },
      ],
      summary: {
        totalOrders: 1,
        totalPlannedOutputQty: 20,
        totalActualOutputQty: 18,
        totalWastageOutputQty: 2,
        totalYieldVarianceQty: -2,
        averageYieldRatePercent: 90,
        overallYieldVariancePercent: -10,
        overallWastageRatePercent: 10,
        totalProductionCostPaisa: 36000,
        totalWastageCostPaisa: 4000,
      },
    });

    const user = userEvent.setup();
    renderWithQuery(<ProductionPage />);

    expect(await screen.findByText('PROD-MAIN-000001')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Recipes (BOM)' }));
    expect(await screen.findByText('Artisan Bread Batch')).toBeInTheDocument();
    expect(screen.getByText(/Wheat Flour: 5 kg/)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Yield Variance' }));
    await waitFor(() => expect(screen.getByText('PROD-MAIN-000000')).toBeInTheDocument());
    expect(screen.getAllByText('90%').length).toBeGreaterThanOrEqual(2);
  });
});
