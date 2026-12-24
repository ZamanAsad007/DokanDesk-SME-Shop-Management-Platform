import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, fromPaisa, toPaisa } from '@dokandesk/shared';
import {
  CheckCircle2,
  ClipboardCheck,
  History,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, inventoryApi, warrantyApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';
import type {
  ProductSerialRecord,
  WarrantyClaimRecord,
  WarrantyClaimStatus,
  WarrantyCoverageStatus,
} from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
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

const COVERAGE_BADGE: Record<
  WarrantyCoverageStatus,
  'success' | 'destructive' | 'secondary' | 'outline'
> = {
  ACTIVE: 'success',
  EXPIRED: 'destructive',
  UNSOLD: 'secondary',
  NO_WARRANTY: 'outline',
};

const CLAIM_STATUS_BADGE: Record<
  WarrantyClaimStatus,
  'warning' | 'secondary' | 'success' | 'destructive' | 'outline'
> = {
  RECEIVED: 'warning',
  DIAGNOSED: 'secondary',
  REPAIRED: 'outline',
  REPLACED: 'outline',
  DELIVERED: 'success',
  REJECTED: 'destructive',
};

export function WarrantyDeskPage() {
  const { activeBranchId, branches, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.WARRANTY_MANAGE);

  // Tab 1: Lookup state
  const [lookupInput, setLookupInput] = useState('');
  const [lookupQueryText, setLookupQueryText] = useState('');
  const [selectedSerial, setSelectedSerial] = useState<ProductSerialRecord | null>(null);

  // Tab 2: Claims state
  const [claimSearch, setClaimSearch] = useState('');
  const [claimStatusFilter, setClaimStatusFilter] = useState<string>('all');
  const [claimPage, setClaimPage] = useState(1);

  // Create claim modal
  const [createOpen, setCreateOpen] = useState(false);
  const [claimBranchId, setClaimBranchId] = useState(activeBranchId || branches[0]?.id || '');
  const [claimSerialNumber, setClaimSerialNumber] = useState('');
  const [claimIssue, setClaimIssue] = useState('');
  const [claimCustomerName, setClaimCustomerName] = useState('');
  const [claimCustomerPhone, setClaimCustomerPhone] = useState('');

  // Workflow modal
  const [workflowAction, setWorkflowAction] = useState<{
    type: 'DIAGNOSE' | 'RESOLVE' | 'DELIVER' | 'REJECT';
    claim: WarrantyClaimRecord;
  } | null>(null);
  const [wfNotes, setWfNotes] = useState('');
  const [wfRepairCost, setWfRepairCost] = useState('0');
  const [wfPartsCost, setWfPartsCost] = useState('0');
  const [wfCustomerCharge, setWfCustomerCharge] = useState('0');
  const [wfResolutionType, setWfResolutionType] = useState<'REPAIRED' | 'REPLACED'>('REPAIRED');
  const [wfReplacementSerial, setWfReplacementSerial] = useState('');

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
  });

  const lookupQuery = useQuery({
    queryKey: ['warranty', 'lookup', lookupQueryText],
    queryFn: () =>
      warrantyApi.lookup({
        q: lookupQueryText.trim() || undefined,
        limit: 20,
      }),
  });

  const claimsQuery = useQuery({
    queryKey: ['warranty', 'claims', { claimSearch, claimStatusFilter, claimPage }],
    queryFn: () =>
      warrantyApi.listClaims({
        search: claimSearch.trim() || undefined,
        status: claimStatusFilter === 'all' ? undefined : (claimStatusFilter as WarrantyClaimStatus),
        page: claimPage,
        limit: 20,
      }),
  });

  const replacementCandidatesQuery = useQuery({
    queryKey: [
      'warranty',
      'replacement-candidates',
      workflowAction?.claim.branch_id,
      workflowAction?.claim.product_id,
    ],
    queryFn: () =>
      inventoryApi.listAvailableSerials({
        branchId: workflowAction!.claim.branch_id,
        productId: workflowAction!.claim.product_id,
        limit: 50,
      }),
    enabled:
      workflowAction?.type === 'RESOLVE' &&
      wfResolutionType === 'REPLACED' &&
      Boolean(workflowAction.claim.branch_id),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['warranty'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory'] });
  };

  const createClaimMutation = useMutation({
    mutationFn: () =>
      warrantyApi.createClaim({
        branchId: claimBranchId || activeBranchId || branches[0]?.id || '',
        serialNumber: claimSerialNumber.trim(),
        issueDescription: claimIssue.trim(),
        customerName: claimCustomerName.trim() || null,
        customerPhone: claimCustomerPhone.trim() || null,
      }),
    onSuccess: (created) => {
      toast.success(`Warranty claim ${created.claim_number} opened`);
      setCreateOpen(false);
      setClaimSerialNumber('');
      setClaimIssue('');
      setClaimCustomerName('');
      setClaimCustomerPhone('');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to open warranty claim')),
  });

  const workflowMutation = useMutation({
    mutationFn: async () => {
      if (!workflowAction) throw new Error('No claim selected');
      const { type, claim } = workflowAction;
      if (type === 'DIAGNOSE') {
        return warrantyApi.diagnoseClaim(claim.id, {
          diagnosisNotes: wfNotes.trim(),
          repairCostPaisa: toPaisa(Number(wfRepairCost) || 0),
          partsCostPaisa: toPaisa(Number(wfPartsCost) || 0),
          customerChargePaisa: toPaisa(Number(wfCustomerCharge) || 0),
        });
      }
      if (type === 'RESOLVE') {
        return warrantyApi.resolveClaim(claim.id, {
          resolutionType: wfResolutionType,
          resolutionNotes: wfNotes.trim(),
          replacementSerialNumber:
            wfResolutionType === 'REPLACED' ? wfReplacementSerial.trim() : undefined,
          repairCostPaisa: toPaisa(Number(wfRepairCost) || 0),
          partsCostPaisa: toPaisa(Number(wfPartsCost) || 0),
          customerChargePaisa: toPaisa(Number(wfCustomerCharge) || 0),
        });
      }
      if (type === 'DELIVER') {
        return warrantyApi.deliverClaim(claim.id, {
          resolutionNotes: wfNotes.trim() || undefined,
          customerChargePaisa: toPaisa(Number(wfCustomerCharge) || 0),
        });
      }
      return warrantyApi.rejectClaim(claim.id, {
        resolutionNotes: wfNotes.trim(),
      });
    },
    onSuccess: (updated) => {
      toast.success(`Claim ${updated.claim_number} updated to ${updated.status}`);
      setWorkflowAction(null);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update claim')),
  });

  const openClaimForSerial = (serial: ProductSerialRecord) => {
    setClaimSerialNumber(serial.serial_number);
    setClaimBranchId(serial.branch_id || activeBranchId || branches[0]?.id || '');
    setClaimCustomerName(serial.customer?.name ?? '');
    setClaimCustomerPhone(serial.customer?.phone ?? '');
    setClaimIssue('');
    setCreateOpen(true);
  };

  const openWorkflowModal = (
    type: 'DIAGNOSE' | 'RESOLVE' | 'DELIVER' | 'REJECT',
    claim: WarrantyClaimRecord,
  ) => {
    setWorkflowAction({ type, claim });
    setWfNotes('');
    setWfRepairCost(String(fromPaisa(claim.repair_cost_paisa)));
    setWfPartsCost(String(fromPaisa(claim.parts_cost_paisa)));
    setWfCustomerCharge(String(fromPaisa(claim.customer_charge_paisa)));
    setWfResolutionType('REPAIRED');
    setWfReplacementSerial('');
  };

  const branchOptions = branchesQuery.data ?? branches;
  const lookupItems = lookupQuery.data?.items ?? [];
  const claims = claimsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Warranty Desk"
        description="Look up warranty status by serial/IMEI or customer phone, inspect serial lifecycle timelines, and process claims."
        actions={
          canManage ? (
            <Button
              onClick={() => {
                setClaimSerialNumber('');
                setClaimIssue('');
                setClaimCustomerName('');
                setClaimCustomerPhone('');
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              New Warranty Claim
            </Button>
          ) : null
        }
      />

      <Tabs defaultValue="lookup" className="space-y-4">
        <TabsList>
          <TabsTrigger value="lookup">Warranty Lookup & Timeline</TabsTrigger>
          <TabsTrigger value="claims">
            Claims Desk ({claimsQuery.data?.meta?.total ?? claims.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: LOOKUP & SERIAL TIMELINE */}
        <TabsContent value="lookup" className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setLookupQueryText(lookupInput);
            }}
            className="flex flex-wrap gap-2 rounded-lg border bg-card p-4"
          >
            <div className="relative flex-1 min-w-[240px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                aria-label="Lookup by serial, IMEI, customer phone, or invoice"
                placeholder="Search by Serial/IMEI, Customer Phone, Name, or Invoice #..."
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                className="pl-9"
              />
            </div>
            <Button type="submit">Lookup Warranty</Button>
            {lookupQueryText ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setLookupInput('');
                  setLookupQueryText('');
                }}
              >
                Clear
              </Button>
            ) : null}
          </form>

          {lookupQuery.isLoading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : lookupItems.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No matching serials found"
              description="Try searching with a serial/IMEI number, customer phone number, or invoice number."
            />
          ) : (
            <div className="rounded-lg border bg-card p-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Serial / IMEI</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Sale / Date</TableHead>
                    <TableHead>Warranty Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lookupItems.map((item) => {
                    const cov = item.warrantyEvaluation;
                    return (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="font-mono text-xs font-semibold">
                            {item.serial_number}
                          </div>
                          <Badge variant="outline" className="mt-1 text-[10px]">
                            {item.status}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{item.product?.name ?? '—'}</div>
                          <div className="text-xs text-muted-foreground">
                            {item.product?.sku} · Policy:{' '}
                            {item.warranty_months || item.product?.warranty_months || 0}m
                          </div>
                        </TableCell>
                        <TableCell className="text-xs">
                          {item.customer ? (
                            <div>
                              <p className="font-medium">{item.customer.name}</p>
                              <p className="text-muted-foreground">{item.customer.phone || '—'}</p>
                            </div>
                          ) : (
                            <span className="text-muted-foreground">Walk-in / Unsold</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {item.sale ? (
                            <div>
                              <p className="font-medium">{item.sale.invoice_number}</p>
                              <p className="text-muted-foreground">
                                {item.sold_at ? formatDateTime(item.sold_at) : ''}
                              </p>
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {cov ? (
                            <div className="space-y-1">
                              <Badge variant={COVERAGE_BADGE[cov.status]}>{cov.status}</Badge>
                              {cov.status === 'ACTIVE' && cov.remainingDays !== null ? (
                                <p className="text-[11px] text-muted-foreground">
                                  {cov.remainingDays} days left
                                </p>
                              ) : null}
                            </div>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedSerial(item)}
                            >
                              <History className="h-3.5 w-3.5" />
                              Timeline
                            </Button>
                            {canManage && item.status === 'SOLD' ? (
                              <Button size="sm" onClick={() => openClaimForSerial(item)}>
                                Claim
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* TAB 2: CLAIMS WORKFLOW DESK */}
        <TabsContent value="claims" className="space-y-4">
          <div className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search claim #, serial/IMEI, customer phone..."
                value={claimSearch}
                onChange={(e) => {
                  setClaimSearch(e.target.value);
                  setClaimPage(1);
                }}
                className="pl-9"
              />
            </div>

            <Select
              value={claimStatusFilter}
              onValueChange={(val) => {
                setClaimStatusFilter(val);
                setClaimPage(1);
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="All Claim Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Claim Statuses</SelectItem>
                <SelectItem value="RECEIVED">Received</SelectItem>
                <SelectItem value="DIAGNOSED">Diagnosed</SelectItem>
                <SelectItem value="REPAIRED">Repaired</SelectItem>
                <SelectItem value="REPLACED">Replaced</SelectItem>
                <SelectItem value="DELIVERED">Delivered</SelectItem>
                <SelectItem value="REJECTED">Rejected</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {claimsQuery.isLoading ? (
            <TableSkeleton rows={5} columns={7} />
          ) : claims.length === 0 ? (
            <EmptyState
              icon={ShieldAlert}
              title="No warranty claims"
              description="Open a claim from the Warranty Lookup tab or click New Warranty Claim."
            />
          ) : (
            <div className="rounded-lg border bg-card p-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Claim #</TableHead>
                    <TableHead>Serial / Product</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Issue</TableHead>
                    <TableHead>Costs</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Workflow</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {claims.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <div className="font-mono text-xs font-semibold">{c.claim_number}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {formatDateTime(c.received_at)}
                        </div>
                        <Badge
                          variant={c.is_under_warranty ? 'success' : 'secondary'}
                          className="mt-1 text-[10px]"
                        >
                          {c.is_under_warranty ? 'In Warranty' : 'Out of Warranty'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="font-mono text-xs font-semibold">
                          {c.serial?.serial_number ?? '—'}
                        </div>
                        <div className="text-xs text-muted-foreground">{c.product?.name}</div>
                        {c.replacement_serial ? (
                          <div className="text-[11px] text-primary">
                            Replaced with: {c.replacement_serial.serial_number}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div>{c.customer_name || c.customer?.name || 'Walk-in'}</div>
                        <div className="text-muted-foreground">
                          {c.customer_phone || c.customer?.phone || '—'}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[220px] text-xs">
                        <p className="line-clamp-2">{c.issue_description}</p>
                        {c.diagnosis_notes ? (
                          <p className="mt-1 text-muted-foreground">Diag: {c.diagnosis_notes}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">
                        <div>
                          Repair: <MoneyDisplay paisa={c.repair_cost_paisa} />
                        </div>
                        <div>
                          Parts: <MoneyDisplay paisa={c.parts_cost_paisa} />
                        </div>
                        <div className="font-semibold">
                          Charge: <MoneyDisplay paisa={c.customer_charge_paisa} />
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={CLAIM_STATUS_BADGE[c.status]}>{c.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {canManage ? (
                          <div className="flex flex-wrap justify-end gap-1">
                            {c.status === 'RECEIVED' ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openWorkflowModal('DIAGNOSE', c)}
                              >
                                <Wrench className="h-3.5 w-3.5" />
                                Diagnose
                              </Button>
                            ) : null}
                            {c.status === 'RECEIVED' || c.status === 'DIAGNOSED' ? (
                              <>
                                <Button size="sm" onClick={() => openWorkflowModal('RESOLVE', c)}>
                                  <ClipboardCheck className="h-3.5 w-3.5" />
                                  Resolve
                                </Button>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  onClick={() => openWorkflowModal('REJECT', c)}
                                >
                                  Reject
                                </Button>
                              </>
                            ) : null}
                            {c.status === 'REPAIRED' ||
                            c.status === 'REPLACED' ||
                            c.status === 'REJECTED' ? (
                              <Button size="sm" onClick={() => openWorkflowModal('DELIVER', c)}>
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Deliver
                              </Button>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">View only</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <div className="mt-4">
                <PaginationControls meta={claimsQuery.data?.meta} onPageChange={setClaimPage} />
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Serial History Timeline Modal */}
      <Dialog
        open={Boolean(selectedSerial)}
        onOpenChange={(open) => {
          if (!open) setSelectedSerial(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-mono">{selectedSerial?.serial_number}</DialogTitle>
            <DialogDescription>
              {selectedSerial?.product?.name} · Current Status: {selectedSerial?.status}
            </DialogDescription>
          </DialogHeader>

          {selectedSerial ? (
            <div className="space-y-4">
              {selectedSerial.product?.warranty_terms ? (
                <Card>
                  <CardHeader className="py-3">
                    <CardTitle className="text-xs text-muted-foreground">Warranty Terms</CardTitle>
                    <CardDescription className="text-xs text-foreground">
                      {selectedSerial.product.warranty_terms}
                    </CardDescription>
                  </CardHeader>
                </Card>
              ) : null}

              <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                {(selectedSerial.history ?? []).map((ev) => (
                  <div key={ev.id} className="rounded-md border p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline">{ev.event_type}</Badge>
                      <span className="text-muted-foreground">{formatDateTime(ev.created_at)}</span>
                    </div>
                    {ev.notes ? <p className="mt-1.5 text-foreground">{ev.notes}</p> : null}
                    {ev.branch ? (
                      <p className="mt-1 text-muted-foreground">Branch: {ev.branch.name}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Create Warranty Claim Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Open Warranty Claim</DialogTitle>
            <DialogDescription>
              Receive a sold serial/IMEI unit for diagnosis and warranty service.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Service Branch</Label>
              <Select value={claimBranchId} onValueChange={setClaimBranchId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  {branchOptions.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wc-serial">Serial / IMEI *</Label>
              <Input
                id="wc-serial"
                className="font-mono"
                placeholder="IMEI-..."
                value={claimSerialNumber}
                onChange={(e) => setClaimSerialNumber(e.target.value)}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="wc-cust-name">Customer Name</Label>
                <Input
                  id="wc-cust-name"
                  value={claimCustomerName}
                  onChange={(e) => setClaimCustomerName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wc-cust-phone">Customer Phone</Label>
                <Input
                  id="wc-cust-phone"
                  value={claimCustomerPhone}
                  onChange={(e) => setClaimCustomerPhone(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wc-issue">Reported Issue *</Label>
              <Textarea
                id="wc-issue"
                rows={3}
                placeholder="Describe defect or symptom reported by customer..."
                value={claimIssue}
                onChange={(e) => setClaimIssue(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={
                createClaimMutation.isPending ||
                !claimSerialNumber.trim() ||
                claimIssue.trim().length < 3
              }
              onClick={() => createClaimMutation.mutate()}
            >
              {createClaimMutation.isPending ? 'Opening...' : 'Receive Claim'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Claim Workflow Transition Modal */}
      <Dialog
        open={Boolean(workflowAction)}
        onOpenChange={(open) => {
          if (!open) setWorkflowAction(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {workflowAction?.type === 'DIAGNOSE'
                ? 'Diagnose Claim'
                : workflowAction?.type === 'RESOLVE'
                  ? 'Resolve Claim (Repair / Replace)'
                  : workflowAction?.type === 'DELIVER'
                    ? 'Deliver Claimed Item'
                    : 'Reject Claim'}{' '}
              · {workflowAction?.claim.claim_number}
            </DialogTitle>
            <DialogDescription>
              Serial: {workflowAction?.claim.serial?.serial_number} ·{' '}
              {workflowAction?.claim.product?.name}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {workflowAction?.type === 'RESOLVE' ? (
              <>
                <div className="space-y-1.5">
                  <Label>Resolution Type</Label>
                  <Select
                    value={wfResolutionType}
                    onValueChange={(v: 'REPAIRED' | 'REPLACED') => setWfResolutionType(v)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="REPAIRED">Repaired</SelectItem>
                      <SelectItem value="REPLACED">Replaced with In-Stock Unit</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {wfResolutionType === 'REPLACED' ? (
                  <div className="space-y-1.5">
                    <Label>Replacement Serial / IMEI *</Label>
                    <Select value={wfReplacementSerial} onValueChange={setWfReplacementSerial}>
                      <SelectTrigger>
                        <SelectValue placeholder="Choose in-stock serial..." />
                      </SelectTrigger>
                      <SelectContent>
                        {(replacementCandidatesQuery.data?.items ?? []).map((s) => (
                          <SelectItem key={s.id} value={s.serial_number}>
                            {s.serial_number}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </>
            ) : null}

            {workflowAction?.type === 'DIAGNOSE' || workflowAction?.type === 'RESOLVE' ? (
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="wf-repair-cost" className="text-xs">
                    Repair Cost
                  </Label>
                  <Input
                    id="wf-repair-cost"
                    type="number"
                    min="0"
                    step="0.01"
                    value={wfRepairCost}
                    onChange={(e) => setWfRepairCost(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="wf-parts-cost" className="text-xs">
                    Parts Cost
                  </Label>
                  <Input
                    id="wf-parts-cost"
                    type="number"
                    min="0"
                    step="0.01"
                    value={wfPartsCost}
                    onChange={(e) => setWfPartsCost(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="wf-cust-charge" className="text-xs">
                    Customer Charge
                  </Label>
                  <Input
                    id="wf-cust-charge"
                    type="number"
                    min="0"
                    step="0.01"
                    value={wfCustomerCharge}
                    onChange={(e) => setWfCustomerCharge(e.target.value)}
                  />
                </div>
              </div>
            ) : null}

            {workflowAction?.type === 'DELIVER' ? (
              <div className="space-y-1.5">
                <Label htmlFor="wf-deliver-charge">Final Customer Charge</Label>
                <Input
                  id="wf-deliver-charge"
                  type="number"
                  min="0"
                  step="0.01"
                  value={wfCustomerCharge}
                  onChange={(e) => setWfCustomerCharge(e.target.value)}
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="wf-notes">
                {workflowAction?.type === 'DIAGNOSE'
                  ? 'Diagnosis Notes *'
                  : workflowAction?.type === 'DELIVER'
                    ? 'Delivery Notes (optional)'
                    : 'Resolution / Rejection Notes *'}
              </Label>
              <Textarea
                id="wf-notes"
                rows={3}
                value={wfNotes}
                onChange={(e) => setWfNotes(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setWorkflowAction(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={
                workflowMutation.isPending ||
                (workflowAction?.type !== 'DELIVER' && wfNotes.trim().length < 2) ||
                (workflowAction?.type === 'RESOLVE' &&
                  wfResolutionType === 'REPLACED' &&
                  !wfReplacementSerial)
              }
              onClick={() => workflowMutation.mutate()}
            >
              {workflowMutation.isPending ? 'Saving...' : 'Confirm'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
