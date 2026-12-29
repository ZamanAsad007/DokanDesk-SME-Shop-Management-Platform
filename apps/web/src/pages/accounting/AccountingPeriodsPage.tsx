import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { Calendar, Lock, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { accountingApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate, formatDateTime } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export function AccountingPeriodsPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canClose = hasPermission(Permission.ACCOUNTING_CLOSE_PERIOD);

  const now = new Date();
  const [closeOpen, setCloseOpen] = useState(false);
  const [year, setYear] = useState(String(now.getUTCFullYear()));
  const [month, setMonth] = useState(String(now.getUTCMonth() + 1));
  const [notes, setNotes] = useState('');

  const periodsQuery = useQuery({
    queryKey: ['accounting', 'periods'],
    queryFn: () => accountingApi.listAccountingPeriods(),
  });

  const closeMutation = useMutation({
    mutationFn: () =>
      accountingApi.closeAccountingPeriod({
        year: Number(year),
        month: Number(month),
        notes: notes.trim() || null,
      }),
    onSuccess: (closed) => {
      toast.success(`Accounting period ${closed.name} closed and locked`);
      setCloseOpen(false);
      setNotes('');
      queryClient.invalidateQueries({ queryKey: ['accounting', 'periods'] });
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const periods = periodsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Accounting Periods"
        description="Close monthly accounting periods to lock historical postings. Corrections after close require compensating entries in an open period."
        actions={
          canClose ? (
            <Button onClick={() => setCloseOpen(true)}>
              <Lock className="mr-2 h-4 w-4" />
              Close Period
            </Button>
          ) : null
        }
      />

      <Card>
        <CardContent className="pt-6">
          {periodsQuery.isLoading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : periods.length === 0 ? (
            <EmptyState
              icon={Calendar}
              title="No accounting periods recorded yet"
              description="Periods are created automatically when transactions post, or you can close a month directly."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Period</TableHead>
                  <TableHead>Date Range</TableHead>
                  <TableHead className="text-right">Journal Entries</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Closed At</TableHead>
                  <TableHead>Notes</TableHead>
                  {canClose && <TableHead className="text-right">Action</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {periods.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-mono font-semibold">{p.name}</TableCell>
                    <TableCell className="text-xs">
                      {formatDate(p.start_date)} — {formatDate(p.end_date)}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {p._count?.journal_entries ?? 0}
                    </TableCell>
                    <TableCell>
                      <Badge variant={p.status === 'CLOSED' ? 'secondary' : 'default'}>
                        {p.status === 'CLOSED' ? (
                          <Lock className="mr-1 h-3 w-3" />
                        ) : (
                          <Unlock className="mr-1 h-3 w-3" />
                        )}
                        {p.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      {p.closed_at ? formatDateTime(p.closed_at) : '—'}
                    </TableCell>
                    <TableCell className="max-w-[240px] truncate text-xs text-muted-foreground">
                      {p.notes ?? '—'}
                    </TableCell>
                    {canClose && (
                      <TableCell className="text-right">
                        {p.status === 'OPEN' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setYear(String(p.year));
                              setMonth(String(p.month));
                              setCloseOpen(true);
                            }}
                          >
                            Close Month
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={closeOpen} onOpenChange={setCloseOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close Accounting Period</DialogTitle>
            <DialogDescription>
              Closing a month permanently locks it against new or backdated postings. Only compensating
              entries in open months will be permitted afterwards.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Year</Label>
                <Input
                  type="number"
                  min={2000}
                  max={2100}
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Month (1–12)</Label>
                <Input
                  type="number"
                  min={1}
                  max={12}
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Closing Notes</Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Month-end sign-off notes..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloseOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={closeMutation.isPending}
              onClick={() => closeMutation.mutate()}
            >
              {closeMutation.isPending ? 'Closing...' : 'Confirm Close & Lock'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
