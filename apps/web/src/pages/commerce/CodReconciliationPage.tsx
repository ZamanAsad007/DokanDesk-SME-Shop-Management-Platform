import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CodDisputeStatus, CodStatus, Permission, toPaisa } from '@dokandesk/shared';
import { AlertTriangle, CheckCircle2, HandCoins, Landmark, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { accountsApi, commerceApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate } from '@/lib/utils';
import type { CodReconciliationItem } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { MoneyDisplay } from '@/components/shared/money-display';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

export function CodReconciliationPage() {
  const { tenant, activeBranchId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canReconcile = hasPermission(Permission.COD_RECONCILE);

  const [codStatusFilter, setCodStatusFilter] = useState<'ALL' | CodStatus>('ALL');
  const [onlyMismatches, setOnlyMismatches] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [remitOpen, setRemitOpen] = useState(false);
  const [remitAccountId, setRemitAccountId] = useState('');
  const [remitRef, setRemitRef] = useState('');
  const [remitFeesById, setRemitFeesById] = useState<Record<string, string>>({});

  const [disputeTarget, setDisputeTarget] = useState<CodReconciliationItem | null>(null);
  const [disputeReason, setDisputeReason] = useState('');

  const [resolveTarget, setResolveTarget] = useState<CodReconciliationItem | null>(null);
  const [resolutionText, setResolutionText] = useState('');
  const [adjustedCollectedBdt, setAdjustedCollectedBdt] = useState('');

  const reconQuery = useQuery({
    queryKey: [
      'commerce',
      'cod-reconciliation',
      codStatusFilter,
      onlyMismatches,
      search,
      activeBranchId,
    ],
    queryFn: () =>
      commerceApi.getCodReconciliation({
        branchId: activeBranchId || undefined,
        codStatus: codStatusFilter === 'ALL' ? undefined : codStatusFilter,
        onlyMismatches: onlyMismatches || undefined,
        search: search.trim() || undefined,
        limit: 50,
      }),
  });

  const remittancesQuery = useQuery({
    queryKey: ['commerce', 'cod-remittances', activeBranchId],
    queryFn: () =>
      commerceApi.listCodRemittances({
        branchId: activeBranchId || undefined,
        limit: 50,
      }),
  });

  const accountsQuery = useQuery({
    queryKey: ['accounts', 'money-accounts-for-cod'],
    queryFn: () => accountsApi.listMoneyAccounts({ isActive: true }),
    enabled: canReconcile,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['commerce', 'cod-reconciliation'] });
    void queryClient.invalidateQueries({ queryKey: ['commerce', 'cod-remittances'] });
    void queryClient.invalidateQueries({ queryKey: ['commerce', 'shipments'] });
  };

  const items = reconQuery.data?.items ?? [];
  const summary = reconQuery.data?.summary;
  const remittances = remittancesQuery.data?.data ?? [];
  const accounts = accountsQuery.data?.accounts ?? [];

  const selectedItems = items.filter((item) => selectedIds.includes(item.id));
  const selectedProviderCode = selectedItems[0]?.providerCode ?? '';

  const remitMutation = useMutation({
    mutationFn: () =>
      commerceApi.createCodRemittance({
        providerCode: selectedProviderCode,
        moneyAccountId: remitAccountId,
        branchId: activeBranchId || undefined,
        referenceNumber: remitRef.trim() || null,
        items: selectedItems.map((item) => ({
          shipmentId: item.id,
          remittedPaisa: item.pendingRemittancePaisa,
          courierFeePaisa: toPaisa(Number(remitFeesById[item.id] || '0')),
        })),
      }),
    onSuccess: (rem) => {
      toast.success(`COD remittance ${rem.remittance_number} recorded`);
      setRemitOpen(false);
      setSelectedIds([]);
      setRemitRef('');
      setRemitFeesById({});
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to record COD remittance')),
  });

  const openDisputeMutation = useMutation({
    mutationFn: () => {
      if (!disputeTarget) throw new Error('No shipment selected');
      return commerceApi.openCodDispute(disputeTarget.id, { reason: disputeReason });
    },
    onSuccess: () => {
      toast.success('COD dispute opened');
      setDisputeTarget(null);
      setDisputeReason('');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to open dispute')),
  });

  const resolveDisputeMutation = useMutation({
    mutationFn: () => {
      if (!resolveTarget) throw new Error('No shipment selected');
      return commerceApi.resolveCodDispute(resolveTarget.id, {
        resolution: resolutionText,
        ...(adjustedCollectedBdt.trim() !== ''
          ? { adjustedCollectedPaisa: toPaisa(Number(adjustedCollectedBdt)) }
          : {}),
      });
    },
    onSuccess: () => {
      toast.success('COD dispute resolved');
      setResolveTarget(null);
      setResolutionText('');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to resolve dispute')),
  });

  const toggleSelect = (item: CodReconciliationItem) => {
    setSelectedIds((prev) =>
      prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id],
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="COD Tracking & Reconciliation"
        description="Reconcile expected vs collected vs remitted Cash-on-Delivery payouts, courier fees, and disputes."
        actions={
          canReconcile ? (
            <Button
              disabled={selectedItems.length === 0}
              onClick={() => {
                const providersSet = new Set(selectedItems.map((i) => i.providerCode));
                if (providersSet.size > 1) {
                  toast.error('Please select shipments from a single courier provider per remittance');
                  return;
                }
                const initialFees: Record<string, string> = {};
                for (const item of selectedItems) {
                  initialFees[item.id] = String(item.courierFeePaisa / 100);
                }
                setRemitFeesById(initialFees);
                if (!remitAccountId && accounts[0]) {
                  setRemitAccountId(accounts[0].id);
                }
                setRemitOpen(true);
              }}
            >
              <Landmark className="h-4 w-4" />
              Record Remittance ({selectedItems.length})
            </Button>
          ) : null
        }
      />

      {summary ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Expected COD
              </CardTitle>
            </CardHeader>
            <CardContent className="text-lg font-bold">
              <MoneyDisplay paisa={summary.totalExpectedPaisa} currency={tenant?.currency} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Collected by Courier
              </CardTitle>
            </CardHeader>
            <CardContent className="text-lg font-bold">
              <MoneyDisplay paisa={summary.totalCollectedPaisa} currency={tenant?.currency} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Remitted to Shop
              </CardTitle>
            </CardHeader>
            <CardContent className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
              <MoneyDisplay paisa={summary.totalRemittedPaisa} currency={tenant?.currency} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Pending Remittance
              </CardTitle>
            </CardHeader>
            <CardContent className="text-lg font-bold">
              <MoneyDisplay paisa={summary.pendingRemittancePaisa} currency={tenant?.currency} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                Open Disputes / Variance
              </CardTitle>
            </CardHeader>
            <CardContent className="flex items-baseline justify-between">
              <span className="text-lg font-bold text-destructive">
                {summary.openDisputesCount}
              </span>
              <span className="text-xs text-muted-foreground">
                Var:{' '}
                <MoneyDisplay paisa={summary.totalVariancePaisa} currency={tenant?.currency} />
              </span>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Tabs defaultValue="reconciliation">
        <TabsList>
          <TabsTrigger value="reconciliation">COD Reconciliation</TabsTrigger>
          <TabsTrigger value="remittances">Remittance Payouts</TabsTrigger>
        </TabsList>

        <TabsContent value="reconciliation" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search tracking code, shipment #, recipient..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select
              value={codStatusFilter}
              onValueChange={(v) => setCodStatusFilter(v as 'ALL' | CodStatus)}
            >
              <SelectTrigger className="w-[190px]">
                <SelectValue placeholder="COD Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All COD Statuses</SelectItem>
                {Object.values(CodStatus).map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={onlyMismatches}
                onChange={(e) => setOnlyMismatches(e.target.checked)}
              />
              Only Mismatches & Open Disputes
            </label>
          </div>

          {reconQuery.isLoading ? (
            <TableSkeleton rows={5} columns={7} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={HandCoins}
              title="No COD shipments to reconcile"
              description="COD shipments appear here once booked with a courier."
            />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10" />
                    <TableHead>Shipment / Courier</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Expected</TableHead>
                    <TableHead className="text-right">Collected</TableHead>
                    <TableHead className="text-right">Remitted</TableHead>
                    <TableHead>Dispute</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const selectable =
                      canReconcile &&
                      item.status === 'DELIVERED' &&
                      item.pendingRemittancePaisa > 0;
                    return (
                      <TableRow key={item.id}>
                        <TableCell>
                          <input
                            type="checkbox"
                            disabled={!selectable}
                            checked={selectedIds.includes(item.id)}
                            onChange={() => toggleSelect(item)}
                          />
                        </TableCell>
                        <TableCell>
                          <div className="font-mono text-sm font-medium">{item.shipmentNumber}</div>
                          <div className="text-xs text-muted-foreground">
                            {item.providerCode} · {item.trackingCode}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={item.codStatus === 'DISPUTED' ? 'destructive' : 'secondary'}>
                            {item.codStatus}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <MoneyDisplay paisa={item.codExpectedPaisa} currency={tenant?.currency} />
                        </TableCell>
                        <TableCell className="text-right">
                          <MoneyDisplay paisa={item.codCollectedPaisa} currency={tenant?.currency} />
                          {item.collectionVariancePaisa !== 0 ? (
                            <div className="text-xs text-destructive">
                              Var:{' '}
                              <MoneyDisplay
                                paisa={item.collectionVariancePaisa}
                                currency={tenant?.currency}
                              />
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right">
                          <MoneyDisplay paisa={item.codRemittedPaisa} currency={tenant?.currency} />
                        </TableCell>
                        <TableCell className="text-xs">
                          {item.disputeStatus === CodDisputeStatus.OPEN ? (
                            <Badge variant="destructive">OPEN</Badge>
                          ) : item.disputeStatus === CodDisputeStatus.RESOLVED ? (
                            <Badge variant="outline">RESOLVED</Badge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {canReconcile ? (
                            item.disputeStatus === CodDisputeStatus.OPEN ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setResolveTarget(item);
                                  setResolutionText('');
                                  setAdjustedCollectedBdt(String(item.codExpectedPaisa / 100));
                                }}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Resolve
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setDisputeTarget(item);
                                  setDisputeReason('');
                                }}
                              >
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Dispute
                              </Button>
                            )
                          ) : null}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="remittances">
          {remittancesQuery.isLoading ? (
            <TableSkeleton rows={4} columns={6} />
          ) : remittances.length === 0 ? (
            <EmptyState
              icon={Landmark}
              title="No COD remittances recorded yet"
              description="Select delivered COD shipments to record a payout into a money account."
            />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Remittance #</TableHead>
                    <TableHead>Courier</TableHead>
                    <TableHead>Account</TableHead>
                    <TableHead className="text-right">Gross COD</TableHead>
                    <TableHead className="text-right">Courier Fee</TableHead>
                    <TableHead className="text-right">Net Received</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {remittances.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <div className="font-mono font-medium">{r.remittance_number}</div>
                        <div className="text-xs text-muted-foreground">
                          {formatDate(r.remitted_at)}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{r.provider_code}</Badge>
                      </TableCell>
                      <TableCell>{r.money_account?.name ?? '—'}</TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={r.gross_cod_paisa} currency={tenant?.currency} />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={r.courier_fee_paisa} currency={tenant?.currency} />
                      </TableCell>
                      <TableCell className="text-right font-semibold">
                        <MoneyDisplay paisa={r.net_received_paisa} currency={tenant?.currency} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* Record Remittance Modal */}
      <Dialog open={remitOpen} onOpenChange={setRemitOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Record COD Remittance ({selectedProviderCode})</DialogTitle>
            <DialogDescription>
              Deposit collected COD payouts into a shop money account and post accounting journals.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Deposit To Money Account</Label>
              <Select value={remitAccountId} onValueChange={setRemitAccountId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} ({a.type})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="remit-ref">Courier Settlement Reference</Label>
              <Input
                id="remit-ref"
                placeholder="e.g. SF-INV-2026-12"
                value={remitRef}
                onChange={(e) => setRemitRef(e.target.value)}
              />
            </div>
            <div className="max-h-48 space-y-2 overflow-y-auto rounded border p-2 text-xs">
              {selectedItems.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono font-medium">{item.shipmentNumber}</div>
                    <div className="text-muted-foreground">
                      Pending:{' '}
                      <MoneyDisplay
                        paisa={item.pendingRemittancePaisa}
                        currency={tenant?.currency}
                      />
                    </div>
                  </div>
                  <div className="w-28 space-y-0.5">
                    <Label className="text-[11px]">Courier Fee</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={remitFeesById[item.id] ?? '0'}
                      onChange={(e) =>
                        setRemitFeesById((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemitOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!remitAccountId || remitMutation.isPending}
              onClick={() => remitMutation.mutate()}
            >
              Confirm Remittance
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Open Dispute Modal */}
      <Dialog open={Boolean(disputeTarget)} onOpenChange={(o) => !o && setDisputeTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Open COD Dispute ({disputeTarget?.shipmentNumber})</DialogTitle>
            <DialogDescription>Flag a COD collection or remittance discrepancy.</DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Describe discrepancy..."
            value={disputeReason}
            onChange={(e) => setDisputeReason(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDisputeTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!disputeReason.trim() || openDisputeMutation.isPending}
              onClick={() => openDisputeMutation.mutate()}
            >
              Open Dispute
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resolve Dispute Modal */}
      <Dialog open={Boolean(resolveTarget)} onOpenChange={(o) => !o && setResolveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resolve COD Dispute ({resolveTarget?.shipmentNumber})</DialogTitle>
            <DialogDescription>{resolveTarget?.disputeReason}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="res-note">Resolution Note</Label>
              <Input
                id="res-note"
                placeholder="e.g. Courier confirmed collected amount"
                value={resolutionText}
                onChange={(e) => setResolutionText(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="res-amt">Adjusted Collected COD (BDT)</Label>
              <Input
                id="res-amt"
                type="number"
                min="0"
                step="0.01"
                value={adjustedCollectedBdt}
                onChange={(e) => setAdjustedCollectedBdt(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResolveTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={!resolutionText.trim() || resolveDisputeMutation.isPending}
              onClick={() => resolveDisputeMutation.mutate()}
            >
              Resolve Dispute
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
