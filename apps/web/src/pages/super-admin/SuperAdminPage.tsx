import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { DEFAULT_PLAN_FEATURES, JobType, type PlanFeatures } from '@dokandesk/shared';
import {
  Activity,
  Building2,
  CheckCircle2,
  Layers,
  Play,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Store,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { superAdminApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { PlanItem, SuperAdminTenantItem } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { MoneyDisplay } from '@/components/shared/money-display';
import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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

const FEATURE_LABELS: Array<{ key: keyof PlanFeatures; label: string }> = [
  { key: 'backupExport', label: 'Tenant Backup (.zip)' },
  { key: 'scheduledNotifications', label: 'Daily Summary & Stock Alerts' },
  { key: 'dueReminders', label: 'Due Reminder SMS' },
  { key: 'multiBranch', label: 'Multi-Branch' },
  { key: 'advancedReports', label: 'Advanced Reports' },
];

export function SuperAdminPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'SUSPENDED'>('ALL');
  const [page, setPage] = useState(1);

  const [planDialogTenant, setPlanDialogTenant] = useState<SuperAdminTenantItem | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState('');

  const [statusDialogTenant, setStatusDialogTenant] = useState<SuperAdminTenantItem | null>(null);
  const [suspendReason, setSuspendReason] = useState('');

  const [createPlanOpen, setCreatePlanOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanItem | null>(null);
  const [planForm, setPlanForm] = useState({
    code: '',
    name: '',
    description: '',
    monthlyPricePaisa: 0,
    maxBranches: 5,
    maxUsers: 20,
    maxProducts: 2000,
    features: { ...DEFAULT_PLAN_FEATURES },
  });

  const overviewQuery = useQuery({
    queryKey: ['super-admin', 'overview'],
    queryFn: () => superAdminApi.getOverview(),
  });

  const tenantsQuery = useQuery({
    queryKey: ['super-admin', 'tenants', { search, statusFilter, page }],
    queryFn: () =>
      superAdminApi.listTenants({
        search: search || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        page,
        limit: 20,
      }),
  });

  const plansQuery = useQuery({
    queryKey: ['super-admin', 'plans'],
    queryFn: () => superAdminApi.listPlans(),
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['super-admin', 'overview'] }),
      queryClient.invalidateQueries({ queryKey: ['super-admin', 'tenants'] }),
      queryClient.invalidateQueries({ queryKey: ['super-admin', 'plans'] }),
    ]);
  };

  const assignPlanMutation = useMutation({
    mutationFn: ({ tenantId, planId }: { tenantId: string; planId: string }) =>
      superAdminApi.updateTenantPlan(tenantId, planId),
    onSuccess: async () => {
      toast.success('Tenant plan updated');
      setPlanDialogTenant(null);
      await invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update tenant plan')),
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({
      tenantId,
      status,
      reason,
    }: {
      tenantId: string;
      status: 'ACTIVE' | 'SUSPENDED';
      reason?: string;
    }) => superAdminApi.updateTenantStatus(tenantId, { status, reason }),
    onSuccess: async () => {
      toast.success('Tenant status updated');
      setStatusDialogTenant(null);
      setSuspendReason('');
      await invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update tenant status')),
  });

  const savePlanMutation = useMutation({
    mutationFn: async () => {
      if (editingPlan) {
        return superAdminApi.updatePlan(editingPlan.id, {
          name: planForm.name,
          description: planForm.description || null,
          monthlyPricePaisa: Number(planForm.monthlyPricePaisa),
          maxBranches: Number(planForm.maxBranches),
          maxUsers: Number(planForm.maxUsers),
          maxProducts: Number(planForm.maxProducts),
          features: planForm.features,
        });
      }
      return superAdminApi.createPlan({
        code: planForm.code,
        name: planForm.name,
        description: planForm.description || undefined,
        monthlyPricePaisa: Number(planForm.monthlyPricePaisa),
        maxBranches: Number(planForm.maxBranches),
        maxUsers: Number(planForm.maxUsers),
        maxProducts: Number(planForm.maxProducts),
        features: planForm.features,
        isActive: true,
      });
    },
    onSuccess: async () => {
      toast.success(editingPlan ? 'Plan updated' : 'Plan created');
      setCreatePlanOpen(false);
      setEditingPlan(null);
      await invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to save plan')),
  });

  const runPlatformJobMutation = useMutation({
    mutationFn: (jobType: JobType) => superAdminApi.runPlatformJob({ jobType }),
    onSuccess: (_data, jobType) => {
      toast.success(`Platform job ${jobType} completed`);
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to run platform job')),
  });

  const overview = overviewQuery.data;
  const tenants = tenantsQuery.data?.items ?? [];
  const plans = plansQuery.data ?? overview?.plans ?? [];

  const openCreatePlan = () => {
    setEditingPlan(null);
    setPlanForm({
      code: '',
      name: '',
      description: '',
      monthlyPricePaisa: 0,
      maxBranches: 5,
      maxUsers: 20,
      maxProducts: 2000,
      features: { ...DEFAULT_PLAN_FEATURES },
    });
    setCreatePlanOpen(true);
  };

  const openEditPlan = (plan: PlanItem) => {
    setEditingPlan(plan);
    setPlanForm({
      code: plan.code,
      name: plan.name,
      description: plan.description ?? '',
      monthlyPricePaisa: plan.monthlyPricePaisa,
      maxBranches: plan.maxBranches,
      maxUsers: plan.maxUsers,
      maxProducts: plan.maxProducts,
      features: { ...plan.features },
    });
    setCreatePlanOpen(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('superAdmin.title', 'Super-Admin Console')}
        description={t(
          'superAdmin.description',
          'Manage tenant shops, subscription plans, feature flags, usage, and platform jobs.',
        )}
      />

      {overviewQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : overview ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Total Shops
              </CardTitle>
              <Store className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{overview.totalTenants}</div>
              <p className="text-xs text-muted-foreground">
                {overview.activeTenants} active · {overview.suspendedTenants} suspended
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Total Users
              </CardTitle>
              <Users className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{overview.totalUsers}</div>
              <p className="text-xs text-muted-foreground">Across all registered shops</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Catalog Products
              </CardTitle>
              <Layers className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{overview.totalProducts}</div>
              <p className="text-xs text-muted-foreground">
                {overview.plans.length} subscription plans
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                Platform Gross Sales
              </CardTitle>
              <Activity className="h-4 w-4 text-primary" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">
                <MoneyDisplay paisa={overview.totalSalesVolumePaisa} />
              </div>
              <p className="text-xs text-muted-foreground">
                {overview.totalSalesCount} completed invoices
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Tabs defaultValue="tenants">
        <TabsList>
          <TabsTrigger value="tenants">{t('superAdmin.tenantsTab', 'Tenants')}</TabsTrigger>
          <TabsTrigger value="plans">
            {t('superAdmin.plansTab', 'Plans & Feature Flags')}
          </TabsTrigger>
          <TabsTrigger value="jobs">{t('superAdmin.jobsTab', 'Platform Jobs')}</TabsTrigger>
        </TabsList>

        <TabsContent value="tenants" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-64">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search shop name or slug..."
                  className="pl-8"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <Select
                value={statusFilter}
                onValueChange={(v) => {
                  setStatusFilter(v as 'ALL' | 'ACTIVE' | 'SUSPENDED');
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-[160px]">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Statuses</SelectItem>
                  <SelectItem value="ACTIVE">Active</SelectItem>
                  <SelectItem value="SUSPENDED">Suspended</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <Card>
            <CardContent className="p-0">
              {tenantsQuery.isLoading ? (
                <div className="space-y-2 p-6">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : tenants.length === 0 ? (
                <EmptyState
                  icon={Building2}
                  title="No tenants found"
                  description="No shops match your search criteria."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Shop</TableHead>
                      <TableHead>Plan</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Usage (Br / Usr / Prod / Sales)</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tenants.map((tenant) => (
                      <TableRow key={tenant.id}>
                        <TableCell>
                          <p className="font-medium">{tenant.name}</p>
                          <p className="text-xs text-muted-foreground">
                            @{tenant.slug} · {tenant.currency}
                          </p>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{tenant.plan?.code ?? 'UNASSIGNED'}</Badge>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={tenant.status === 'ACTIVE' ? 'default' : 'destructive'}
                            className="gap-1"
                          >
                            {tenant.status === 'ACTIVE' ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <ShieldAlert className="h-3 w-3" />
                            )}
                            <span>{tenant.status}</span>
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs tabular-nums text-muted-foreground">
                          {tenant.usage.branches}
                          {tenant.plan ? `/${tenant.plan.maxBranches}` : ''} br ·{' '}
                          {tenant.usage.users}
                          {tenant.plan ? `/${tenant.plan.maxUsers}` : ''} usr ·{' '}
                          {tenant.usage.products}
                          {tenant.plan ? `/${tenant.plan.maxProducts}` : ''} prod ·{' '}
                          {tenant.usage.sales} sales
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setPlanDialogTenant(tenant);
                                setSelectedPlanId(tenant.plan?.id ?? plans[0]?.id ?? '');
                              }}
                            >
                              {t('superAdmin.changePlan', 'Change Plan')}
                            </Button>
                            <Button
                              variant={tenant.status === 'ACTIVE' ? 'destructive' : 'default'}
                              size="sm"
                              onClick={() => {
                                setStatusDialogTenant(tenant);
                                setSuspendReason(tenant.suspensionReason ?? '');
                              }}
                            >
                              {tenant.status === 'ACTIVE'
                                ? t('superAdmin.suspendTenant', 'Suspend Shop')
                                : t('superAdmin.activateTenant', 'Reactivate Shop')}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="plans" className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={openCreatePlan}>
              <Plus className="h-4 w-4" />
              <span>{t('superAdmin.createPlan', 'Create Plan')}</span>
            </Button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {plans.map((plan) => (
              <Card key={plan.id}>
                <CardHeader className="flex flex-row items-start justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <span>{plan.name}</span>
                      <Badge variant="outline">{plan.code}</Badge>
                    </CardTitle>
                    <CardDescription>{plan.description || 'Subscription tier'}</CardDescription>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => openEditPlan(plan)}>
                    Edit
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Monthly Price</span>
                    <span className="font-semibold">
                      <MoneyDisplay paisa={plan.monthlyPricePaisa} />
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-md bg-muted/50 p-2.5 text-center text-xs">
                    <div>
                      <p className="text-muted-foreground">Branches</p>
                      <p className="font-semibold tabular-nums">{plan.maxBranches}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Users</p>
                      <p className="font-semibold tabular-nums">{plan.maxUsers}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Products</p>
                      <p className="font-semibold tabular-nums">{plan.maxProducts}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {FEATURE_LABELS.map((f) => {
                      const enabled = plan.features[f.key];
                      return (
                        <Badge
                          key={f.key}
                          variant={enabled ? 'default' : 'secondary'}
                          className="text-[11px]"
                        >
                          {enabled ? '✓ ' : '✕ '}
                          {f.label}
                        </Badge>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="jobs">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { type: JobType.RECONCILIATION, title: 'Global Reconciliation' },
              { type: JobType.DAILY_SUMMARY_EMAIL, title: 'Global Daily Summary' },
              { type: JobType.LOW_STOCK_DIGEST, title: 'Global Low-Stock Digest' },
              { type: JobType.DUE_REMINDERS, title: 'Global Due Reminders' },
            ].map((job) => (
              <Card key={job.type}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    <span>{job.title}</span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <Button
                    size="sm"
                    className="w-full"
                    disabled={runPlatformJobMutation.isPending}
                    onClick={() => runPlatformJobMutation.mutate(job.type)}
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Run Across All Tenants</span>
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {/* Change Plan Dialog */}
      <Dialog
        open={Boolean(planDialogTenant)}
        onOpenChange={(open) => !open && setPlanDialogTenant(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change Subscription Plan</DialogTitle>
            <DialogDescription>
              Assign a plan to <strong>{planDialogTenant?.name}</strong>. Limits and feature flags
              take effect immediately.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Plan</Label>
            <Select value={selectedPlanId} onValueChange={setSelectedPlanId}>
              <SelectTrigger>
                <SelectValue placeholder="Select plan" />
              </SelectTrigger>
              <SelectContent>
                {plans.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name} ({p.code}) — {p.maxBranches} br / {p.maxUsers} usr / {p.maxProducts}{' '}
                    prod
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPlanDialogTenant(null)}>
              Cancel
            </Button>
            <Button
              disabled={!selectedPlanId || assignPlanMutation.isPending}
              onClick={() => {
                if (planDialogTenant && selectedPlanId) {
                  assignPlanMutation.mutate({
                    tenantId: planDialogTenant.id,
                    planId: selectedPlanId,
                  });
                }
              }}
            >
              Save Plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Suspend / Activate Dialog */}
      <Dialog
        open={Boolean(statusDialogTenant)}
        onOpenChange={(open) => !open && setStatusDialogTenant(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {statusDialogTenant?.status === 'ACTIVE' ? 'Suspend Shop' : 'Reactivate Shop'}
            </DialogTitle>
            <DialogDescription>
              {statusDialogTenant?.status === 'ACTIVE'
                ? `Suspending ${statusDialogTenant?.name} immediately blocks all user sessions and API access.`
                : `Reactivate ${statusDialogTenant?.name} to restore full shop access.`}
            </DialogDescription>
          </DialogHeader>
          {statusDialogTenant?.status === 'ACTIVE' ? (
            <div className="space-y-1.5">
              <Label htmlFor="suspend-reason">Suspension Reason</Label>
              <Input
                id="suspend-reason"
                placeholder="e.g. Subscription overdue"
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
              />
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setStatusDialogTenant(null)}>
              Cancel
            </Button>
            <Button
              variant={statusDialogTenant?.status === 'ACTIVE' ? 'destructive' : 'default'}
              disabled={updateStatusMutation.isPending}
              onClick={() => {
                if (statusDialogTenant) {
                  updateStatusMutation.mutate({
                    tenantId: statusDialogTenant.id,
                    status: statusDialogTenant.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                    reason: suspendReason || undefined,
                  });
                }
              }}
            >
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Plan Dialog */}
      <Dialog open={createPlanOpen} onOpenChange={setCreatePlanOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingPlan ? `Edit Plan: ${editingPlan.code}` : 'Create Plan'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {!editingPlan ? (
              <div className="space-y-1">
                <Label htmlFor="plan-code">Code</Label>
                <Input
                  id="plan-code"
                  placeholder="GROWTH"
                  value={planForm.code}
                  onChange={(e) =>
                    setPlanForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))
                  }
                />
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="plan-name">Name</Label>
                <Input
                  id="plan-name"
                  value={planForm.name}
                  onChange={(e) => setPlanForm((f) => ({ ...f, name: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="plan-price">Monthly Price (Paisa)</Label>
                <Input
                  id="plan-price"
                  type="number"
                  value={planForm.monthlyPricePaisa}
                  onChange={(e) =>
                    setPlanForm((f) => ({ ...f, monthlyPricePaisa: Number(e.target.value) }))
                  }
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="plan-max-branches">Max Branches</Label>
                <Input
                  id="plan-max-branches"
                  type="number"
                  value={planForm.maxBranches}
                  onChange={(e) =>
                    setPlanForm((f) => ({ ...f, maxBranches: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="plan-max-users">Max Users</Label>
                <Input
                  id="plan-max-users"
                  type="number"
                  value={planForm.maxUsers}
                  onChange={(e) =>
                    setPlanForm((f) => ({ ...f, maxUsers: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="plan-max-products">Max Products</Label>
                <Input
                  id="plan-max-products"
                  type="number"
                  value={planForm.maxProducts}
                  onChange={(e) =>
                    setPlanForm((f) => ({ ...f, maxProducts: Number(e.target.value) }))
                  }
                />
              </div>
            </div>
            <div className="space-y-2 rounded-md border p-3">
              <p className="text-xs font-semibold uppercase text-muted-foreground">Feature Flags</p>
              {FEATURE_LABELS.map((item) => (
                <div key={item.key} className="flex items-center justify-between">
                  <Label htmlFor={`feat-${item.key}`}>{item.label}</Label>
                  <Switch
                    id={`feat-${item.key}`}
                    checked={planForm.features[item.key]}
                    onCheckedChange={(checked) =>
                      setPlanForm((f) => ({
                        ...f,
                        features: { ...f.features, [item.key]: checked },
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreatePlanOpen(false)}>
              Cancel
            </Button>
            <Button disabled={savePlanMutation.isPending} onClick={() => savePlanMutation.mutate()}>
              Save Plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
