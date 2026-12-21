import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, fromPaisa, toPaisa } from '@dokandesk/shared';
import {
  ArrowRightCircle,
  Copy,
  Download,
  FileText,
  Plus,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { b2bApi, catalogApi, customersApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate, triggerBlobDownload } from '@/lib/utils';
import type { Quotation } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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

interface DraftQuoteItem {
  productId: string;
  quantity: string;
  unitPriceMajor: string;
  priceSource: string;
}

function statusBadgeVariant(status: Quotation['status']) {
  switch (status) {
    case 'CONVERTED':
      return 'success' as const;
    case 'SENT':
    case 'ACCEPTED':
      return 'default' as const;
    case 'EXPIRED':
    case 'CANCELLED':
      return 'destructive' as const;
    default:
      return 'secondary' as const;
  }
}

export function QuotationsPage() {
  const { activeBranchId, hasPermission, hasAnyPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const canManage = hasPermission(Permission.QUOTES_MANAGE);
  const canConvert = hasAnyPermission([Permission.QUOTES_MANAGE, Permission.ORDERS_MANAGE]);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [creditTermsDays, setCreditTermsDays] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<DraftQuoteItem[]>([
    { productId: '', quantity: '1', unitPriceMajor: '', priceSource: '' },
  ]);

  const quotesQuery = useQuery({
    queryKey: ['b2b', 'quotations', { activeBranchId, statusFilter, page }],
    queryFn: () =>
      b2bApi.listQuotations({
        branchId: activeBranchId ?? undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        page,
        limit: 20,
      }),
  });

  const customersQuery = useQuery({
    queryKey: ['b2b', 'customers-picker'],
    queryFn: () => customersApi.list({ isActive: true, limit: 100 }),
    enabled: createOpen,
  });

  const productsQuery = useQuery({
    queryKey: ['b2b', 'products-picker'],
    queryFn: () => catalogApi.listProducts({ isActive: true, limit: 100 }),
    enabled: createOpen,
  });

  // Auto-resolve tiered prices when customer or line items change
  const itemsResolveKey = JSON.stringify({
    customerId,
    lines: items.map((i) => ({ productId: i.productId, quantity: Number(i.quantity) || 0 })),
  });

  useEffect(() => {
    if (!createOpen) return;
    const valid = items
      .map((i, idx) => ({ idx, productId: i.productId, quantity: Number(i.quantity) }))
      .filter((i) => i.productId && i.quantity > 0);
    if (valid.length === 0) return;

    let cancelled = false;
    void b2bApi
      .resolvePrices({
        customerId: customerId || null,
        items: valid.map((v) => ({ productId: v.productId, quantity: v.quantity })),
      })
      .then((res) => {
        if (cancelled) return;
        const map = new Map(res.items.map((r) => [r.productId, r]));
        setItems((prev) =>
          prev.map((row) => {
            const match = map.get(row.productId);
            if (!match) return row;
            return {
              ...row,
              unitPriceMajor: String(fromPaisa(match.unitPricePaisa)),
              priceSource: match.appliedPriceListName ?? 'Base Price',
            };
          }),
        );
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [createOpen, itemsResolveKey]);

  const createMutation = useMutation({
    mutationFn: () => {
      if (!activeBranchId) throw new Error('Select an active branch first');
      if (!customerId) throw new Error('Select a customer');
      const parsedItems = items
        .filter((i) => i.productId && Number(i.quantity) > 0)
        .map((i) => ({
          productId: i.productId,
          quantity: Number(i.quantity),
          ...(i.unitPriceMajor !== '' ? { unitPricePaisa: toPaisa(Number(i.unitPriceMajor)) } : {}),
        }));
      if (parsedItems.length === 0) throw new Error('Add at least one valid product row');

      return b2bApi.createQuotation({
        branchId: activeBranchId,
        customerId,
        validUntil: validUntil ? new Date(validUntil) : undefined,
        creditTermsDays: creditTermsDays !== '' ? Number(creditTermsDays) : undefined,
        notes: notes.trim() || undefined,
        items: parsedItems,
      });
    },
    onSuccess: () => {
      toast.success('Quotation created');
      void queryClient.invalidateQueries({ queryKey: ['b2b', 'quotations'] });
      setCreateOpen(false);
      setItems([{ productId: '', quantity: '1', unitPriceMajor: '', priceSource: '' }]);
      setNotes('');
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create quotation')),
  });

  const sendMutation = useMutation({
    mutationFn: (id: string) => b2bApi.sendQuotation(id, {}),
    onSuccess: (q) => {
      toast.success(`Quotation ${q.quote_number} marked as sent`);
      void queryClient.invalidateQueries({ queryKey: ['b2b', 'quotations'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to send quotation')),
  });

  const expireMutation = useMutation({
    mutationFn: (id: string) => b2bApi.expireQuotation(id),
    onSuccess: () => {
      toast.success('Quotation expired');
      void queryClient.invalidateQueries({ queryKey: ['b2b', 'quotations'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to expire quotation')),
  });

  const convertMutation = useMutation({
    mutationFn: (id: string) => b2bApi.convertQuotation(id, {}),
    onSuccess: (order) => {
      toast.success(`Converted to Sales Order ${order.order_number} (stock reserved)`);
      void queryClient.invalidateQueries({ queryKey: ['b2b'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      navigate(`/b2b/orders/${order.id}`);
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to convert quotation')),
  });

  const copyPublicLink = async (token: string | null) => {
    if (!token) return;
    const url = `${window.location.origin}/quotes/public/${token}`;
    await navigator.clipboard.writeText(url);
    toast.success('Public quotation link copied');
  };

  const handleDownloadPdf = async (q: Quotation) => {
    try {
      const { blob, filename } = await b2bApi.downloadQuotationPdf(q.id);
      triggerBlobDownload(blob, filename || `quotation-${q.quote_number}.pdf`);
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to download quotation PDF'));
    }
  };

  const quotations = quotesQuery.data?.data ?? [];
  const customers = customersQuery.data?.data ?? [];
  const products = productsQuery.data?.products ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="B2B Quotations"
        description="Create tiered customer quotes, share public links or PDFs, and convert approved quotes to sales orders."
        actions={
          canManage ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              New Quotation
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
        <div className="w-48">
          <Select
            value={statusFilter}
            onValueChange={(v) => {
              setStatusFilter(v);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Filter status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Statuses</SelectItem>
              <SelectItem value="DRAFT">Draft</SelectItem>
              <SelectItem value="SENT">Sent</SelectItem>
              <SelectItem value="CONVERTED">Converted</SelectItem>
              <SelectItem value="EXPIRED">Expired</SelectItem>
              <SelectItem value="CANCELLED">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {quotesQuery.isLoading ? (
        <TableSkeleton rows={5} columns={6} />
      ) : quotations.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No quotations found"
          description="Create a quotation to send tiered wholesale pricing to a B2B customer."
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Quote #</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Valid Until</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {quotations.map((q) => (
                <TableRow key={q.id}>
                  <TableCell className="font-mono text-xs font-semibold">
                    {q.quote_number}
                    {q.converted_order_id ? (
                      <div>
                        <Link
                          to={`/b2b/orders/${q.converted_order_id}`}
                          className="text-[11px] font-normal text-primary hover:underline"
                        >
                          View Sales Order →
                        </Link>
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell>{q.customer?.name ?? '—'}</TableCell>
                  <TableCell className="text-xs">
                    {q.valid_until ? formatDate(q.valid_until) : 'No expiry'}
                  </TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(q.status)}>{q.status}</Badge>
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <MoneyDisplay paisa={q.total_paisa} />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Download PDF"
                        onClick={() => void handleDownloadPdf(q)}
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                      {q.public_token ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Copy Share Link"
                          onClick={() => void copyPublicLink(q.public_token)}
                        >
                          <Copy className="h-4 w-4" />
                        </Button>
                      ) : null}
                      {canManage && (q.status === 'DRAFT' || q.status === 'SENT') && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => sendMutation.mutate(q.id)}
                          >
                            <Send className="h-3.5 w-3.5" />
                            Send
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => expireMutation.mutate(q.id)}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Expire
                          </Button>
                        </>
                      )}
                      {canConvert &&
                        (q.status === 'DRAFT' || q.status === 'SENT' || q.status === 'ACCEPTED') && (
                          <Button
                            size="sm"
                            disabled={convertMutation.isPending}
                            onClick={() => convertMutation.mutate(q.id)}
                          >
                            <ArrowRightCircle className="h-3.5 w-3.5" />
                            Convert
                          </Button>
                        )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="p-4">
            <PaginationControls meta={quotesQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}

      {/* Create Quotation Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>New B2B Quotation</DialogTitle>
            <DialogDescription>
              Prices automatically adjust to the selected customer group and quantity tiers.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Customer *</Label>
                <Select value={customerId} onValueChange={setCustomerId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select customer" />
                  </SelectTrigger>
                  <SelectContent>
                    {customers.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                        {c.customer_group ? ` (${c.customer_group.name})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Valid Until</Label>
                <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Credit Terms (Days)</Label>
                <Input
                  type="number"
                  min="0"
                  max="365"
                  placeholder="Inherit customer/group"
                  value={creditTermsDays}
                  onChange={(e) => setCreditTermsDays(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Line Items</Label>
              {items.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 items-end gap-2 rounded-md border p-2.5">
                  <div className="col-span-5 space-y-1">
                    <Label className="text-xs">Product</Label>
                    <Select
                      value={row.productId}
                      onValueChange={(val) =>
                        setItems((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, productId: val } : r)),
                        )
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select product" />
                      </SelectTrigger>
                      <SelectContent>
                        {products.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name} ({p.sku})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-2 space-y-1">
                    <Label className="text-xs">Qty</Label>
                    <Input
                      type="number"
                      min="0.001"
                      step="any"
                      value={row.quantity}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)),
                        )
                      }
                    />
                  </div>
                  <div className="col-span-4 space-y-1">
                    <Label className="text-xs">
                      Unit Price {row.priceSource ? `(${row.priceSource})` : ''}
                    </Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.unitPriceMajor}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, unitPriceMajor: e.target.value } : r,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { productId: '', quantity: '1', unitPriceMajor: '', priceSource: '' },
                  ])
                }
              >
                <Plus className="h-4 w-4" />
                Add Line
              </Button>
            </div>

            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button disabled={createMutation.isPending} onClick={() => createMutation.mutate()}>
              {createMutation.isPending ? 'Creating...' : 'Create Quotation'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
