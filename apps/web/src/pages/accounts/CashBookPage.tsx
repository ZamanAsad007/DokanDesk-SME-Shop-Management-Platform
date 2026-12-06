import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  MoneyAccountType,
  Permission,
  ReportExportFormat,
  ReportType,
} from '@dokandesk/shared';
import { BookOpen, Calendar, FileSpreadsheet, FileText, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { accountsApi, branchesApi, reportsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { MoneyDisplay } from '@/components/shared/money-display';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { HorizontalBarChart } from '@/components/charts/SimpleCharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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

export function CashBookPage() {
  const { tenant, hasPermission } = useAuth();
  const currency = tenant?.currency ?? 'BDT';

  const todayStr = new Date().toISOString().slice(0, 10);

  // Cash Book state
  const [accountFilter, setAccountFilter] = useState('ALL_CASH');
  const [branchId, setBranchId] = useState('ALL');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - 29);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(todayStr);
  const [cashBookPage, setCashBookPage] = useState(1);

  // Day Book state
  const [dayBookDate, setDayBookDate] = useState(todayStr);

  const accountsQuery = useQuery({
    queryKey: ['accounts', 'money-accounts'],
    queryFn: () => accountsApi.listMoneyAccounts({}),
  });

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: hasPermission(Permission.BRANCHES_VIEW),
  });

  const activeBranchParam = branchId === 'ALL' ? undefined : branchId;
  const resolvedAccountType =
    accountFilter === 'ALL_CASH'
      ? MoneyAccountType.CASH
      : accountFilter === 'ALL_BANK'
        ? MoneyAccountType.BANK
        : accountFilter === 'ALL_MOBILE'
          ? MoneyAccountType.MOBILE_MONEY
          : undefined;
  const resolvedAccountId =
    accountFilter.startsWith('ALL_') ? undefined : accountFilter;

  const cashBookQuery = useQuery({
    queryKey: [
      'accounts',
      'cash-book',
      { accountFilter, branchId, startDate, endDate, cashBookPage },
    ],
    queryFn: () =>
      accountsApi.getCashBook({
        accountId: resolvedAccountId,
        accountType: resolvedAccountType,
        branchId: activeBranchParam,
        startDate: startDate ? `${startDate}T00:00:00.000Z` : undefined,
        endDate: endDate ? `${endDate}T23:59:59.999Z` : undefined,
        page: cashBookPage,
        limit: 20,
      }),
  });

  const dayBookQuery = useQuery({
    queryKey: ['accounts', 'day-book', { dayBookDate, branchId }],
    queryFn: () =>
      accountsApi.getDayBook({
        date: dayBookDate || undefined,
        branchId: activeBranchParam,
      }),
  });

  const pnlQuery = useQuery({
    queryKey: ['accounts', 'pnl', { branchId, startDate, endDate }],
    queryFn: () =>
      accountsApi.getSimplePnl({
        branchId: activeBranchParam,
        startDate: startDate ? `${startDate}T00:00:00.000Z` : undefined,
        endDate: endDate ? `${endDate}T23:59:59.999Z` : undefined,
      }),
  });

  const exportCashBookMutation = useMutation({
    mutationFn: (format: ReportExportFormat) =>
      reportsApi.createExport({
        reportType: ReportType.CASH_BOOK,
        format,
        filters: {
          accountId: resolvedAccountId,
          branchId: activeBranchParam,
          startDate: startDate ? new Date(`${startDate}T00:00:00.000Z`) : undefined,
          endDate: endDate ? new Date(`${endDate}T23:59:59.999Z`) : undefined,
        },
      }),
    onSuccess: (job) => {
      toast.success(`Cash Book ${job.format} export queued. Download from Reports Hub.`);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to queue Cash Book export'));
    },
  });

  const cashBook = cashBookQuery.data;
  const dayBook = dayBookQuery.data;
  const pnl = pnlQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cash Book, Day Book & P&L"
        description="Inspect opening/closing balances, daily consolidated cash flow, and profit & loss."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={exportCashBookMutation.isPending}
              onClick={() => exportCashBookMutation.mutate(ReportExportFormat.CSV)}
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              Export Cash Book CSV
            </Button>
            <Button
              size="sm"
              disabled={exportCashBookMutation.isPending}
              onClick={() => exportCashBookMutation.mutate(ReportExportFormat.PDF)}
            >
              <FileText className="h-4 w-4" />
              Export Cash Book PDF
            </Button>
          </div>
        }
      />

      {/* Shared Branch & Period Filter Bar */}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
        <div className="space-y-1">
          <Label htmlFor="cb-branch" className="text-xs">
            Branch
          </Label>
          <Select
            value={branchId}
            onValueChange={(v) => {
              setBranchId(v);
              setCashBookPage(1);
            }}
          >
            <SelectTrigger id="cb-branch" className="w-[170px]">
              <SelectValue placeholder="All Branches" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Branches</SelectItem>
              {(branchesQuery.data ?? []).map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="cb-account" className="text-xs">
            Account / Type (Cash Book)
          </Label>
          <Select
            value={accountFilter}
            onValueChange={(v) => {
              setAccountFilter(v);
              setCashBookPage(1);
            }}
          >
            <SelectTrigger id="cb-account" className="w-[210px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL_CASH">All Cash Accounts</SelectItem>
              <SelectItem value="ALL_BANK">All Bank Accounts</SelectItem>
              <SelectItem value="ALL_MOBILE">All Mobile Money</SelectItem>
              {(accountsQuery.data?.accounts ?? []).map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name} ({a.type.replace('_', ' ')})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="cb-start" className="text-xs">
            From Date
          </Label>
          <Input
            id="cb-start"
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setCashBookPage(1);
            }}
            className="w-[150px]"
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="cb-end" className="text-xs">
            To Date
          </Label>
          <Input
            id="cb-end"
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setCashBookPage(1);
            }}
            className="w-[150px]"
          />
        </div>
      </div>

      <Tabs defaultValue="cash-book">
        <TabsList>
          <TabsTrigger value="cash-book">
            <BookOpen className="mr-1.5 h-4 w-4" />
            Cash Book
          </TabsTrigger>
          <TabsTrigger value="day-book">
            <Calendar className="mr-1.5 h-4 w-4" />
            Day Book
          </TabsTrigger>
          <TabsTrigger value="pnl">
            <TrendingUp className="mr-1.5 h-4 w-4" />
            Simple P&amp;L
          </TabsTrigger>
        </TabsList>

        {/* CASH BOOK TAB */}
        <TabsContent value="cash-book" className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Card>
              <CardHeader className="pb-1.5">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Opening Balance
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-bold">
                  <MoneyDisplay
                    paisa={cashBook?.summary.openingBalancePaisa ?? 0}
                    currency={currency}
                  />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1.5">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Total Inflows
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-bold text-emerald-600">
                  <MoneyDisplay
                    paisa={cashBook?.summary.totalInflowPaisa ?? 0}
                    currency={currency}
                  />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1.5">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Total Outflows
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-bold text-destructive">
                  <MoneyDisplay
                    paisa={cashBook?.summary.totalOutflowPaisa ?? 0}
                    currency={currency}
                  />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1.5">
                <CardTitle className="text-xs font-medium text-muted-foreground">Net Change</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-bold">
                  <MoneyDisplay
                    paisa={cashBook?.summary.netChangePaisa ?? 0}
                    currency={currency}
                  />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1.5">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Closing Balance
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-bold text-primary">
                  <MoneyDisplay
                    paisa={cashBook?.summary.closingBalancePaisa ?? 0}
                    currency={currency}
                  />
                </div>
              </CardContent>
            </Card>
          </div>

          {cashBookQuery.isLoading ? (
            <TableSkeleton rows={6} columns={6} />
          ) : (cashBook?.entries ?? []).length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title="No cash book entries"
              description="Transactions recorded via POS, expenses, collections, or transfers will appear here."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Occurred At</TableHead>
                    <TableHead>Account</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Notes / Ref</TableHead>
                    <TableHead className="text-right">Inflow / Outflow</TableHead>
                    <TableHead className="text-right">Balance After</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cashBook?.entries.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(entry.occurred_at)}
                      </TableCell>
                      <TableCell className="text-sm font-medium">
                        {entry.account?.name ?? '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant={entry.direction === 'INFLOW' ? 'success' : 'secondary'}>
                          {entry.type}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {entry.notes || entry.reference_type || '—'}
                      </TableCell>
                      <TableCell
                        className={`text-right font-medium ${
                          entry.direction === 'INFLOW' ? 'text-emerald-600' : 'text-destructive'
                        }`}
                      >
                        {entry.direction === 'INFLOW' ? '+' : '-'}
                        <MoneyDisplay paisa={entry.amount_paisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right font-semibold">
                        <MoneyDisplay paisa={entry.balance_after_paisa} currency={currency} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="p-4 pt-2">
                <PaginationControls meta={cashBook?.meta} onPageChange={setCashBookPage} />
              </div>
            </div>
          )}
        </TabsContent>

        {/* DAY BOOK TAB */}
        <TabsContent value="day-book" className="mt-4 space-y-4">
          <div className="flex items-end gap-3 rounded-lg border bg-card p-4">
            <div className="space-y-1">
              <Label htmlFor="daybook-date" className="text-xs">
                Day Book Date
              </Label>
              <Input
                id="daybook-date"
                type="date"
                value={dayBookDate}
                onChange={(e) => setDayBookDate(e.target.value)}
                className="w-[170px]"
              />
            </div>
          </div>

          {dayBookQuery.isLoading ? (
            <TableSkeleton rows={4} columns={4} />
          ) : dayBook ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-1.5">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Sales ({dayBook.sales.count})
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-xl font-bold">
                      <MoneyDisplay paisa={dayBook.sales.totalPaisa} currency={currency} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Paid <MoneyDisplay paisa={dayBook.sales.paidPaisa} currency={currency} /> · Due{' '}
                      <MoneyDisplay paisa={dayBook.sales.duePaisa} currency={currency} />
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-1.5">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Customer Collections ({dayBook.customerCollections.count})
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-xl font-bold text-emerald-600">
                      <MoneyDisplay
                        paisa={dayBook.customerCollections.totalPaisa}
                        currency={currency}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Returns ({dayBook.saleReturns.count}):{' '}
                      <MoneyDisplay paisa={dayBook.saleReturns.totalPaisa} currency={currency} />
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-1.5">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Expenses ({dayBook.expenses.count}) &amp; Supplier Payments
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-xl font-bold text-destructive">
                      <MoneyDisplay paisa={dayBook.expenses.totalPaisa} currency={currency} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Supplier Paid ({dayBook.supplierPayments.count}):{' '}
                      <MoneyDisplay
                        paisa={dayBook.supplierPayments.totalPaisa}
                        currency={currency}
                      />
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-1.5">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Net Cash Flow
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div
                      className={`text-xl font-bold ${
                        dayBook.cashFlow.netCashFlowPaisa >= 0
                          ? 'text-emerald-600'
                          : 'text-destructive'
                      }`}
                    >
                      <MoneyDisplay
                        paisa={dayBook.cashFlow.netCashFlowPaisa}
                        currency={currency}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      In <MoneyDisplay paisa={dayBook.cashFlow.totalInflowsPaisa} currency={currency} />{' '}
                      · Out{' '}
                      <MoneyDisplay paisa={dayBook.cashFlow.totalOutflowsPaisa} currency={currency} />
                    </p>
                  </CardContent>
                </Card>
              </div>

              {dayBook.transactions.length === 0 ? (
                <EmptyState
                  icon={Calendar}
                  title="No cash transactions on this day"
                  description="Pick another date or branch to inspect daily transactions."
                />
              ) : (
                <div className="rounded-lg border bg-card">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Time</TableHead>
                        <TableHead>Account</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Notes</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {dayBook.transactions.map((tx) => (
                        <TableRow key={tx.id}>
                          <TableCell className="text-xs text-muted-foreground">
                            {formatDateTime(tx.occurred_at)}
                          </TableCell>
                          <TableCell className="font-medium">{tx.account?.name ?? '—'}</TableCell>
                          <TableCell>
                            <Badge variant={tx.direction === 'INFLOW' ? 'success' : 'secondary'}>
                              {tx.type}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs">{tx.notes || '—'}</TableCell>
                          <TableCell
                            className={`text-right font-medium ${
                              tx.direction === 'INFLOW' ? 'text-emerald-600' : 'text-destructive'
                            }`}
                          >
                            {tx.direction === 'INFLOW' ? '+' : '-'}
                            <MoneyDisplay paisa={tx.amount_paisa} currency={currency} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          ) : null}
        </TabsContent>

        {/* SIMPLE P&L TAB */}
        <TabsContent value="pnl" className="mt-4 space-y-4">
          {pnlQuery.isLoading ? (
            <TableSkeleton rows={5} columns={2} />
          ) : pnl ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Simple Profit &amp; Loss</CardTitle>
                  <CardDescription>
                    Revenue (excl. VAT) minus COGS and operating expenses for the selected period.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Gross Sales (excl. VAT)</span>
                    <MoneyDisplay paisa={pnl.grossSalesPaisa} currency={currency} />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Less: Sale Returns</span>
                    <span className="text-destructive">
                      -<MoneyDisplay paisa={pnl.saleReturnsPaisa} currency={currency} />
                    </span>
                  </div>
                  <div className="flex justify-between border-t pt-2 font-semibold">
                    <span>Net Revenue</span>
                    <MoneyDisplay paisa={pnl.netRevenuePaisa} currency={currency} />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Less: COGS</span>
                    <span className="text-destructive">
                      -<MoneyDisplay paisa={pnl.cogsPaisa} currency={currency} />
                    </span>
                  </div>
                  <div className="flex justify-between border-t pt-2 font-semibold">
                    <span>Gross Profit ({pnl.grossMarginPercent.toFixed(1)}%)</span>
                    <MoneyDisplay paisa={pnl.grossProfitPaisa} currency={currency} />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Less: Operating Expenses</span>
                    <span className="text-destructive">
                      -<MoneyDisplay paisa={pnl.expensesPaisa} currency={currency} />
                    </span>
                  </div>
                  <div className="flex justify-between border-t pt-2 text-base font-bold">
                    <span>Net Profit ({pnl.netMarginPercent.toFixed(1)}%)</span>
                    <span className={pnl.netProfitPaisa >= 0 ? 'text-emerald-600' : 'text-destructive'}>
                      <MoneyDisplay paisa={pnl.netProfitPaisa} currency={currency} />
                    </span>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Expenses Breakdown</CardTitle>
                  <CardDescription>Operating expense totals by category.</CardDescription>
                </CardHeader>
                <CardContent>
                  <HorizontalBarChart
                    currency={currency}
                    barClassName="bg-amber-500"
                    items={pnl.expensesByCategory.map((e) => ({
                      label: e.categoryName,
                      valuePaisa: e.totalPaisa,
                    }))}
                  />
                </CardContent>
              </Card>
            </div>
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  );
}
