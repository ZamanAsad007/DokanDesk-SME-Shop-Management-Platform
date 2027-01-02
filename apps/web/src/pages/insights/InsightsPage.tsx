import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { InsightSignalType, Permission, ThresholdUnit } from '@dokandesk/shared';
import {
  AlertTriangle,
  Bell,
  Boxes,
  CheckCircle2,
  Mail,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, insightsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatCurrency } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const SEVERITY_BADGE: Record<
  string,
  'default' | 'secondary' | 'destructive' | 'warning' | 'success' | 'outline'
> = {
  CRITICAL: 'destructive',
  HIGH: 'warning',
  MEDIUM: 'secondary',
  LOW: 'outline',
};

const URGENCY_BADGE: Record<
  string,
  'default' | 'secondary' | 'destructive' | 'warning' | 'success' | 'outline'
> = {
  CRITICAL: 'destructive',
  HIGH: 'warning',
  MEDIUM: 'secondary',
  OK: 'success',
};

const ALERT_STATUS_BADGE: Record<
  string,
  'default' | 'secondary' | 'destructive' | 'warning' | 'success' | 'outline'
> = {
  OPEN: 'destructive',
  ACKNOWLEDGED: 'warning',
  RESOLVED: 'success',
  DISMISSED: 'outline',
};

export function InsightsPage() {
  const { tenant, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = tenant?.currency ?? 'BDT';

  const canManageInsights = hasPermission(Permission.INSIGHTS_MANAGE);
  const canSendDigest =
    canManageInsights || hasPermission(Permission.SETTINGS_MANAGE);

  const [activeTab, setActiveTab] = useState('abc');
  const [branchId, setBranchId] = useState<string>('ALL');
  const [lookbackDays, setLookbackDays] = useState<number>(30);
  const [abcMetric, setAbcMetric] = useState<'revenue' | 'profit' | 'quantity'>('revenue');
  const [agingFilter, setAgingFilter] = useState<
    'ALL' | 'ACTIVE_0_30' | 'SLOW_31_60' | 'AGING_61_90' | 'DEAD_90_PLUS'
  >('ALL');
  const [onlyReorderNeeded, setOnlyReorderNeeded] = useState<boolean>(false);
  const [leadTimeDays, setLeadTimeDays] = useState<number>(7);
  const [safetyDays, setSafetyDays] = useState<number>(7);
  const [alertStatusFilter, setAlertStatusFilter] = useState<
    'ALL' | 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED'
  >('ALL');

  // Create rule dialog state
  const [createRuleOpen, setCreateRuleOpen] = useState(false);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleSignal, setNewRuleSignal] = useState<string>(InsightSignalType.EXCESSIVE_VOIDS);
  const [newRuleSeverity, setNewRuleSeverity] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>(
    'HIGH',
  );
  const [newRuleThreshold, setNewRuleThreshold] = useState<string>('8');
  const [newRuleUnit, setNewRuleUnit] = useState<'PERCENT' | 'COUNT' | 'PAISA' | 'HOURS'>(
    ThresholdUnit.PERCENT,
  );

  const activeBranchParam = branchId === 'ALL' ? undefined : branchId;

  const dateWindow = useMemo(() => {
    const end = new Date();
    const start = new Date(end.getTime() - lookbackDays * 24 * 60 * 60 * 1000);
    return {
      startDate: start.toISOString(),
      endDate: end.toISOString(),
    };
  }, [lookbackDays]);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: hasPermission(Permission.BRANCHES_VIEW),
  });

  const abcQuery = useQuery({
    queryKey: ['insights', 'abc', activeBranchParam, lookbackDays, abcMetric],
    queryFn: () =>
      insightsApi.getAbc({
        branchId: activeBranchParam,
        startDate: dateWindow.startDate,
        endDate: dateWindow.endDate,
        metric: abcMetric,
      }),
  });

  const marginsQuery = useQuery({
    queryKey: ['insights', 'margins', activeBranchParam, lookbackDays],
    queryFn: () =>
      insightsApi.getMargins({
        branchId: activeBranchParam,
        startDate: dateWindow.startDate,
        endDate: dateWindow.endDate,
        minMarginPercent: 10,
      }),
  });

  const agingQuery = useQuery({
    queryKey: ['insights', 'stock-aging', activeBranchParam, agingFilter],
    queryFn: () =>
      insightsApi.getStockAging({
        branchId: activeBranchParam,
        bucket: agingFilter === 'ALL' ? undefined : agingFilter,
      }),
  });

  const forecastQuery = useQuery({
    queryKey: [
      'insights',
      'forecast',
      activeBranchParam,
      leadTimeDays,
      safetyDays,
      onlyReorderNeeded,
    ],
    queryFn: () =>
      insightsApi.getForecast({
        branchId: activeBranchParam,
        lookbackDays: 56,
        leadTimeDays,
        safetyDays,
        onlyReorderNeeded,
      }),
  });

  const basketQuery = useQuery({
    queryKey: ['insights', 'basket', activeBranchParam, lookbackDays],
    queryFn: () =>
      insightsApi.getBasket({
        branchId: activeBranchParam,
        startDate: dateWindow.startDate,
        endDate: dateWindow.endDate,
        minSupportCount: 2,
        minConfidence: 0.1,
        minLift: 1.0,
      }),
  });

  const anomaliesQuery = useQuery({
    queryKey: ['insights', 'anomalies', activeBranchParam, lookbackDays],
    queryFn: () =>
      insightsApi.getCashierAnomalies({
        branchId: activeBranchParam,
        days: lookbackDays,
      }),
  });

  const rulesQuery = useQuery({
    queryKey: ['insights', 'alert-rules'],
    queryFn: () => insightsApi.listAlertRules(),
  });

  const alertsQuery = useQuery({
    queryKey: ['insights', 'alerts', alertStatusFilter],
    queryFn: () =>
      insightsApi.listAlerts({
        status: alertStatusFilter === 'ALL' ? undefined : alertStatusFilter,
        limit: 50,
      }),
  });

  const evaluateMutation = useMutation({
    mutationFn: () => insightsApi.evaluateAlerts({ branchId: activeBranchParam }),
    onSuccess: (res) => {
      toast.success(
        `Evaluated ${res.evaluatedRules} rules: ${res.signalsDetected} signal(s) detected, ${res.newAlertsCreated} new alert(s) created.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['insights', 'alerts'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to evaluate alert rules')),
  });

  const sendDigestMutation = useMutation({
    mutationFn: () => insightsApi.sendWeeklyDigest({ branchId: activeBranchParam }),
    onSuccess: (res) => {
      toast.success(
        `Weekly Insights Digest sent to ${res.emailsSent} recipient(s) (${res.weekLabel}).`,
      );
      void queryClient.invalidateQueries({ queryKey: ['insights', 'alerts'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to send weekly digest')),
  });

  const toggleRuleMutation = useMutation({
    mutationFn: ({ id, isEnabled }: { id: string; isEnabled: boolean }) =>
      insightsApi.updateAlertRule(id, { isEnabled }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['insights', 'alert-rules'] });
      void queryClient.invalidateQueries({ queryKey: ['insights', 'anomalies'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update alert rule')),
  });

  const createRuleMutation = useMutation({
    mutationFn: () =>
      insightsApi.createAlertRule({
        name: newRuleName.trim(),
        signalType: newRuleSignal,
        severity: newRuleSeverity,
        thresholdValue: Number(newRuleThreshold),
        thresholdUnit: newRuleUnit,
        lookbackDays: 7,
      }),
    onSuccess: () => {
      toast.success('Alert rule created');
      setCreateRuleOpen(false);
      setNewRuleName('');
      void queryClient.invalidateQueries({ queryKey: ['insights', 'alert-rules'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create alert rule')),
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (id: string) => insightsApi.deleteAlertRule(id),
    onSuccess: () => {
      toast.success('Alert rule deleted');
      void queryClient.invalidateQueries({ queryKey: ['insights', 'alert-rules'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to delete alert rule')),
  });

  const updateAlertStatusMutation = useMutation({
    mutationFn: ({
      id,
      status,
    }: {
      id: string;
      status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED';
    }) => insightsApi.updateAlertStatus(id, { status }),
    onSuccess: () => {
      toast.success('Alert status updated');
      void queryClient.invalidateQueries({ queryKey: ['insights', 'alerts'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update alert')),
  });

  const classASummary = abcQuery.data?.summaryByClass.find((s) => s.abcClass === 'A');
  const openAlertsCount =
    alertsQuery.data?.data.filter((a) => a.status === 'OPEN').length ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Insights & Fraud Signals"
        description="Pareto ABC analysis, product margins, slow/dead stock aging, basket associations, seasonality demand forecasting, and cashier anomaly alerts."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {branchesQuery.data && branchesQuery.data.length > 1 ? (
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger className="h-9 w-[170px]" aria-label="Branch filter">
                  <SelectValue placeholder="All Branches" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Branches</SelectItem>
                  {branchesQuery.data.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            <Select
              value={String(lookbackDays)}
              onValueChange={(v) => setLookbackDays(Number(v))}
            >
              <SelectTrigger className="h-9 w-[140px]" aria-label="Lookback window">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">Last 7 days</SelectItem>
                <SelectItem value="14">Last 14 days</SelectItem>
                <SelectItem value="30">Last 30 days</SelectItem>
                <SelectItem value="90">Last 90 days</SelectItem>
              </SelectContent>
            </Select>

            {canManageInsights ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => evaluateMutation.mutate()}
                disabled={evaluateMutation.isPending}
              >
                <RefreshCw className="h-4 w-4" />
                {evaluateMutation.isPending ? 'Evaluating...' : 'Evaluate Rules'}
              </Button>
            ) : null}

            {canSendDigest ? (
              <Button
                size="sm"
                onClick={() => sendDigestMutation.mutate()}
                disabled={sendDigestMutation.isPending}
              >
                <Mail className="h-4 w-4" />
                {sendDigestMutation.isPending ? 'Sending...' : 'Send Weekly Digest'}
              </Button>
            ) : null}
          </div>
        }
      />

      {/* Top KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Class A Share</span>
              <TrendingUp className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {classASummary ? `${classASummary.metricSharePercent}%` : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {classASummary ? `${classASummary.skuCount} top SKU(s) driving value` : 'Loading...'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Weighted Gross Margin</span>
              <Sparkles className="h-4 w-4 text-emerald-600" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {marginsQuery.data ? `${marginsQuery.data.summary.weightedMarginPercent}%` : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {marginsQuery.data
              ? `${marginsQuery.data.summary.lowMarginCount} low-margin · ${marginsQuery.data.summary.lossMakingCount} loss-making`
              : 'Loading...'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Slow & Dead Stock</span>
              <Boxes className="h-4 w-4 text-amber-600" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {agingQuery.data ? (
                <MoneyDisplay paisa={agingQuery.data.slowAndDeadValuePaisa} currency={currency} />
              ) : (
                '—'
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {agingQuery.data ? `${agingQuery.data.totalSkus} stocked SKU(s) analyzed` : 'Loading...'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Reorder Suggestions</span>
              <ShoppingBag className="h-4 w-4 text-blue-600" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {forecastQuery.data ? forecastQuery.data.summary.reorderNeededCount : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {forecastQuery.data
              ? `${forecastQuery.data.summary.criticalCount} critical · ${forecastQuery.data.summary.highCount} high`
              : 'Loading...'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Cashier Anomalies</span>
              <ShieldAlert className="h-4 w-4 text-destructive" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {anomaliesQuery.data ? anomaliesQuery.data.signals.length : '—'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {openAlertsCount} open alert(s) in inbox
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1">
          <TabsTrigger value="abc">ABC & Margins</TabsTrigger>
          <TabsTrigger value="aging">Stock Aging & Forecast</TabsTrigger>
          <TabsTrigger value="basket">Basket Analysis</TabsTrigger>
          <TabsTrigger value="anomalies">Cashier Anomalies</TabsTrigger>
          <TabsTrigger value="alerts">
            Alert Rules & Inbox
            {openAlertsCount > 0 ? (
              <Badge variant="destructive" className="ml-1.5 h-4 px-1 text-[10px]">
                {openAlertsCount}
              </Badge>
            ) : null}
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: ABC & MARGINS */}
        <TabsContent value="abc" className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>ABC (Pareto) Product Classification</CardTitle>
                <CardDescription>
                  Class A: top 80% cumulative value · Class B: next 15% · Class C: bottom 5%.
                </CardDescription>
              </div>
              <Select
                value={abcMetric}
                onValueChange={(v) => setAbcMetric(v as 'revenue' | 'profit' | 'quantity')}
              >
                <SelectTrigger className="h-8 w-[160px]" aria-label="ABC metric">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="revenue">By Net Revenue</SelectItem>
                  <SelectItem value="profit">By Gross Profit</SelectItem>
                  <SelectItem value="quantity">By Quantity Sold</SelectItem>
                </SelectContent>
              </Select>
            </CardHeader>
            <CardContent className="space-y-4">
              {abcQuery.isLoading ? (
                <TableSkeleton rows={5} columns={7} />
              ) : !abcQuery.data || abcQuery.data.items.length === 0 ? (
                <EmptyState
                  icon={TrendingUp}
                  title="No sales data in this period"
                  description="Complete sales in POS to generate Pareto ABC classification."
                />
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {abcQuery.data.summaryByClass.map((cls) => (
                      <div key={cls.abcClass} className="rounded-md border p-3">
                        <div className="flex items-center justify-between">
                          <Badge
                            variant={
                              cls.abcClass === 'A'
                                ? 'success'
                                : cls.abcClass === 'B'
                                  ? 'warning'
                                  : 'outline'
                            }
                          >
                            Class {cls.abcClass}
                          </Badge>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {cls.skuCount} SKUs ({cls.skuSharePercent}%)
                          </span>
                        </div>
                        <p className="mt-2 text-lg font-bold tabular-nums">
                          {cls.metricSharePercent}% share
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Revenue:{' '}
                          <MoneyDisplay paisa={cls.netRevenuePaisa} currency={currency} />
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>#</TableHead>
                          <TableHead>Product</TableHead>
                          <TableHead>Category</TableHead>
                          <TableHead className="text-right">Qty Sold</TableHead>
                          <TableHead className="text-right">Net Revenue</TableHead>
                          <TableHead className="text-right">Gross Profit</TableHead>
                          <TableHead className="text-right">Margin</TableHead>
                          <TableHead className="text-right">Cum. %</TableHead>
                          <TableHead>Class</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {abcQuery.data.items.slice(0, 50).map((item) => (
                          <TableRow key={item.productId}>
                            <TableCell className="tabular-nums text-muted-foreground">
                              {item.rank}
                            </TableCell>
                            <TableCell>
                              <div className="font-medium">{item.productName}</div>
                              <div className="text-xs text-muted-foreground">{item.sku}</div>
                            </TableCell>
                            <TableCell>{item.categoryName}</TableCell>
                            <TableCell className="text-right tabular-nums">
                              {item.quantitySold}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              <MoneyDisplay paisa={item.netRevenuePaisa} currency={currency} />
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              <MoneyDisplay paisa={item.grossProfitPaisa} currency={currency} />
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {item.marginPercent}%
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {item.cumulativePercent}%
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  item.abcClass === 'A'
                                    ? 'success'
                                    : item.abcClass === 'B'
                                      ? 'warning'
                                      : 'outline'
                                }
                              >
                                {item.abcClass}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Margin Analysis (Low & Negative Margin Alerts)</CardTitle>
              <CardDescription>
                Highlights products with gross margin below 10% or negative profitability after discounts.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {marginsQuery.isLoading ? (
                <TableSkeleton rows={4} columns={6} />
              ) : !marginsQuery.data || marginsQuery.data.items.length === 0 ? (
                <EmptyState
                  icon={Sparkles}
                  title="No product margin data"
                  description="Sales in the selected period will appear here."
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead className="text-right">Net Revenue</TableHead>
                        <TableHead className="text-right">COGS</TableHead>
                        <TableHead className="text-right">Discounts</TableHead>
                        <TableHead className="text-right">Gross Profit</TableHead>
                        <TableHead className="text-right">Margin %</TableHead>
                        <TableHead className="text-right">Return %</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {marginsQuery.data.items.slice(0, 50).map((item) => (
                        <TableRow key={item.productId}>
                          <TableCell>
                            <div className="font-medium">{item.productName}</div>
                            <div className="text-xs text-muted-foreground">{item.categoryName}</div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            <MoneyDisplay paisa={item.netRevenuePaisa} currency={currency} />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            <MoneyDisplay paisa={item.cogsPaisa} currency={currency} />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            <MoneyDisplay paisa={item.discountGivenPaisa} currency={currency} />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            <MoneyDisplay paisa={item.grossProfitPaisa} currency={currency} />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {item.marginPercent}%
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {item.returnRatePercent}%
                          </TableCell>
                          <TableCell>
                            {item.isLossMaking ? (
                              <Badge variant="destructive">Loss</Badge>
                            ) : item.isLowMargin ? (
                              <Badge variant="warning">Low Margin</Badge>
                            ) : (
                              <Badge variant="success">Healthy</Badge>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: STOCK AGING & DEMAND FORECAST */}
        <TabsContent value="aging" className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Slow & Dead Stock Aging</CardTitle>
                <CardDescription>
                  Click a bucket card to filter stocked SKUs by days since last sale.
                </CardDescription>
              </div>
              {agingFilter !== 'ALL' ? (
                <Button variant="outline" size="sm" onClick={() => setAgingFilter('ALL')}>
                  Show All Buckets
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-4">
              {agingQuery.isLoading ? (
                <TableSkeleton rows={4} columns={6} />
              ) : !agingQuery.data ? null : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {agingQuery.data.buckets.map((b) => (
                      <button
                        key={b.bucket}
                        type="button"
                        onClick={() =>
                          setAgingFilter(agingFilter === b.bucket ? 'ALL' : b.bucket)
                        }
                        className={`rounded-md border p-3 text-left transition-colors ${
                          agingFilter === b.bucket
                            ? 'border-primary bg-primary/5'
                            : 'hover:bg-muted/40'
                        }`}
                      >
                        <p className="text-xs font-medium text-muted-foreground">{b.label}</p>
                        <p className="mt-1 text-lg font-bold tabular-nums">
                          {formatCurrency(b.costValuationPaisa, currency)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {b.skuCount} SKUs · {b.shareOfValuePercent}% of cost value
                        </p>
                      </button>
                    ))}
                  </div>

                  {agingQuery.data.items.length === 0 ? (
                    <EmptyState
                      icon={Boxes}
                      title="No items in this aging bucket"
                      description="Stocked products matching your filter will appear here."
                    />
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Product</TableHead>
                            <TableHead>Branch</TableHead>
                            <TableHead className="text-right">On Hand</TableHead>
                            <TableHead className="text-right">Cost Value</TableHead>
                            <TableHead className="text-right">Days Idle</TableHead>
                            <TableHead className="text-right">Velocity / Day</TableHead>
                            <TableHead>Bucket</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {agingQuery.data.items.slice(0, 50).map((item) => (
                            <TableRow key={`${item.branchId}-${item.productId}`}>
                              <TableCell>
                                <div className="font-medium">{item.productName}</div>
                                <div className="text-xs text-muted-foreground">
                                  {item.sku} {item.neverSold ? '· Never Sold' : ''}
                                </div>
                              </TableCell>
                              <TableCell>{item.branchName}</TableCell>
                              <TableCell className="text-right tabular-nums">
                                {item.currentQuantity}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                <MoneyDisplay paisa={item.costValuationPaisa} currency={currency} />
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {item.daysSinceLastActivity}d
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {item.velocityPerDay}
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant={
                                    item.agingBucket === 'DEAD_90_PLUS'
                                      ? 'destructive'
                                      : item.agingBucket === 'AGING_61_90'
                                        ? 'warning'
                                        : item.agingBucket === 'SLOW_31_60'
                                          ? 'secondary'
                                          : 'success'
                                  }
                                >
                                  {item.agingBucket}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Seasonality-Aware Demand Forecast & Reorder Suggestions</CardTitle>
                <CardDescription>
                  Weighted moving average adjusted by day-of-week seasonality across a 56-day lookback.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5 text-xs">
                  <Label htmlFor="lead-days">Lead (d)</Label>
                  <Input
                    id="lead-days"
                    type="number"
                    min={1}
                    max={60}
                    className="h-8 w-16 text-xs"
                    value={leadTimeDays}
                    onChange={(e) => setLeadTimeDays(Math.max(1, Number(e.target.value) || 7))}
                  />
                </div>
                <div className="flex items-center gap-1.5 text-xs">
                  <Label htmlFor="safety-days">Safety (d)</Label>
                  <Input
                    id="safety-days"
                    type="number"
                    min={0}
                    max={60}
                    className="h-8 w-16 text-xs"
                    value={safetyDays}
                    onChange={(e) => setSafetyDays(Math.max(0, Number(e.target.value) || 0))}
                  />
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <Switch
                    id="reorder-only"
                    checked={onlyReorderNeeded}
                    onCheckedChange={setOnlyReorderNeeded}
                  />
                  <Label htmlFor="reorder-only">Reorder needed only</Label>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {forecastQuery.isLoading ? (
                <TableSkeleton rows={5} columns={7} />
              ) : !forecastQuery.data || forecastQuery.data.items.length === 0 ? (
                <EmptyState
                  icon={ShoppingBag}
                  title="No forecast items found"
                  description="Active products and sales history will populate demand forecasts."
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead className="text-right">Available</TableHead>
                        <TableHead className="text-right">Forecast ({forecastQuery.data.horizonDays}d)</TableHead>
                        <TableHead className="text-right">Days Left</TableHead>
                        <TableHead>Peak Day</TableHead>
                        <TableHead className="text-right">Suggested Order</TableHead>
                        <TableHead className="text-right">Est. Cost</TableHead>
                        <TableHead>Urgency</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {forecastQuery.data.items.slice(0, 50).map((item) => (
                        <TableRow key={item.productId}>
                          <TableCell>
                            <div className="font-medium">{item.productName}</div>
                            <div className="text-xs text-muted-foreground">{item.sku}</div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {item.currentStock}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {item.forecastedHorizonDemand}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {item.daysOfStockRemaining !== null ? `${item.daysOfStockRemaining}d` : '∞'}
                          </TableCell>
                          <TableCell>{item.peakDayOfWeek}</TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {item.suggestedOrderQty}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            <MoneyDisplay paisa={item.estimatedOrderCostPaisa} currency={currency} />
                          </TableCell>
                          <TableCell>
                            <Badge variant={URGENCY_BADGE[item.urgency] ?? 'outline'}>
                              {item.urgency}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: BASKET ANALYSIS */}
        <TabsContent value="basket" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Basket Analysis ("Frequently Bought Together")</CardTitle>
              <CardDescription>
                Powers live cross-sell suggestions inside the POS Terminal cart.{' '}
                {basketQuery.data
                  ? `Analyzed ${basketQuery.data.totalBaskets} baskets (${basketQuery.data.multiItemBaskets} multi-item).`
                  : ''}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {basketQuery.isLoading ? (
                <TableSkeleton rows={5} columns={5} />
              ) : !basketQuery.data || basketQuery.data.rules.length === 0 ? (
                <EmptyState
                  icon={ShoppingBag}
                  title="No strong basket pairs yet"
                  description="As customers purchase multiple items together, association rules (support, confidence, lift) will appear here."
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>When Customer Buys</TableHead>
                        <TableHead>Frequently Bought With</TableHead>
                        <TableHead className="text-right">Co-Occurrences</TableHead>
                        <TableHead className="text-right">Confidence</TableHead>
                        <TableHead className="text-right">Lift</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {basketQuery.data.rules.map((r) => (
                        <TableRow key={`${r.sourceProductId}-${r.targetProductId}`}>
                          <TableCell>
                            <div className="font-medium">{r.sourceProductName}</div>
                            <div className="text-xs text-muted-foreground">{r.sourceSku}</div>
                          </TableCell>
                          <TableCell>
                            <div className="font-medium">{r.targetProductName}</div>
                            <div className="text-xs text-muted-foreground">{r.targetSku}</div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {r.coOccurrenceCount}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {(r.confidence * 100).toFixed(1)}%
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            <Badge variant={r.lift >= 1.5 ? 'success' : 'secondary'}>
                              {r.lift.toFixed(2)}x
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: CASHIER ANOMALIES */}
        <TabsContent value="anomalies" className="space-y-6">
          {anomaliesQuery.data ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Team Avg Void Rate</p>
                <p className="text-lg font-bold tabular-nums">
                  {anomaliesQuery.data.peerBaselines.avgVoidRatePercent}%
                </p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Team Avg Discount Rate</p>
                <p className="text-lg font-bold tabular-nums">
                  {anomaliesQuery.data.peerBaselines.avgDiscountRatePercent}%
                </p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Team Avg Return Rate</p>
                <p className="text-lg font-bold tabular-nums">
                  {anomaliesQuery.data.peerBaselines.avgReturnRatePercent}%
                </p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Avg Max Shift Variance</p>
                <p className="text-lg font-bold tabular-nums">
                  {formatCurrency(
                    anomaliesQuery.data.peerBaselines.avgAbsShiftVariancePaisa,
                    currency,
                  )}
                </p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Business Hours (UTC)</p>
                <p className="text-lg font-bold tabular-nums">
                  {anomaliesQuery.data.businessHours.startHour}:00 –{' '}
                  {anomaliesQuery.data.businessHours.endHour}:00
                </p>
              </div>
            </div>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Cashier Risk Profiles</CardTitle>
              <CardDescription>
                Compares voids, discounts, returns, shift cash variances, and after-hours sales against alert thresholds.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {anomaliesQuery.isLoading ? (
                <TableSkeleton rows={4} columns={7} />
              ) : !anomaliesQuery.data || anomaliesQuery.data.cashiers.length === 0 ? (
                <EmptyState
                  icon={ShieldAlert}
                  title="No cashier activity in window"
                  description="Sales and shift closures in the selected period will appear here."
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Cashier</TableHead>
                        <TableHead className="text-right">Bills</TableHead>
                        <TableHead className="text-right">Void %</TableHead>
                        <TableHead className="text-right">Discount %</TableHead>
                        <TableHead className="text-right">Return %</TableHead>
                        <TableHead className="text-right">Max Cash Variance</TableHead>
                        <TableHead className="text-right">After-Hours</TableHead>
                        <TableHead>Risk</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {anomaliesQuery.data.cashiers.map((c) => (
                        <TableRow key={c.cashierId}>
                          <TableCell>
                            <div className="font-medium">{c.cashierName}</div>
                            <div className="text-xs text-muted-foreground">{c.cashierEmail}</div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {c.totalSalesCount}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {c.voidRatePercent}%
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {c.discountRatePercent}%
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {c.returnRatePercent}%
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            <MoneyDisplay paisa={c.maxAbsShiftVariancePaisa} currency={currency} />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {c.afterHoursSalesCount}
                          </TableCell>
                          <TableCell>
                            <Badge variant={SEVERITY_BADGE[c.riskLevel] ?? 'outline'}>
                              {c.riskLevel} ({c.riskScore})
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Detected Fraud & Anomaly Signals</CardTitle>
            </CardHeader>
            <CardContent>
              {!anomaliesQuery.data || anomaliesQuery.data.signals.length === 0 ? (
                <EmptyState
                  icon={CheckCircle2}
                  title="No anomalies detected"
                  description="All cashiers are operating within configured thresholds."
                />
              ) : (
                <div className="space-y-2">
                  {anomaliesQuery.data.signals.map((sig, idx) => (
                    <div
                      key={`${sig.cashierId}-${sig.signalType}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Badge variant={SEVERITY_BADGE[sig.severity] ?? 'outline'}>
                            {sig.severity}
                          </Badge>
                          <span className="font-medium">{sig.cashierName}</span>
                          <span className="text-xs text-muted-foreground">({sig.signalType})</span>
                        </div>
                        <p className="text-sm text-muted-foreground">{sig.summary}</p>
                      </div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        Peer avg: {sig.peerAverage}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 5: ALERT RULES & INBOX */}
        <TabsContent value="alerts" className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Alerts Inbox</CardTitle>
                <CardDescription>
                  Triggered anomaly and inventory risk alerts awaiting review.
                </CardDescription>
              </div>
              <Select
                value={alertStatusFilter}
                onValueChange={(v) =>
                  setAlertStatusFilter(
                    v as 'ALL' | 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED',
                  )
                }
              >
                <SelectTrigger className="h-8 w-[150px]" aria-label="Alert status filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Statuses</SelectItem>
                  <SelectItem value="OPEN">Open</SelectItem>
                  <SelectItem value="ACKNOWLEDGED">Acknowledged</SelectItem>
                  <SelectItem value="RESOLVED">Resolved</SelectItem>
                  <SelectItem value="DISMISSED">Dismissed</SelectItem>
                </SelectContent>
              </Select>
            </CardHeader>
            <CardContent>
              {alertsQuery.isLoading ? (
                <TableSkeleton rows={4} columns={5} />
              ) : !alertsQuery.data || alertsQuery.data.data.length === 0 ? (
                <EmptyState
                  icon={Bell}
                  title="No alerts found"
                  description="Click Evaluate Rules to run threshold checks across sales, shifts, and inventory."
                />
              ) : (
                <div className="space-y-2">
                  {alertsQuery.data.data.map((alert) => (
                    <div
                      key={alert.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={SEVERITY_BADGE[alert.severity] ?? 'outline'}>
                            {alert.severity}
                          </Badge>
                          <Badge variant={ALERT_STATUS_BADGE[alert.status] ?? 'outline'}>
                            {alert.status}
                          </Badge>
                          <span className="font-medium">{alert.title}</span>
                        </div>
                        <p className="text-sm text-muted-foreground">{alert.message}</p>
                      </div>
                      {canManageInsights && alert.status !== 'RESOLVED' ? (
                        <div className="flex items-center gap-1.5">
                          {alert.status === 'OPEN' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                updateAlertStatusMutation.mutate({
                                  id: alert.id,
                                  status: 'ACKNOWLEDGED',
                                })
                              }
                            >
                              Acknowledge
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            onClick={() =>
                              updateAlertStatusMutation.mutate({
                                id: alert.id,
                                status: 'RESOLVED',
                              })
                            }
                          >
                            Resolve
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Alert Rules & Thresholds</CardTitle>
                <CardDescription>
                  Configure thresholds for anomaly detection and weekly email digests.
                </CardDescription>
              </div>
              {canManageInsights ? (
                <Button size="sm" onClick={() => setCreateRuleOpen(true)}>
                  <Plus className="h-4 w-4" />
                  New Rule
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {rulesQuery.isLoading ? (
                <TableSkeleton rows={4} columns={5} />
              ) : !rulesQuery.data || rulesQuery.data.length === 0 ? (
                <EmptyState
                  icon={AlertTriangle}
                  title="No alert rules"
                  description="Create a rule to monitor cashier or inventory thresholds."
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Rule</TableHead>
                        <TableHead>Signal</TableHead>
                        <TableHead>Severity</TableHead>
                        <TableHead className="text-right">Threshold</TableHead>
                        <TableHead className="text-right">Lookback</TableHead>
                        <TableHead>Enabled</TableHead>
                        {canManageInsights ? <TableHead className="text-right">Actions</TableHead> : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rulesQuery.data.map((rule) => (
                        <TableRow key={rule.id}>
                          <TableCell className="font-medium">{rule.name}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {rule.signalType}
                          </TableCell>
                          <TableCell>
                            <Badge variant={SEVERITY_BADGE[rule.severity] ?? 'outline'}>
                              {rule.severity}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {rule.thresholdUnit === 'PAISA'
                              ? formatCurrency(rule.thresholdValue, currency)
                              : `${rule.thresholdValue} ${rule.thresholdUnit}`}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {rule.lookbackDays}d
                          </TableCell>
                          <TableCell>
                            <Switch
                              aria-label={`Toggle ${rule.name}`}
                              checked={rule.isEnabled}
                              disabled={!canManageInsights}
                              onCheckedChange={(checked) =>
                                toggleRuleMutation.mutate({ id: rule.id, isEnabled: checked })
                              }
                            />
                          </TableCell>
                          {canManageInsights ? (
                            <TableCell className="text-right">
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Delete ${rule.name}`}
                                onClick={() => deleteRuleMutation.mutate(rule.id)}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </TableCell>
                          ) : null}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Create Rule Dialog */}
      <Dialog open={createRuleOpen} onOpenChange={setCreateRuleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Alert Rule</DialogTitle>
            <DialogDescription>
              Define a threshold rule for cashier fraud signals or inventory health.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="rule-name">Rule Name</Label>
              <Input
                id="rule-name"
                value={newRuleName}
                onChange={(e) => setNewRuleName(e.target.value)}
                placeholder="e.g. Strict Void Monitor"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Signal Type</Label>
                <Select value={newRuleSignal} onValueChange={setNewRuleSignal}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={InsightSignalType.EXCESSIVE_VOIDS}>Excessive Voids</SelectItem>
                    <SelectItem value={InsightSignalType.EXCESSIVE_DISCOUNTS}>
                      Excessive Discounts
                    </SelectItem>
                    <SelectItem value={InsightSignalType.EXCESSIVE_RETURNS}>
                      Excessive Returns
                    </SelectItem>
                    <SelectItem value={InsightSignalType.CASH_VARIANCE}>Cash Variance</SelectItem>
                    <SelectItem value={InsightSignalType.AFTER_HOURS_SALES}>
                      After-Hours Sales
                    </SelectItem>
                    <SelectItem value={InsightSignalType.LOW_MARGIN}>Low Margin</SelectItem>
                    <SelectItem value={InsightSignalType.DEAD_STOCK_HIGH}>Dead Stock High</SelectItem>
                    <SelectItem value={InsightSignalType.STOCKOUT_RISK}>Stockout Risk</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Severity</Label>
                <Select
                  value={newRuleSeverity}
                  onValueChange={(v) =>
                    setNewRuleSeverity(v as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL')
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LOW">Low</SelectItem>
                    <SelectItem value="MEDIUM">Medium</SelectItem>
                    <SelectItem value="HIGH">High</SelectItem>
                    <SelectItem value="CRITICAL">Critical</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="rule-threshold">Threshold Value</Label>
                <Input
                  id="rule-threshold"
                  type="number"
                  min={0}
                  value={newRuleThreshold}
                  onChange={(e) => setNewRuleThreshold(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Unit</Label>
                <Select
                  value={newRuleUnit}
                  onValueChange={(v) =>
                    setNewRuleUnit(v as 'PERCENT' | 'COUNT' | 'PAISA' | 'HOURS')
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PERCENT">Percent (%)</SelectItem>
                    <SelectItem value="COUNT">Count</SelectItem>
                    <SelectItem value="PAISA">Amount (Paisa)</SelectItem>
                    <SelectItem value="HOURS">Hours</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateRuleOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!newRuleName.trim() || createRuleMutation.isPending}
              onClick={() => createRuleMutation.mutate()}
            >
              {createRuleMutation.isPending ? 'Saving...' : 'Create Rule'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
