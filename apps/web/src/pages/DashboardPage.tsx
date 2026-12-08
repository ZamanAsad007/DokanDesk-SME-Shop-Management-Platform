import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Permission } from '@dokandesk/shared';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Boxes,
  HandCoins,
  Landmark,
  Receipt,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { reportsApi } from '@/lib/endpoints';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { MoneyDisplay } from '@/components/shared/money-display';
import { TrendBarChart } from '@/components/charts/SimpleCharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export function DashboardPage() {
  const { t } = useTranslation();
  const { user, tenant, branches, hasPermission, hasAnyPermission } = useAuth();
  const [trendDays, setTrendDays] = useState<7 | 30>(7);
  const [branchFilter, setBranchFilter] = useState<string>('ALL');

  const canViewDashboard = hasAnyPermission([
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_STOCK,
    Permission.REPORTS_OWN_SHIFT,
  ]);
  const canViewFinancial = hasAnyPermission([
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
  ]);
  const canViewStock = hasAnyPermission([
    Permission.REPORTS_ALL,
    Permission.REPORTS_STOCK,
    Permission.INVENTORY_VIEW,
  ]);

  const branchIdParam = branchFilter === 'ALL' ? undefined : branchFilter;

  const dashboardQuery = useQuery({
    queryKey: ['reports', 'dashboard', { branchId: branchIdParam ?? null, trendDays }],
    queryFn: () => reportsApi.getDashboard({ branchId: branchIdParam, trendDays }),
    enabled: canViewDashboard,
  });

  const data = dashboardQuery.data;
  const currency = tenant?.currency ?? 'BDT';

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('dashboard.welcomeBack', {
          name: user?.name ?? 'User',
          defaultValue: `Welcome back, ${user?.name ?? 'User'}`,
        })}
        description={t('dashboard.subtitle', {
          shop: tenant?.name ?? 'Your shop',
          defaultValue: `${tenant?.name ?? 'Your shop'} · Live sales, cash, dues, and stock overview`,
        })}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {branches.length > 1 ? (
              <Select value={branchFilter} onValueChange={setBranchFilter}>
                <SelectTrigger className="h-9 w-[180px]" aria-label="Dashboard branch filter">
                  <SelectValue placeholder="All Branches" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Branches</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            {hasPermission(Permission.SALES_CREATE) ? (
              <Button asChild size="sm">
                <Link to="/pos">
                  <ShoppingCart className="h-4 w-4" />
                  Open POS
                </Link>
              </Button>
            ) : null}

            {canViewDashboard ? (
              <Button asChild size="sm" variant="outline">
                <Link to="/reports">
                  <BarChart3 className="h-4 w-4" />
                  Reports Hub
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />

      {/* Primary KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Today&apos;s Net Sales
            </CardTitle>
            <Receipt className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            {dashboardQuery.isLoading ? (
              <Skeleton className="h-7 w-28" />
            ) : (
              <div className="text-2xl font-bold text-foreground">
                <MoneyDisplay paisa={data?.today.netSalesPaisa ?? 0} currency={currency} />
              </div>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              {data?.today.salesCount ?? 0}{' '}
              {(data?.today.salesCount ?? 0) === 1 ? 'invoice' : 'invoices'} today
              {(data?.today.returnsPaisa ?? 0) > 0 ? (
                <>
                  {' '}
                  · Returns <MoneyDisplay paisa={data?.today.returnsPaisa ?? 0} currency={currency} />
                </>
              ) : null}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {canViewFinancial ? "Today's Net Profit" : 'Low Stock Alerts'}
            </CardTitle>
            {canViewFinancial ? (
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            )}
          </CardHeader>
          <CardContent>
            {dashboardQuery.isLoading ? (
              <Skeleton className="h-7 w-28" />
            ) : canViewFinancial ? (
              <>
                <div
                  className={`text-2xl font-bold ${
                    (data?.today.profitPaisa ?? 0) < 0 ? 'text-destructive' : 'text-emerald-600'
                  }`}
                >
                  <MoneyDisplay paisa={data?.today.profitPaisa ?? 0} currency={currency} />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Gross <MoneyDisplay paisa={data?.today.grossProfitPaisa ?? 0} currency={currency} />{' '}
                  · Exp <MoneyDisplay paisa={data?.today.expensesPaisa ?? 0} currency={currency} />
                </p>
              </>
            ) : (
              <>
                <div className="text-2xl font-bold tabular-nums">{data?.lowStock.count ?? 0}</div>
                <p className="mt-1 text-xs text-muted-foreground">Items at or below reorder level</p>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Cash in Hand
            </CardTitle>
            <Wallet className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            {dashboardQuery.isLoading ? (
              <Skeleton className="h-7 w-28" />
            ) : canViewFinancial ? (
              <>
                <div className="text-2xl font-bold text-foreground">
                  <MoneyDisplay paisa={data?.cashInHandPaisa ?? 0} currency={currency} />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  All accounts:{' '}
                  <MoneyDisplay
                    paisa={data?.accountsSummary.totalBalancePaisa ?? 0}
                    currency={currency}
                  />
                </p>
              </>
            ) : (
              <>
                <div className="text-sm font-medium text-muted-foreground">Restricted</div>
                <p className="mt-1 text-xs text-muted-foreground">Requires financial permission</p>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Customer Dues (Baki)
            </CardTitle>
            <HandCoins className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            {dashboardQuery.isLoading ? (
              <Skeleton className="h-7 w-28" />
            ) : canViewFinancial ? (
              <>
                <div className="text-2xl font-bold text-amber-600">
                  <MoneyDisplay
                    paisa={data?.dues.totalCustomerReceivablesPaisa ?? 0}
                    currency={currency}
                  />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {data?.dues.customersWithDueCount ?? 0} customers · Payables{' '}
                  <MoneyDisplay
                    paisa={data?.dues.totalSupplierPayablesPaisa ?? 0}
                    currency={currency}
                  />
                </p>
              </>
            ) : (
              <>
                <div className="text-sm font-medium text-muted-foreground">Restricted</div>
                <p className="mt-1 text-xs text-muted-foreground">Requires financial permission</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Trend Chart & Liquidity/Dues Snapshot */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Sales &amp; Profit Trend</CardTitle>
              <CardDescription>
                Daily net sales performance over the last {trendDays} days.
              </CardDescription>
            </div>
            <div className="inline-flex rounded-md border bg-muted p-0.5">
              <Button
                type="button"
                size="sm"
                variant={trendDays === 7 ? 'default' : 'ghost'}
                className="h-7 px-3 text-xs"
                onClick={() => setTrendDays(7)}
              >
                7 Days
              </Button>
              <Button
                type="button"
                size="sm"
                variant={trendDays === 30 ? 'default' : 'ghost'}
                className="h-7 px-3 text-xs"
                onClick={() => setTrendDays(30)}
              >
                30 Days
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {dashboardQuery.isLoading ? (
              <Skeleton className="h-[240px] w-full" />
            ) : (
              <TrendBarChart
                data={data?.salesTrend ?? []}
                currency={currency}
                showProfit={canViewFinancial}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Accounts &amp; Dues Snapshot</CardTitle>
            <CardDescription>Liquid balances, receivables, and quick shortcuts.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {canViewFinancial ? (
              <div className="space-y-2.5 rounded-md border bg-muted/30 p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Cash Accounts</span>
                  <MoneyDisplay
                    paisa={data?.accountsSummary.cashTotalPaisa ?? 0}
                    currency={currency}
                    className="font-medium"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Bank Accounts</span>
                  <MoneyDisplay
                    paisa={data?.accountsSummary.bankTotalPaisa ?? 0}
                    currency={currency}
                    className="font-medium"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Mobile Money</span>
                  <MoneyDisplay
                    paisa={data?.accountsSummary.mobileMoneyTotalPaisa ?? 0}
                    currency={currency}
                    className="font-medium"
                  />
                </div>
                <div className="border-t pt-2 flex items-center justify-between">
                  <span className="text-muted-foreground">Supplier Payables</span>
                  <MoneyDisplay
                    paisa={data?.dues.totalSupplierPayablesPaisa ?? 0}
                    currency={currency}
                    className="font-semibold text-destructive"
                  />
                </div>
              </div>
            ) : null}

            <div className="space-y-2">
              {hasPermission(Permission.EXPENSES_VIEW) ? (
                <Button variant="outline" className="w-full justify-start" asChild>
                  <Link to="/accounts/expenses">
                    <Receipt className="h-4 w-4" />
                    Record or Review Expenses
                  </Link>
                </Button>
              ) : null}
              {hasPermission(Permission.ACCOUNTS_VIEW) ? (
                <Button variant="outline" className="w-full justify-start" asChild>
                  <Link to="/accounts/cash-book">
                    <Landmark className="h-4 w-4" />
                    Open Cash Book &amp; Day Book
                  </Link>
                </Button>
              ) : null}
              {hasPermission(Permission.CUSTOMERS_VIEW) ? (
                <Button variant="outline" className="w-full justify-start" asChild>
                  <Link to="/customers/aging">
                    <HandCoins className="h-4 w-4" />
                    Customer Due Aging
                  </Link>
                </Button>
              ) : null}
              {canViewStock ? (
                <Button variant="outline" className="w-full justify-start" asChild>
                  <Link to="/inventory/levels">
                    <Boxes className="h-4 w-4" />
                    Stock Levels ({data?.lowStock.count ?? 0} Low)
                  </Link>
                </Button>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Top Products & Low Stock Watchlist */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Top Products ({trendDays} Days)</CardTitle>
              <CardDescription>Best-selling items ranked by net revenue.</CardDescription>
            </div>
            {canViewDashboard ? (
              <Button variant="ghost" size="sm" asChild>
                <Link to="/reports">
                  Full report <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {dashboardQuery.isLoading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : (data?.topProducts ?? []).length === 0 ? (
              <EmptyState
                icon={BarChart3}
                title="No sales in this window"
                description="Top performing products will appear here once sales are recorded."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Revenue</TableHead>
                    <TableHead className="text-right">Margin</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data?.topProducts.map((item) => (
                    <TableRow key={item.productId}>
                      <TableCell>
                        <p className="font-medium text-foreground">{item.productName}</p>
                        <p className="text-xs text-muted-foreground">{item.sku}</p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{item.netQuantity}</TableCell>
                      <TableCell className="text-right font-medium">
                        <MoneyDisplay paisa={item.netRevenuePaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                        {item.marginPercent.toFixed(1)}%
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Low Stock Watchlist</CardTitle>
              <CardDescription>
                {data?.lowStock.count ?? 0} active SKUs at or below branch reorder point.
              </CardDescription>
            </div>
            {canViewStock ? (
              <Button variant="ghost" size="sm" asChild>
                <Link to="/inventory/levels">
                  View all <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {dashboardQuery.isLoading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : (data?.lowStock.items ?? []).length === 0 ? (
              <EmptyState
                icon={Boxes}
                title="All stock levels healthy"
                description="No products are currently at or below their reorder point."
              />
            ) : (
              <div className="divide-y">
                {data?.lowStock.items.slice(0, 6).map((item) => (
                  <div
                    key={`${item.productId}-${item.branchId}`}
                    className="flex items-center justify-between py-2.5 text-sm"
                  >
                    <div>
                      <p className="font-medium text-foreground">{item.productName}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.sku} · {item.branchName}
                      </p>
                    </div>
                    <Badge variant={item.currentQuantity <= 0 ? 'destructive' : 'warning'}>
                      {item.currentQuantity} / {item.reorderLevel}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
