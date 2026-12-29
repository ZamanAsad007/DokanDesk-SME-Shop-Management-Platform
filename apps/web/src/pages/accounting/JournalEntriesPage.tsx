import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { JournalEntrySource, JournalEntryStatus, Permission, toPaisa } from '@dokandesk/shared';
import { CheckCircle2, Eye, FileText, Plus, RotateCcw, Trash2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { accountingApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate } from '@/lib/utils';
import type { JournalEntryRecord } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { MoneyDisplay } from '@/components/shared/money-display';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

interface DraftLine {
  accountId: string;
  debit: string;
  credit: string;
  description: string;
}

const STATUS_VARIANT: Record<JournalEntryStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  DRAFT: 'outline',
  PENDING_APPROVAL: 'secondary',
  POSTED: 'default',
  REJECTED: 'destructive',
  REVERSED: 'outline',
};

export function JournalEntriesPage() {
  const { tenant, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = tenant?.currency ?? 'BDT';
  const canManage = hasPermission(Permission.ACCOUNTING_JOURNAL);

  const [statusFilter, setStatusFilter] = useState<'ALL' | JournalEntryStatus>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | JournalEntrySource>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [detailEntry, setDetailEntry] = useState<JournalEntryRecord | null>(null);
  const [rejectTarget, setRejectTarget] = useState<JournalEntryRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [reverseTarget, setReverseTarget] = useState<JournalEntryRecord | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseDate, setReverseDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Manual Voucher Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([
    { accountId: '', debit: '', credit: '', description: '' },
    { accountId: '', debit: '', credit: '', description: '' },
  ]);

  const coaQuery = useQuery({
    queryKey: ['accounting', 'coa', 'active'],
    queryFn: () => accountingApi.listChartOfAccounts({ isActive: true }),
  });

  const entriesQuery = useQuery({
    queryKey: ['accounting', 'journals', { statusFilter, sourceFilter, search, page }],
    queryFn: () =>
      accountingApi.listJournalEntries({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        source: sourceFilter === 'ALL' ? undefined : sourceFilter,
        search: search.trim() || undefined,
        page,
        limit: 20,
      }),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['accounting'] });
  };

  const createMutation = useMutation({
    mutationFn: () => {
      const payloadLines = lines.map((l) => ({
        accountId: l.accountId,
        debitPaisa: l.debit ? toPaisa(l.debit) : 0,
        creditPaisa: l.credit ? toPaisa(l.credit) : 0,
        description: l.description.trim() || null,
      }));
      return accountingApi.createManualJournalEntry({
        entryDate: `${entryDate}T12:00:00.000Z`,
        description: description.trim(),
        submitForApproval: true,
        lines: payloadLines,
      });
    },
    onSuccess: () => {
      toast.success('Manual journal voucher submitted for approval');
      setCreateOpen(false);
      setDescription('');
      setLines([
        { accountId: '', debit: '', credit: '', description: '' },
        { accountId: '', debit: '', credit: '', description: '' },
      ]);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => accountingApi.approveJournalEntry(id),
    onSuccess: () => {
      toast.success('Journal voucher approved and posted');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const rejectMutation = useMutation({
    mutationFn: () => {
      if (!rejectTarget) throw new Error('No voucher selected');
      return accountingApi.rejectJournalEntry(rejectTarget.id, rejectReason.trim());
    },
    onSuccess: () => {
      toast.success('Journal voucher rejected');
      setRejectTarget(null);
      setRejectReason('');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const reverseMutation = useMutation({
    mutationFn: () => {
      if (!reverseTarget) throw new Error('No entry selected');
      return accountingApi.reverseJournalEntry(reverseTarget.id, {
        reversalDate: `${reverseDate}T12:00:00.000Z`,
        reason: reverseReason.trim(),
      });
    },
    onSuccess: () => {
      toast.success('Compensating reversal journal entry posted');
      setReverseTarget(null);
      setReverseReason('');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const totalDraftDebit = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const totalDraftCredit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const isDraftBalanced =
    totalDraftDebit > 0 && Math.abs(totalDraftDebit - totalDraftCredit) < 0.005;

  const entries = entriesQuery.data?.data ?? [];
  const meta = entriesQuery.data?.meta;
  const accounts = coaQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Journal Entries"
        description="Double-entry general journal across automated operational postings and manual vouchers."
        actions={
          canManage ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              New Manual Voucher
            </Button>
          ) : null
        }
      />

      <Card>
        <CardContent className="pt-6">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Input
              placeholder="Search entry # or description..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-[240px]"
            />
            <Select
              value={statusFilter}
              onValueChange={(v) => {
                setStatusFilter(v as 'ALL' | JournalEntryStatus);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                {Object.values(JournalEntryStatus).map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={sourceFilter}
              onValueChange={(v) => {
                setSourceFilter(v as 'ALL' | JournalEntrySource);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Source" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Sources</SelectItem>
                {Object.values(JournalEntrySource).map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {entriesQuery.isLoading ? (
            <TableSkeleton rows={8} columns={7} />
          ) : entries.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No journal entries found"
              description="Operational postings and manual vouchers will appear here."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Entry #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Debit</TableHead>
                    <TableHead className="text-right">Credit</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="font-mono text-xs font-semibold">
                        {entry.entry_number}
                        {entry.is_compensating && (
                          <Badge variant="outline" className="ml-1.5 text-[10px]">
                            Compensating
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">{formatDate(entry.entry_date)}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{entry.source}</Badge>
                      </TableCell>
                      <TableCell className="max-w-[260px] truncate text-sm">
                        {entry.description}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs">
                        <MoneyDisplay paisa={Number(entry.total_debit_paisa)} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs">
                        <MoneyDisplay paisa={Number(entry.total_credit_paisa)} currency={currency} />
                      </TableCell>
                      <TableCell>
                        <Badge variant={STATUS_VARIANT[entry.status as JournalEntryStatus] ?? 'outline'}>
                          {entry.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDetailEntry(entry)}
                            title="Inspect Lines"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          {canManage && entry.status === JournalEntryStatus.PENDING_APPROVAL && (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => approveMutation.mutate(entry.id)}
                                title="Approve & Post"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setRejectTarget(entry)}
                                title="Reject"
                              >
                                <XCircle className="h-3.5 w-3.5 text-destructive" />
                              </Button>
                            </>
                          )}
                          {canManage && entry.status === JournalEntryStatus.POSTED && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setReverseTarget(entry)}
                              title="Reverse with Compensating Entry"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {meta && (
                <PaginationControls
                  meta={{ ...meta, page, limit: 20 }}
                  onPageChange={setPage}
                />
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Inspect Journal Lines */}
      <Dialog open={Boolean(detailEntry)} onOpenChange={(o) => !o && setDetailEntry(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              Journal Entry {detailEntry?.entry_number} ({detailEntry?.status})
            </DialogTitle>
            <DialogDescription>{detailEntry?.description}</DialogDescription>
          </DialogHeader>
          {detailEntry && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Line Memo</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detailEntry.lines.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell className="text-sm font-medium">
                      {line.account ? `${line.account.code} — ${line.account.name}` : line.account_id}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {line.description ?? '—'}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {Number(line.debit_paisa) > 0 ? (
                        <MoneyDisplay paisa={Number(line.debit_paisa)} currency={currency} />
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {Number(line.credit_paisa) > 0 ? (
                        <MoneyDisplay paisa={Number(line.credit_paisa)} currency={currency} />
                      ) : (
                        '—'
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogContent>
      </Dialog>

      {/* Create Manual Voucher */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>New Manual Journal Voucher</DialogTitle>
            <DialogDescription>
              Debits must equal credits. Vouchers require approval before posting to the general ledger.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Entry Date</Label>
                <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label>Description</Label>
                <Input
                  placeholder="e.g. Monthly depreciation or adjustment"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              {lines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-5">
                    <Select
                      value={line.accountId}
                      onValueChange={(v) =>
                        setLines((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, accountId: v } : row)),
                        )
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select account..." />
                      </SelectTrigger>
                      <SelectContent>
                        {accounts.map((acc) => (
                          <SelectItem key={acc.id} value={acc.id}>
                            {acc.code} — {acc.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-2">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Debit"
                      value={line.debit}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, debit: e.target.value, credit: '' } : row,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="col-span-2">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Credit"
                      value={line.credit}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, credit: e.target.value, debit: '' } : row,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="col-span-2">
                    <Input
                      placeholder="Memo"
                      value={line.description}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, description: e.target.value } : row,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="col-span-1 text-right">
                    {lines.length > 2 && (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { accountId: '', debit: '', credit: '', description: '' },
                  ])
                }
              >
                <Plus className="mr-1 h-3.5 w-3.5" /> Add Line
              </Button>
            </div>

            <div className="flex items-center justify-between rounded-md border bg-muted/30 p-3 text-sm">
              <div>
                Total Debits: <span className="font-mono font-semibold">{totalDraftDebit.toFixed(2)}</span>
                {' · '}
                Total Credits: <span className="font-mono font-semibold">{totalDraftCredit.toFixed(2)}</span>
              </div>
              <Badge variant={isDraftBalanced ? 'default' : 'destructive'}>
                {isDraftBalanced ? 'Balanced' : 'Unbalanced'}
              </Badge>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                createMutation.isPending ||
                !isDraftBalanced ||
                !description.trim() ||
                lines.some((l) => !l.accountId)
              }
              onClick={() => createMutation.mutate()}
            >
              Submit for Approval
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject Dialog */}
      <Dialog open={Boolean(rejectTarget)} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Voucher {rejectTarget?.entry_number}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label>Rejection Reason</Label>
            <Input
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Explain why this voucher is rejected..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={rejectMutation.isPending || rejectReason.trim().length < 3}
              onClick={() => rejectMutation.mutate()}
            >
              Reject Voucher
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reverse Dialog */}
      <Dialog open={Boolean(reverseTarget)} onOpenChange={(o) => !o && setReverseTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reverse Entry {reverseTarget?.entry_number}</DialogTitle>
            <DialogDescription>
              Creates a compensating reversal entry in an open accounting period.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Reversal Date (must be in an open period)</Label>
              <Input
                type="date"
                value={reverseDate}
                onChange={(e) => setReverseDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Reason</Label>
              <Input
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="Reason for compensating reversal..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReverseTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={reverseMutation.isPending || reverseReason.trim().length < 3}
              onClick={() => reverseMutation.mutate()}
            >
              Post Reversal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
