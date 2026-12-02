import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, ShiftCashMovementType, fromPaisa, toPaisa } from '@dokandesk/shared';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Clock,
  FileBarChart2,
  Lock,
  Printer,
  Unlock,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, salesApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';
import type { ShiftSummary } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { MoneyDisplay } from '@/components/shared/money-display';
import { OpenShiftDialog } from '@/components/pos/OpenShiftDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

export function ShiftsPage() {
  const { activeBranchId, branches, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canViewBranches = hasPermission(Permission.BRANCHES_VIEW);

  const [branchId, setBranchId] = useState(activeBranchId || branches[0]?.id || 'all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'OPEN' | 'CLOSED'>('all');
  const [page, setPage] = useState(1);

  const [openShiftOpen, setOpenShiftOpen] = useState(false);
  const [cashMovementOpen, setCashMovementOpen] = useState(false);
  const [movementType, setMovementType] = useState<ShiftCashMovementType>(
    ShiftCashMovementType.CASH_IN,
  );
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');

  const [closeShiftTarget, setCloseShiftTarget] = useState<ShiftSummary | null>(null);
  const [countedCash, setCountedCash] = useState('');
  const [closeNotes, setCloseNotes] = useState('');

  const [zReportShiftId, setZReportShiftId] = useState<string | null>(null);

  const effectiveBranchForOpen =
    branchId !== 'all' ? branchId : activeBranchId || branches[0]?.id || '';

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: canViewBranches,
  });

  const currentShiftQuery = useQuery({
    queryKey: ['sales', 'shifts', 'current', effectiveBranchForOpen],
    queryFn: () => salesApi.getCurrentShift(effectiveBranchForOpen || undefined),
  });

  const currentShift = currentShiftQuery.data;

  const currentShiftZQuery = useQuery({
    queryKey: ['sales', 'shifts', 'z-report', currentShift?.id],
    queryFn: () => salesApi.getShiftZReport(currentShift!.id),
    enabled: Boolean(currentShift?.id),
  });

  const shiftsQuery = useQuery({
    queryKey: ['sales', 'shifts', 'list', { branchId, statusFilter, page }],
    queryFn: () =>
      salesApi.listShifts({
        branchId: branchId === 'all' ? undefined : branchId,
        status: statusFilter === 'all' ? undefined : statusFilter,
        page,
        limit: 20,
      }),
  });

  const zReportQuery = useQuery({
    queryKey: ['sales', 'shifts', 'z-report', zReportShiftId],
    queryFn: () => salesApi.getShiftZReport(zReportShiftId!),
    enabled: Boolean(zReportShiftId),
  });

  useEffect(() => {
    if (closeShiftTarget && currentShiftZQuery.data && closeShiftTarget.id === currentShift?.id) {
      setCountedCash(String(fromPaisa(currentShiftZQuery.data.expectedCashPaisa)));
    }
  }, [closeShiftTarget, currentShiftZQuery.data, currentShift?.id]);

  const cashMovementMutation = useMutation({
    mutationFn: () => {
      if (!currentShift) throw new Error('No open shift');
      const amountPaisa = toPaisa(Number(movementAmount) || 0);
      if (amountPaisa <= 0) throw new Error('Amount must be greater than 0');
      if (!movementReason.trim()) throw new Error('Reason is required');
      return salesApi.recordShiftCashMovement(currentShift.id, {
        type: movementType,
        amountPaisa,
        reason: movementReason.trim(),
      });
    },
    onSuccess: () => {
      toast.success('Shift cash movement recorded');
      queryClient.invalidateQueries({ queryKey: ['sales', 'shifts'] });
      setCashMovementOpen(false);
      setMovementAmount('');
      setMovementReason('');
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to record cash movement'));
    },
  });

  const closeShiftMutation = useMutation({
    mutationFn: () => {
      if (!closeShiftTarget) throw new Error('No shift selected');
      const countedCashPaisa = toPaisa(Number(countedCash) || 0);
      if (countedCashPaisa < 0) throw new Error('Counted cash cannot be negative');
      return salesApi.closeShift(closeShiftTarget.id, {
        countedCashPaisa,
        notes: closeNotes.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success('Shift closed and Z report generated');
      queryClient.invalidateQueries({ queryKey: ['sales', 'shifts'] });
      queryClient.invalidateQueries({ queryKey: ['pos', 'current-shift'] });
      setCloseShiftTarget(null);
      setCloseNotes('');
      setZReportShiftId(res.shift.id);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to close shift'));
    },
  });

  const shifts = shiftsQuery.data?.data ?? [];
  const expectedForClose =
    closeShiftTarget && currentShiftZQuery.data && closeShiftTarget.id === currentShift?.id
      ? currentShiftZQuery.data.expectedCashPaisa
      : null;
  const countedPaisaPreview = toPaisa(Number(countedCash) || 0);
  const variancePreview =
    expectedForClose !== null ? countedPaisaPreview - expectedForClose : null;

  const branchOptions = branchesQuery.data ?? branches;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shifts & Cash Register"
        description="Open and close cashier shifts, record cash-in/out movements, and review Z reports."
        actions={
          !currentShift ? (
            <Button size="sm" onClick={() => setOpenShiftOpen(true)}>
              <Unlock className="h-4 w-4" />
              Open Shift
            </Button>
          ) : null
        }
      />

      {/* Current Shift Card */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              {currentShift ? (
                <>
                  <Badge variant="success">OPEN SHIFT</Badge>
                  <span>{currentShift.branch?.name ?? 'Active Branch'}</span>
                </>
              ) : (
                <>
                  <Badge variant="secondary">NO OPEN SHIFT</Badge>
                  <span>Register Closed</span>
                </>
              )}
            </CardTitle>
            <CardDescription>
              {currentShift
                ? `Opened ${formatDateTime(currentShift.opened_at)} by ${currentShift.cashier?.name ?? 'Current User'}`
                : 'Open a shift with your starting drawer float before processing cash sales.'}
            </CardDescription>
          </div>

          {currentShift ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setMovementType(ShiftCashMovementType.CASH_IN);
                  setCashMovementOpen(true);
                }}
              >
                <ArrowDownCircle className="h-4 w-4 text-emerald-600" />
                Cash In / Out
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setZReportShiftId(currentShift.id)}
              >
                <FileBarChart2 className="h-4 w-4" />
                Live Z Report
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  setCountedCash(
                    currentShiftZQuery.data
                      ? String(fromPaisa(currentShiftZQuery.data.expectedCashPaisa))
                      : String(fromPaisa(currentShift.opening_float_paisa)),
                  );
                  setCloseShiftTarget(currentShift);
                }}
              >
                <Lock className="h-4 w-4" />
                Close Shift
              </Button>
            </div>
          ) : (
            <Button size="sm" onClick={() => setOpenShiftOpen(true)}>
              <Unlock className="h-4 w-4" />
              Open Shift
            </Button>
          )}
        </CardHeader>

        {currentShift && currentShiftZQuery.data && (
          <CardContent className="grid gap-4 border-t pt-4 sm:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Opening Float</p>
              <p className="text-lg font-semibold">
                <MoneyDisplay paisa={currentShiftZQuery.data.openingFloatPaisa} />
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Net Sales ({currentShiftZQuery.data.salesCount})
              </p>
              <p className="text-lg font-semibold">
                <MoneyDisplay paisa={currentShiftZQuery.data.netSalesPaisa} />
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Cash In / Out</p>
              <p className="text-lg font-semibold">
                +<MoneyDisplay paisa={currentShiftZQuery.data.cashInPaisa} /> / -
                <MoneyDisplay paisa={currentShiftZQuery.data.cashOutPaisa} />
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Expected Drawer Cash</p>
              <p className="text-lg font-bold text-primary">
                <MoneyDisplay paisa={currentShiftZQuery.data.expectedCashPaisa} />
              </p>
            </div>
          </CardContent>
        )}
      </Card>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
        <div className="w-48">
          <Select
            value={branchId}
            onValueChange={(val) => {
              setBranchId(val);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="All Branches" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Branches</SelectItem>
              {branchOptions.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="w-40">
          <Select
            value={statusFilter}
            onValueChange={(val: typeof statusFilter) => {
              setStatusFilter(val);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Shifts</SelectItem>
              <SelectItem value="OPEN">Open</SelectItem>
              <SelectItem value="CLOSED">Closed</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Shifts History */}
      {shiftsQuery.isLoading ? (
        <TableSkeleton rows={5} columns={7} />
      ) : shifts.length === 0 ? (
        <EmptyState
          icon={Clock}
          title="No shifts found"
          description="Open a shift to start tracking cash drawer activity and Z reports."
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Opened At</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Cashier</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Opening Float</TableHead>
                <TableHead className="text-right">Expected</TableHead>
                <TableHead className="text-right">Counted</TableHead>
                <TableHead className="text-right">Variance</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shifts.map((shift) => (
                <TableRow key={shift.id}>
                  <TableCell className="text-xs text-muted-foreground">
                    <div>{formatDateTime(shift.opened_at)}</div>
                    {shift.closed_at && (
                      <div>Closed: {formatDateTime(shift.closed_at)}</div>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{shift.branch?.name ?? '—'}</TableCell>
                  <TableCell className="text-sm">{shift.cashier?.name ?? '—'}</TableCell>
                  <TableCell>
                    <Badge variant={shift.status === 'OPEN' ? 'success' : 'secondary'}>
                      {shift.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyDisplay paisa={shift.opening_float_paisa} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyDisplay paisa={shift.expected_cash_paisa} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyDisplay paisa={shift.counted_cash_paisa} />
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {shift.variance_paisa !== null && shift.variance_paisa !== undefined ? (
                      <span
                        className={
                          shift.variance_paisa < 0
                            ? 'text-destructive'
                            : shift.variance_paisa > 0
                              ? 'text-emerald-700'
                              : ''
                        }
                      >
                        {shift.variance_paisa > 0 ? '+' : ''}
                        <MoneyDisplay paisa={shift.variance_paisa} />
                      </span>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setZReportShiftId(shift.id)}
                      >
                        <FileBarChart2 className="h-3.5 w-3.5" />
                        Z Report
                      </Button>
                      {shift.status === 'OPEN' && (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => {
                            setCountedCash(String(fromPaisa(shift.opening_float_paisa)));
                            setCloseShiftTarget(shift);
                          }}
                        >
                          Close
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="p-4">
            <PaginationControls meta={shiftsQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}

      {/* Open Shift Dialog */}
      <OpenShiftDialog
        open={openShiftOpen}
        onOpenChange={setOpenShiftOpen}
        branchId={effectiveBranchForOpen}
      />

      {/* Cash Movement Dialog */}
      <Dialog open={cashMovementOpen} onOpenChange={setCashMovementOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Shift Cash Movement</DialogTitle>
            <DialogDescription>
              Record cash added to or removed from the drawer during the open shift.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={movementType === ShiftCashMovementType.CASH_IN ? 'default' : 'outline'}
                onClick={() => setMovementType(ShiftCashMovementType.CASH_IN)}
              >
                <ArrowDownCircle className="h-4 w-4" />
                Cash In
              </Button>
              <Button
                type="button"
                variant={movementType === ShiftCashMovementType.CASH_OUT ? 'destructive' : 'outline'}
                onClick={() => setMovementType(ShiftCashMovementType.CASH_OUT)}
              >
                <ArrowUpCircle className="h-4 w-4" />
                Cash Out
              </Button>
            </div>

            <div className="space-y-2">
              <Label htmlFor="shift-mov-amount">Amount</Label>
              <Input
                id="shift-mov-amount"
                type="number"
                min="0.01"
                step="0.01"
                value={movementAmount}
                onChange={(e) => setMovementAmount(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="shift-mov-reason">Reason *</Label>
              <Textarea
                id="shift-mov-reason"
                rows={2}
                placeholder="Petty cash payout, float top-up, safe drop..."
                value={movementReason}
                onChange={(e) => setMovementReason(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCashMovementOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={cashMovementMutation.isPending}
              onClick={() => cashMovementMutation.mutate()}
            >
              {cashMovementMutation.isPending ? 'Saving...' : 'Save Movement'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Close Shift Dialog */}
      <Dialog
        open={Boolean(closeShiftTarget)}
        onOpenChange={(open) => !open && setCloseShiftTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Close Shift & Count Cash</DialogTitle>
            <DialogDescription>
              Enter the physical cash counted in the drawer to compute variance and generate the Z
              report.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {expectedForClose !== null && (
              <div className="flex items-center justify-between rounded-md border bg-muted/40 px-3 py-2 text-sm">
                <span className="text-muted-foreground">Expected Drawer Cash</span>
                <span className="font-semibold">
                  <MoneyDisplay paisa={expectedForClose} />
                </span>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="shift-counted-cash">Counted Cash *</Label>
              <Input
                id="shift-counted-cash"
                type="number"
                min="0"
                step="0.01"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
              />
            </div>

            {variancePreview !== null && (
              <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <span className="text-muted-foreground">Cash Variance</span>
                <span
                  className={`font-bold ${
                    variancePreview < 0
                      ? 'text-destructive'
                      : variancePreview > 0
                        ? 'text-emerald-700'
                        : ''
                  }`}
                >
                  {variancePreview > 0 ? '+' : ''}
                  <MoneyDisplay paisa={variancePreview} />
                </span>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="shift-close-notes">Closing Notes (optional)</Label>
              <Textarea
                id="shift-close-notes"
                rows={2}
                placeholder="Shift handover or variance notes..."
                value={closeNotes}
                onChange={(e) => setCloseNotes(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCloseShiftTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={closeShiftMutation.isPending}
              onClick={() => closeShiftMutation.mutate()}
            >
              {closeShiftMutation.isPending ? 'Closing...' : 'Close Shift & Generate Z Report'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Z Report Dialog */}
      <Dialog
        open={Boolean(zReportShiftId)}
        onOpenChange={(open) => !open && setZReportShiftId(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Shift Z Report</DialogTitle>
            <DialogDescription>
              {zReportQuery.data
                ? `${zReportQuery.data.shift.branch?.name ?? ''} · Cashier: ${zReportQuery.data.shift.cashier?.name ?? ''} · ${formatDateTime(zReportQuery.data.shift.opened_at)}`
                : 'Loading shift Z report...'}
            </DialogDescription>
          </DialogHeader>

          {zReportQuery.isLoading || !zReportQuery.data ? (
            <TableSkeleton rows={4} columns={2} />
          ) : (
            <div className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 rounded-lg border p-3">
                  <h4 className="font-semibold">Sales Summary</h4>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Completed Sales</span>
                    <span>{zReportQuery.data.salesCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Voided Sales</span>
                    <span>{zReportQuery.data.voidedCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Gross Sales</span>
                    <MoneyDisplay paisa={zReportQuery.data.grossSalesPaisa} />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Discounts</span>
                    <MoneyDisplay paisa={zReportQuery.data.totalDiscountsPaisa} />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">VAT</span>
                    <MoneyDisplay paisa={zReportQuery.data.totalVatPaisa} />
                  </div>
                  <div className="flex justify-between border-t pt-1 font-bold">
                    <span>Net Sales</span>
                    <MoneyDisplay paisa={zReportQuery.data.netSalesPaisa} />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Returns Total</span>
                    <MoneyDisplay paisa={zReportQuery.data.totalReturnsPaisa} />
                  </div>
                </div>

                <div className="space-y-1.5 rounded-lg border p-3">
                  <h4 className="font-semibold">Cash Drawer Reconciliation</h4>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Opening Float</span>
                    <MoneyDisplay paisa={zReportQuery.data.openingFloatPaisa} />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Cash Sales</span>
                    <MoneyDisplay paisa={zReportQuery.data.paymentBreakdown.CASH ?? 0} />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Cash Refunds</span>
                    <span>
                      -<MoneyDisplay paisa={zReportQuery.data.cashRefundsPaisa} />
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Cash In</span>
                    <span>
                      +<MoneyDisplay paisa={zReportQuery.data.cashInPaisa} />
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Cash Out</span>
                    <span>
                      -<MoneyDisplay paisa={zReportQuery.data.cashOutPaisa} />
                    </span>
                  </div>
                  <div className="flex justify-between border-t pt-1 font-bold">
                    <span>Expected Cash</span>
                    <MoneyDisplay paisa={zReportQuery.data.expectedCashPaisa} />
                  </div>
                  {zReportQuery.data.shift.status === 'CLOSED' && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Counted Cash</span>
                        <MoneyDisplay paisa={zReportQuery.data.shift.counted_cash_paisa} />
                      </div>
                      <div className="flex justify-between font-bold">
                        <span>Variance</span>
                        <MoneyDisplay paisa={zReportQuery.data.shift.variance_paisa} />
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className="rounded-lg border p-3">
                <h4 className="mb-2 font-semibold">Payment Breakdown</h4>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {Object.entries(zReportQuery.data.paymentBreakdown).map(([method, amt]) => (
                    <div key={method} className="rounded bg-muted/40 p-2">
                      <p className="text-xs text-muted-foreground">{method}</p>
                      <p className="font-semibold">
                        <MoneyDisplay paisa={amt} />
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {zReportQuery.data.cashMovements.length > 0 && (
                <div className="rounded-lg border p-3">
                  <h4 className="mb-2 font-semibold">Cash Movements</h4>
                  <div className="space-y-1">
                    {zReportQuery.data.cashMovements.map((m) => (
                      <div key={m.id} className="flex justify-between text-xs">
                        <span>
                          <Badge variant="outline" className="mr-2">
                            {m.type}
                          </Badge>
                          {m.reason}
                        </span>
                        <span className="font-medium">
                          <MoneyDisplay paisa={m.amount_paisa} />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print Report
            </Button>
            <Button type="button" onClick={() => setZReportShiftId(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
