import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, ReportExportFormat, ReportType } from '@dokandesk/shared';
import { BarChart3, Download, FileSpreadsheet, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { accountsApi, branchesApi, catalogApi, reportsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { PageHeader } from '@/components/shared/page-header';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { filterVisibleReports } from './report-definitions';
import { ReportViewer } from './ReportViewers';
import { ExportHistoryPanel } from './ExportHistoryPanel';

function toStartIso(dateStr: string): string | undefined {
  return dateStr ? `${dateStr}T00:00:00.000Z` : undefined;
}

function toEndIso(dateStr: string): string | undefined {
  return dateStr ? `${dateStr}T23:59:59.999Z` : undefined;
}

export function ReportsHubPage() {
  const { tenant, hasAnyPermission, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = tenant?.currency ?? 'BDT';

  const visibleReports = useMemo(
    () => filterVisibleReports(hasAnyPermission),
    [hasAnyPermission],
  );

  const [selectedType, setSelectedType] = useState<ReportType>(
    () => visibleReports[0]?.type ?? ReportType.SALES_BY_DAY,
  );
  const [branchId, setBranchId] = useState<string>('ALL');
  const [categoryId, setCategoryId] = useState<string>('ALL');
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - 29);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [sortBy, setSortBy] = useState<'revenue' | 'quantity' | 'profit'>('revenue');
  const [deadStockDays, setDeadStockDays] = useState<string>('30');
  const [includeZero, setIncludeZero] = useState<boolean>(false);

  const activeDef =
    visibleReports.find((r) => r.type === selectedType) ?? visibleReports[0] ?? null;

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: hasPermission(Permission.BRANCHES_VIEW),
  });

  const categoriesQuery = useQuery({
    queryKey: ['catalog', 'categories'],
    queryFn: () => catalogApi.listCategories(),
    enabled: hasPermission(Permission.CATALOG_VIEW),
  });

  const activeBranchParam = branchId === 'ALL' ? undefined : branchId;
  const activeCategoryParam = categoryId === 'ALL' ? undefined : categoryId;
  const parsedDays = Math.max(1, Math.min(3650, Number(deadStockDays) || 30));

  const reportQuery = useQuery({
    queryKey: [
      'reports',
      'view',
      activeDef?.type,
      {
        branchId: activeBranchParam,
        categoryId: activeCategoryParam,
        startDate,
        endDate,
        sortBy,
        parsedDays,
        includeZero,
      },
    ],
    enabled: Boolean(activeDef),
    queryFn: async () => {
      if (!activeDef) return null;
      const dateRange = {
        branchId: activeBranchParam,
        startDate: toStartIso(startDate),
        endDate: toEndIso(endDate),
      };

      switch (activeDef.type) {
        case ReportType.SALES_BY_DAY:
          return reportsApi.getSalesByDay(dateRange);
        case ReportType.SALES_BY_PRODUCT:
          return reportsApi.getSalesByProduct({
            ...dateRange,
            categoryId: activeCategoryParam,
            sortBy,
            limit: 100,
          });
        case ReportType.PROFIT_BY_PRODUCT:
          return reportsApi.getProfitByProduct({
            ...dateRange,
            categoryId: activeCategoryParam,
            sortBy: 'profit',
            limit: 100,
          });
        case ReportType.SALES_BY_CATEGORY:
          return reportsApi.getSalesByCategory(dateRange);
        case ReportType.SALES_BY_CASHIER:
          return reportsApi.getSalesByCashier(dateRange);
        case ReportType.SALES_BY_BRANCH:
          return reportsApi.getSalesByBranch({
            startDate: dateRange.startDate,
            endDate: dateRange.endDate,
          });
        case ReportType.PROFIT_AND_LOSS:
          return accountsApi.getSimplePnl(dateRange);
        case ReportType.VAT_SUMMARY:
          return reportsApi.getVatSummary(dateRange);
        case ReportType.STOCK_VALUATION:
          return reportsApi.getStockValuation({
            branchId: activeBranchParam,
            categoryId: activeCategoryParam,
            includeZero,
          });
        case ReportType.DEAD_STOCK:
          return reportsApi.getDeadStock({
            branchId: activeBranchParam,
            days: parsedDays,
          });
        case ReportType.LOW_STOCK:
          return reportsApi.getLowStock({ branchId: activeBranchParam });
        case ReportType.DUES_AGING:
          return reportsApi.getDuesAging();
        case ReportType.SUPPLIER_PAYABLES:
          return reportsApi.getSupplierPayables();
        case ReportType.SHIFT_SUMMARY:
          return reportsApi.getShifts({
            ...dateRange,
            page: 1,
            limit: 50,
          });
        case ReportType.PROMOTION_PERFORMANCE:
          return reportsApi.getPromotionPerformance(dateRange);
        case ReportType.PRODUCTION_YIELD_VARIANCE:
          return reportsApi.getProductionYieldVariance(dateRange);
        case ReportType.PAYROLL_SUMMARY:
          return reportsApi.getPayrollSummary({ branchId: activeBranchParam });
        default:
          return null;
      }
    },
  });

  const exportMutation = useMutation({
    mutationFn: (format: ReportExportFormat) => {
      if (!activeDef) throw new Error('No report selected');
      const filters: Record<string, unknown> = {};
      if (activeDef.filters.includes('branchId') && activeBranchParam) {
        filters.branchId = activeBranchParam;
      }
      if (activeDef.filters.includes('categoryId') && activeCategoryParam) {
        filters.categoryId = activeCategoryParam;
      }
      if (activeDef.filters.includes('startDate') && startDate) {
        filters.startDate = new Date(`${startDate}T00:00:00.000Z`);
      }
      if (activeDef.filters.includes('endDate') && endDate) {
        filters.endDate = new Date(`${endDate}T23:59:59.999Z`);
      }
      if (activeDef.filters.includes('sortBy')) {
        filters.sortBy = sortBy;
      }
      if (activeDef.filters.includes('days')) {
        filters.days = parsedDays;
      }
      if (activeDef.filters.includes('includeZero')) {
        filters.includeZero = includeZero;
      }
      return reportsApi.createExport({
        reportType: activeDef.type,
        format,
        filters,
      });
    },
    onSuccess: (record) => {
      toast.success(`${record.format} export queued (${record.status})`);
      queryClient.invalidateQueries({ queryKey: ['reports', 'exports'] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to queue report export'));
    },
  });

  if (!activeDef) {
    return (
      <EmptyState
        icon={BarChart3}
        title="No reports accessible"
        description="Your role does not have reporting permissions."
      />
    );
  }

  const hasFilter = (name: (typeof activeDef.filters)[number]) => activeDef.filters.includes(name);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports Hub"
        description="Analyze sales, profit, inventory valuation, taxes, dues, and export CSV or PDF reports."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate(ReportExportFormat.CSV)}
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              Export CSV
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate(ReportExportFormat.PDF)}
            >
              <FileText className="h-4 w-4" />
              Export PDF
            </Button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-4">
        {/* Report Catalog Selector */}
        <Card className="h-fit lg:col-span-1">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Available Reports</CardTitle>
            <CardDescription>{visibleReports.length} reports for your role</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1 p-2 pt-0">
            {visibleReports.map((def) => {
              const isSelected = def.type === activeDef.type;
              return (
                <button
                  key={def.type}
                  type="button"
                  onClick={() => setSelectedType(def.type)}
                  className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm transition-colors ${
                    isSelected
                      ? 'bg-primary text-primary-foreground font-medium'
                      : 'text-foreground hover:bg-muted'
                  }`}
                >
                  <span className="truncate">{def.name}</span>
                  <Badge
                    variant={isSelected ? 'secondary' : 'outline'}
                    className="ml-2 shrink-0 text-[10px]"
                  >
                    {def.category}
                  </Badge>
                </button>
              );
            })}
          </CardContent>
        </Card>

        {/* Active Report Filters + Body */}
        <div className="space-y-4 lg:col-span-3">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>{activeDef.name}</CardTitle>
                  <CardDescription>{activeDef.description}</CardDescription>
                </div>
                <Badge variant="outline" className="gap-1">
                  <Download className="h-3 w-3" />
                  CSV &amp; PDF ready
                </Badge>
              </div>
            </CardHeader>
            {activeDef.filters.length > 0 ? (
              <CardContent className="flex flex-wrap items-end gap-3 border-t pt-4">
                {hasFilter('branchId') ? (
                  <div className="space-y-1">
                    <Label htmlFor="report-branch" className="text-xs">
                      Branch
                    </Label>
                    <Select value={branchId} onValueChange={setBranchId}>
                      <SelectTrigger id="report-branch" className="h-9 w-[170px]">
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
                ) : null}

                {hasFilter('categoryId') ? (
                  <div className="space-y-1">
                    <Label htmlFor="report-category" className="text-xs">
                      Category
                    </Label>
                    <Select value={categoryId} onValueChange={setCategoryId}>
                      <SelectTrigger id="report-category" className="h-9 w-[170px]">
                        <SelectValue placeholder="All Categories" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Categories</SelectItem>
                        {(categoriesQuery.data ?? []).map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                {hasFilter('startDate') ? (
                  <div className="space-y-1">
                    <Label htmlFor="report-start" className="text-xs">
                      From Date
                    </Label>
                    <Input
                      id="report-start"
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="h-9 w-[150px]"
                    />
                  </div>
                ) : null}

                {hasFilter('endDate') ? (
                  <div className="space-y-1">
                    <Label htmlFor="report-end" className="text-xs">
                      To Date
                    </Label>
                    <Input
                      id="report-end"
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="h-9 w-[150px]"
                    />
                  </div>
                ) : null}

                {hasFilter('sortBy') ? (
                  <div className="space-y-1">
                    <Label htmlFor="report-sort" className="text-xs">
                      Sort By
                    </Label>
                    <Select
                      value={sortBy}
                      onValueChange={(v) => setSortBy(v as 'revenue' | 'quantity' | 'profit')}
                    >
                      <SelectTrigger id="report-sort" className="h-9 w-[140px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="revenue">Revenue</SelectItem>
                        <SelectItem value="quantity">Quantity</SelectItem>
                        <SelectItem value="profit">Gross Profit</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                {hasFilter('days') ? (
                  <div className="space-y-1">
                    <Label htmlFor="report-days" className="text-xs">
                      Idle Days
                    </Label>
                    <Input
                      id="report-days"
                      type="number"
                      min={1}
                      max={3650}
                      value={deadStockDays}
                      onChange={(e) => setDeadStockDays(e.target.value)}
                      className="h-9 w-[100px]"
                    />
                  </div>
                ) : null}

                {hasFilter('includeZero') ? (
                  <div className="flex h-9 items-center gap-2">
                    <Switch
                      id="report-include-zero"
                      checked={includeZero}
                      onCheckedChange={setIncludeZero}
                    />
                    <Label htmlFor="report-include-zero" className="text-xs">
                      Include zero stock
                    </Label>
                  </div>
                ) : null}
              </CardContent>
            ) : null}
          </Card>

          {reportQuery.isLoading ? (
            <TableSkeleton rows={6} columns={6} />
          ) : reportQuery.isError ? (
            <Card>
              <CardContent className="py-8 text-center text-sm text-destructive">
                {formatApiError(reportQuery.error, 'Failed to load report')}
              </CardContent>
            </Card>
          ) : (
            <ReportViewer
              reportType={activeDef.type}
              data={reportQuery.data}
              currency={currency}
            />
          )}
        </div>
      </div>

      {/* Background Export Jobs Queue & Downloads */}
      <ExportHistoryPanel />
    </div>
  );
}
