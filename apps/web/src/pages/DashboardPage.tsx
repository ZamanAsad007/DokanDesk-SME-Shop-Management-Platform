import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Building2,
  FileSpreadsheet,
  Package,
  Settings,
  ShoppingCart,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, catalogApi, inventoryApi } from '@/lib/endpoints';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export function DashboardPage() {
  const { user, tenant, activeBranchId, hasPermission } = useAuth();
  const canViewCatalog = hasPermission(Permission.CATALOG_VIEW);
  const canViewInventory = hasPermission(Permission.INVENTORY_VIEW);
  const canViewBranches = hasPermission(Permission.BRANCHES_VIEW);

  const productsQuery = useQuery({
    queryKey: ['dashboard', 'products-count'],
    queryFn: () => catalogApi.listProducts({ page: 1, limit: 1 }),
    enabled: canViewCatalog,
  });

  const lowStockQuery = useQuery({
    queryKey: ['dashboard', 'low-stock', activeBranchId],
    queryFn: () => inventoryApi.getLowStock(activeBranchId ?? undefined),
    enabled: canViewInventory,
  });

  const branchesQuery = useQuery({
    queryKey: ['dashboard', 'branches'],
    queryFn: () => branchesApi.list(),
    enabled: canViewBranches,
  });

  const lowStockItems = lowStockQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back, ${user?.name ?? 'User'}`}
        description={`${tenant?.name ?? 'Your shop'} · Overview & quick catalog/inventory status`}
        actions={
          <div className="flex items-center gap-2">
            {hasPermission(Permission.SALES_CREATE) ? (
              <Button asChild size="sm">
                <Link to="/pos">
                  <ShoppingCart className="h-4 w-4" />
                  Open POS
                </Link>
              </Button>
            ) : null}
            {hasPermission(Permission.CATALOG_MANAGE) ? (
              <Button asChild size="sm" variant="outline">
                <Link to="/catalog/products">
                  <Package className="h-4 w-4" />
                  Manage Products
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />

      {/* Summary KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Catalog Products
            </CardTitle>
            <Package className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            {canViewCatalog ? (
              productsQuery.isLoading ? (
                <Skeleton className="h-7 w-16" />
              ) : (
                <div className="text-2xl font-bold tabular-nums">
                  {productsQuery.data?.meta.total ?? 0}
                </div>
              )
            ) : (
              <div className="text-sm text-muted-foreground">Restricted</div>
            )}
            <p className="mt-1 text-xs text-muted-foreground">Active & inactive SKUs</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Low Stock Alerts
            </CardTitle>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            {canViewInventory ? (
              lowStockQuery.isLoading ? (
                <Skeleton className="h-7 w-16" />
              ) : (
                <div className="text-2xl font-bold tabular-nums">
                  {lowStockQuery.data?.meta.total ?? 0}
                </div>
              )
            ) : (
              <div className="text-sm text-muted-foreground">Restricted</div>
            )}
            <p className="mt-1 text-xs text-muted-foreground">At or below reorder point</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Branches</CardTitle>
            <Building2 className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            {canViewBranches ? (
              branchesQuery.isLoading ? (
                <Skeleton className="h-7 w-16" />
              ) : (
                <div className="text-2xl font-bold tabular-nums">
                  {branchesQuery.data?.length ?? 0}
                </div>
              )
            ) : (
              <div className="text-2xl font-bold tabular-nums">
                {user?.branches?.length ?? 0}
              </div>
            )}
            <p className="mt-1 text-xs text-muted-foreground">Active shop locations</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Shop Settings
            </CardTitle>
            <Settings className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums">
              {tenant?.currency ?? 'BDT'} · {tenant?.vatRatePercent ?? 0}%
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Negative stock: {tenant?.allowNegativeStock ? 'Allowed' : 'Blocked'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Low Stock Preview & Quick Actions */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Low Stock Watchlist</CardTitle>
              <CardDescription>
                Items that have reached or fallen below their branch reorder point.
              </CardDescription>
            </div>
            {canViewInventory ? (
              <Button variant="ghost" size="sm" asChild>
                <Link to="/inventory/levels">
                  View all <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {!canViewInventory ? (
              <EmptyState
                icon={Boxes}
                title="Inventory access not granted"
                description="Your role does not include inventory viewing permissions."
              />
            ) : lowStockQuery.isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : lowStockItems.length === 0 ? (
              <EmptyState
                icon={Boxes}
                title="All stock levels healthy"
                description="No products are currently at or below their reorder point."
              />
            ) : (
              <div className="divide-y">
                {lowStockItems.slice(0, 6).map((item) => (
                  <div key={item.id} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <p className="font-medium text-foreground">{item.product.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.product.sku} · {item.branch.name}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge variant={item.current_quantity <= 0 ? 'destructive' : 'warning'}>
                        {item.current_quantity} / {item.reorder_point}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Quick Shortcuts</CardTitle>
            <CardDescription>Common setup and daily operations.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {hasPermission(Permission.CATALOG_MANAGE) ? (
              <Button variant="outline" className="w-full justify-start" asChild>
                <Link to="/catalog/import">
                  <FileSpreadsheet className="h-4 w-4" />
                  Import Products via CSV
                </Link>
              </Button>
            ) : null}
            {hasPermission(Permission.INVENTORY_ADJUST) ? (
              <Button variant="outline" className="w-full justify-start" asChild>
                <Link to="/inventory/operations">
                  <Boxes className="h-4 w-4" />
                  Record Opening Stock / Adjustment
                </Link>
              </Button>
            ) : null}
            {hasPermission(Permission.SETTINGS_VIEW) ? (
              <Button variant="outline" className="w-full justify-start" asChild>
                <Link to="/settings/shop">
                  <Settings className="h-4 w-4" />
                  Configure Shop Profile & VAT
                </Link>
              </Button>
            ) : null}
            <div className="rounded-md border border-dashed bg-muted/40 p-3 text-xs text-muted-foreground">
              POS checkout, purchasing, customers, and analytics dashboards will plug directly into
              this shell in Phases 9–12.
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
