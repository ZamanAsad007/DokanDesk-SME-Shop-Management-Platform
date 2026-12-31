import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { Check, HandCoins, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, customersApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { MoneyDisplay } from '@/components/shared/money-display';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { PendingDueCollectionRecord } from '@/lib/types';

export function PendingCollectionsPage() {
  const { activeBranchId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canApprove = hasPermission(Permission.DUES_COLLECT);

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>(
    'PENDING',
  );
  const [page, setPage] = useState(1);

  const [approveTarget, setApproveTarget] = useState<PendingDueCollectionRecord | null>(null);
  const [approveBranchId, setApproveBranchId] = useState<string>(activeBranchId || '');
  const [approveNotes, setApproveNotes] = useState('');

  const [rejectTarget, setRejectTarget] = useState<PendingDueCollectionRecord | null>(null);
  const [rejectNotes, setRejectNotes] = useState('');

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
  });

  const listQuery = useQuery({
    queryKey: ['customers', 'pending-collections', { statusFilter, page }],
    queryFn: () =>
      customersApi.listPendingCollections({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        page,
        limit: 20,
      }),
  });

  const approveMutation = useMutation({
    mutationFn: () => {
      if (!approveTarget) throw new Error('No request selected');
      return customersApi.approvePendingCollection(approveTarget.id, {
        branchId: approveBranchId || undefined,
        reviewNotes: approveNotes.trim() || undefined,
      });
    },
    onSuccess: () => {
      toast.success('Due payment approved and posted to customer ledger & accounts');
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      setApproveTarget(null);
      setApproveNotes('');
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to approve payment request'));
    },
  });

  const rejectMutation = useMutation({
    mutationFn: () => {
      if (!rejectTarget) throw new Error('No request selected');
      if (rejectNotes.trim().length < 2) {
        throw new Error('Please enter a rejection reason');
      }
      return customersApi.rejectPendingCollection(rejectTarget.id, rejectNotes.trim());
    },
    onSuccess: () => {
      toast.success('Payment request rejected');
      queryClient.invalidateQueries({ queryKey: ['customers', 'pending-collections'] });
      setRejectTarget(null);
      setRejectNotes('');
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to reject payment request'));
    },
  });

  const items = listQuery.data?.data ?? [];
  const meta = listQuery.data?.meta;
  const branches = branchesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pending Due Payments"
        description="Review customer-submitted Pay My Due confirmations before posting them to the customer ledger."
        actions={
          <Select
            value={statusFilter}
            onValueChange={(v) => {
              setStatusFilter(v as typeof statusFilter);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="PENDING">Pending Approval</SelectItem>
              <SelectItem value="APPROVED">Approved</SelectItem>
              <SelectItem value="REJECTED">Rejected</SelectItem>
              <SelectItem value="ALL">All Statuses</SelectItem>
            </SelectContent>
          </Select>
        }
      />

      {listQuery.isLoading ? (
        <TableSkeleton rows={5} columns={6} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={HandCoins}
          title="No payment requests found"
          description="Submissions from customer e-statement Pay My Due links will appear here."
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Reference</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Method / Payer Ref</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <div className="font-mono font-medium">{item.referenceCode}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatDateTime(item.createdAt)}
                    </div>
                  </TableCell>
                  <TableCell>
                    {item.customer ? (
                      <Link
                        to={`/customers/${item.customer.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {item.customer.name}
                      </Link>
                    ) : (
                      '-'
                    )}
                    {item.customer ? (
                      <div className="text-xs text-muted-foreground">
                        Current due: <MoneyDisplay paisa={item.customer.current_due_paisa} />
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-xs">
                    <div className="font-medium">{item.providerName || item.paymentMethod}</div>
                    {item.payerReference ? (
                      <div className="font-mono text-muted-foreground">
                        Ref: {item.payerReference}
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <MoneyDisplay paisa={item.amountPaisa} />
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        item.status === 'APPROVED'
                          ? 'default'
                          : item.status === 'REJECTED'
                            ? 'destructive'
                            : 'secondary'
                      }
                    >
                      {item.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {canApprove && item.status === 'PENDING' ? (
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          onClick={() => {
                            setApproveTarget(item);
                            setApproveBranchId(activeBranchId || branches[0]?.id || '');
                            setApproveNotes('');
                          }}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setRejectTarget(item);
                            setRejectNotes('');
                          }}
                        >
                          <X className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {item.reviewNotes || '-'}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {meta ? <PaginationControls meta={meta} onPageChange={setPage} /> : null}
        </Card>
      )}

      <Dialog open={Boolean(approveTarget)} onOpenChange={(o) => !o && setApproveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve Due Payment ({approveTarget?.referenceCode})</DialogTitle>
            <DialogDescription>
              Approving posts the payment to the customer ledger, reduces due balance, and records
              an inflow in your money account.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-lg border bg-muted/30 p-3 text-sm">
              Amount:{' '}
              <span className="font-bold">
                <MoneyDisplay paisa={approveTarget?.amountPaisa ?? 0} />
              </span>
            </div>
            <div className="space-y-1.5">
              <Label>Branch</Label>
              <Select value={approveBranchId} onValueChange={setApproveBranchId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="approve-notes">Review Notes (optional)</Label>
              <Textarea
                id="approve-notes"
                rows={2}
                value={approveNotes}
                onChange={(e) => setApproveNotes(e.target.value)}
                placeholder="Verified in bKash merchant statement..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApproveTarget(null)}>
              Cancel
            </Button>
            <Button disabled={approveMutation.isPending} onClick={() => approveMutation.mutate()}>
              {approveMutation.isPending ? 'Approving...' : 'Confirm Approval'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(rejectTarget)} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Payment Request ({rejectTarget?.referenceCode})</DialogTitle>
            <DialogDescription>
              Rejecting leaves the customer due balance unchanged.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="reject-notes">Reason for rejection</Label>
            <Textarea
              id="reject-notes"
              rows={3}
              value={rejectNotes}
              onChange={(e) => setRejectNotes(e.target.value)}
              placeholder="Transaction reference not found..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={rejectMutation.isPending}
              onClick={() => rejectMutation.mutate()}
            >
              {rejectMutation.isPending ? 'Rejecting...' : 'Reject Request'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
