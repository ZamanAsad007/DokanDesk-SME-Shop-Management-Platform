import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, parseSerialInputBatch, toPaisa } from '@dokandesk/shared';
import { History, Plus, QrCode, Search, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, catalogApi, inventoryApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';
import type { ProductSerialRecord, SerialNumberStatus } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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

const STATUS_BADGE: Record<
  SerialNumberStatus,
  'success' | 'secondary' | 'warning' | 'destructive' | 'outline'
> = {
  IN_STOCK: 'success',
  SOLD: 'secondary',
  IN_CLAIM: 'warning',
  REPLACED: 'outline',
  RETURNED_TO_SUPPLIER: 'outline',
  DAMAGED: 'destructive',
};

export function SerialsPage() {
  const { activeBranchId, branches, hasAnyPermission } = useAuth();
  const queryClient = useQueryClient();
  const canIntake = hasAnyPermission([
    Permission.INVENTORY_ADJUST,
    Permission.PURCHASING_RECEIVE,
  ]);

  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [page, setPage] = useState(1);

  const [intakeOpen, setIntakeOpen] = useState(false);
  const [intakeBranchId, setIntakeBranchId] = useState(activeBranchId || branches[0]?.id || '');
  const [intakeProductId, setIntakeProductId] = useState('');
  const [intakeRawSerials, setIntakeRawSerials] = useState('');
  const [intakeUnitCost, setIntakeUnitCost] = useState('');
  const [intakeNotes, setIntakeNotes] = useState('');

  const [timelineSerialId, setTimelineSerialId] = useState<string | null>(null);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
  });

  const trackedProductsQuery = useQuery({
    queryKey: ['catalog', 'products-serial-tracked'],
    queryFn: () =>
      catalogApi.listProducts({ isSerialTracked: true, isActive: true, page: 1, limit: 100 }),
  });

  const serialsQuery = useQuery({
    queryKey: ['inventory', 'serials', { search, branchFilter, statusFilter, page }],
    queryFn: () =>
      inventoryApi.listSerials({
        search: search.trim() || undefined,
        branchId: branchFilter === 'all' ? undefined : branchFilter,
        status: statusFilter === 'all' ? undefined : (statusFilter as SerialNumberStatus),
        page,
        limit: 20,
      }),
  });

  const timelineQuery = useQuery({
    queryKey: ['inventory', 'serial-detail', timelineSerialId],
    queryFn: () => inventoryApi.getSerialById(timelineSerialId!),
    enabled: Boolean(timelineSerialId),
  });

  const parsedBatch = parseSerialInputBatch(intakeRawSerials);

  const intakeMutation = useMutation({
    mutationFn: () => {
      if (!intakeBranchId) throw new Error('Select a branch');
      if (!intakeProductId) throw new Error('Select a serial-tracked product');
      if (parsedBatch.serials.length === 0) {
        throw new Error('Enter at least one valid serial/IMEI number');
      }
      return inventoryApi.intakeSerials({
        branchId: intakeBranchId,
        productId: intakeProductId,
        serialNumbers: parsedBatch.serials,
        ...(intakeUnitCost.trim() ? { unitCostPaisa: toPaisa(Number(intakeUnitCost)) } : {}),
        notes: intakeNotes.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(`Registered ${res.intakeCount} serial(s) into stock`);
      setIntakeOpen(false);
      setIntakeRawSerials('');
      setIntakeNotes('');
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to register serials')),
  });

  const handleCsvFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setIntakeRawSerials((prev) =>
        prev.trim() ? `${prev.trim()}\n${String(reader.result || '')}` : String(reader.result || ''),
      );
    };
    reader.readAsText(file);
  };

  const branchOptions = branchesQuery.data ?? branches;
  const items: ProductSerialRecord[] = serialsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Serial / IMEI Registry"
        description="Track every serialized unit across branches, purchases, POS sales, returns, and warranty claims."
        actions={
          canIntake ? (
            <Button onClick={() => setIntakeOpen(true)}>
              <Plus className="h-4 w-4" />
              Intake Serials
            </Button>
          ) : null
        }
      />

      <div className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-3">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search serial, SKU, product, phone..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="pl-9"
          />
        </div>

        <Select
          value={branchFilter}
          onValueChange={(val) => {
            setBranchFilter(val);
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
                {b.name} ({b.code})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={statusFilter}
          onValueChange={(val) => {
            setStatusFilter(val);
            setPage(1);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="All Statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="IN_STOCK">In Stock</SelectItem>
            <SelectItem value="SOLD">Sold</SelectItem>
            <SelectItem value="IN_CLAIM">In Claim</SelectItem>
            <SelectItem value="REPLACED">Replaced</SelectItem>
            <SelectItem value="DAMAGED">Damaged</SelectItem>
            <SelectItem value="RETURNED_TO_SUPPLIER">Returned to Supplier</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {serialsQuery.isLoading ? (
        <TableSkeleton rows={6} columns={6} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={QrCode}
          title="No serial numbers found"
          description="Receive serial-tracked products via Purchase Invoices or intake serials directly."
        />
      ) : (
        <div className="rounded-lg border bg-card p-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Serial / IMEI</TableHead>
                <TableHead>Product</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Customer / Invoice</TableHead>
                <TableHead>Warranty</TableHead>
                <TableHead className="w-24 text-right">Timeline</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-mono text-xs font-semibold">
                    {row.serial_number}
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{row.product?.name ?? '—'}</div>
                    <div className="text-xs text-muted-foreground">{row.product?.sku}</div>
                  </TableCell>
                  <TableCell className="text-xs">{row.branch?.name ?? '—'}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS_BADGE[row.status] ?? 'secondary'}>{row.status}</Badge>
                  </TableCell>
                  <TableCell className="text-xs">
                    {row.customer ? (
                      <div>
                        <p className="font-medium">{row.customer.name}</p>
                        <p className="text-muted-foreground">{row.customer.phone || '—'}</p>
                      </div>
                    ) : row.sale ? (
                      <span>{row.sale.invoice_number}</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    {row.warranty_months > 0 && row.warranty_end_at ? (
                      <span>
                        {row.warranty_months}m (until {row.warranty_end_at.slice(0, 10)})
                      </span>
                    ) : row.product?.warranty_months ? (
                      <span className="text-muted-foreground">
                        {row.product.warranty_months}m policy
                      </span>
                    ) : (
                      <span className="text-muted-foreground">None</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setTimelineSerialId(row.id)}
                    >
                      <History className="h-4 w-4" />
                      History
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="mt-4">
            <PaginationControls meta={serialsQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}

      {/* Manual / Bulk Serial Intake Dialog */}
      <Dialog open={intakeOpen} onOpenChange={setIntakeOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Intake Serial / IMEI Numbers</DialogTitle>
            <DialogDescription>
              Scan, paste, or import a CSV of serial/IMEI numbers into branch stock.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Branch</Label>
                <Select value={intakeBranchId} onValueChange={setIntakeBranchId}>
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
                <Label>Serial-Tracked Product</Label>
                <Select value={intakeProductId} onValueChange={setIntakeProductId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select product" />
                  </SelectTrigger>
                  <SelectContent>
                    {(trackedProductsQuery.data?.products ?? []).map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} ({p.sku})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="intake-serials-text">
                  Serial / IMEI Numbers ({parsedBatch.serials.length} detected)
                </Label>
                <label className="cursor-pointer">
                  <input
                    type="file"
                    accept=".csv,.txt"
                    className="hidden"
                    onChange={(e) => handleCsvFile(e.target.files?.[0])}
                  />
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                    <Upload className="h-3.5 w-3.5" />
                    Import CSV
                  </span>
                </label>
              </div>
              <Textarea
                id="intake-serials-text"
                rows={4}
                className="font-mono text-xs"
                placeholder="Scan or paste serials separated by newline, comma, or tab..."
                value={intakeRawSerials}
                onChange={(e) => setIntakeRawSerials(e.target.value)}
              />
              {parsedBatch.duplicates.length > 0 ? (
                <p className="text-xs text-amber-700">
                  Duplicates ignored: {parsedBatch.duplicates.join(', ')}
                </p>
              ) : null}
              {parsedBatch.invalid.length > 0 ? (
                <p className="text-xs text-destructive">
                  Invalid tokens ignored: {parsedBatch.invalid.join(', ')}
                </p>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="intake-cost">Unit Cost (optional)</Label>
                <Input
                  id="intake-cost"
                  type="number"
                  min="0"
                  step="0.01"
                  value={intakeUnitCost}
                  onChange={(e) => setIntakeUnitCost(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="intake-notes">Notes (optional)</Label>
                <Input
                  id="intake-notes"
                  value={intakeNotes}
                  onChange={(e) => setIntakeNotes(e.target.value)}
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIntakeOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={intakeMutation.isPending || parsedBatch.serials.length === 0}
              onClick={() => intakeMutation.mutate()}
            >
              {intakeMutation.isPending
                ? 'Registering...'
                : `Intake ${parsedBatch.serials.length} Serial(s)`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Serial History Timeline Dialog */}
      <Dialog
        open={Boolean(timelineSerialId)}
        onOpenChange={(open) => {
          if (!open) setTimelineSerialId(null);
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-mono">
              {timelineQuery.data?.serial_number || 'Serial Timeline'}
            </DialogTitle>
            <DialogDescription>
              {timelineQuery.data?.product?.name} · Status: {timelineQuery.data?.status}
            </DialogDescription>
          </DialogHeader>

          {timelineQuery.isLoading ? (
            <TableSkeleton rows={4} columns={3} />
          ) : timelineQuery.data ? (
            <div className="max-h-96 space-y-3 overflow-y-auto pr-1">
              {(timelineQuery.data.history ?? []).map((ev) => (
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
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
