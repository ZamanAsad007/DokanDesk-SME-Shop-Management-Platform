import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Permission,
  calculatePurchaseReturnTotals,
  fromPaisa,
} from '@dokandesk/shared';
import { Eye, FileText, Plus, RotateCcw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, purchasingApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate, formatDateTime } from '@/lib/utils';
import type { PurchaseInvoice } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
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

export function PurchaseInvoicesPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canReceive = hasPermission(Permission.PURCHASING_RECEIVE);
  const canViewBranches = hasPermission(Permission.BRANCHES_VIEW);

  const [search, setSearch] = useState('');
  const [supplierId, setSupplierId] = useState<string>('all');
  const [branchId, setBranchId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'RECEIVED' | 'PENDING' | 'CANCELLED'>('all');
  const [page, setPage] = useState(1);
  const [returnsPage, setReturnsPage] = useState(1);

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [returnTarget, setReturnTarget] = useState<PurchaseInvoice | null>(null);
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [returnReason, setReturnReason] = useState('');

  const suppliersQuery = useQuery({
    queryKey: ['purchasing', 'suppliers-filter'],
    queryFn: () => purchasingApi.listSuppliers({ limit: 100 }),
  });

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: canViewBranches,
  });

  const invoicesQuery = useQuery({
    queryKey: ['purchasing', 'invoices', { search, supplierId, branchId, statusFilter, page }],
    queryFn: () =>
      purchasingApi.listInvoices({
        search: search.trim() || undefined,
        supplierId: supplierId === 'all' ? undefined : supplierId,
        branchId: branchId === 'all' ? undefined : branchId,
        status: statusFilter === 'all' ? undefined : statusFilter,
        page,
        limit: 20,
      }),
  });

  const returnsQuery = useQuery({
    queryKey: ['purchasing', 'returns', { supplierId, branchId, returnsPage }],
    queryFn: () =>
      purchasingApi.listReturns({
        supplierId: supplierId === 'all' ? undefined : supplierId,
        branchId: branchId === 'all' ? undefined : branchId,
        page: returnsPage,
        limit: 20,
      }),
  });

  const invoiceDetailQuery = useQuery({
    queryKey: ['purchasing', 'invoice', selectedInvoiceId],
    queryFn: () => purchasingApi.getInvoice(selectedInvoiceId!),
    enabled: Boolean(selectedInvoiceId),
  });

  const openReturnDialog = (invoice: PurchaseInvoice) => {
    const initial: Record<string, number> = {};
    (invoice.items ?? []).forEach((item) => {
      initial[item.product_id] = 0;
    });
    setReturnQuantities(initial);
    setReturnReason('');
    setReturnTarget(invoice);
  };

  const createReturnMutation = useMutation({
    mutationFn: () => {
      if (!returnTarget) throw new Error('No invoice selected');
      const items = (returnTarget.items ?? [])
        .map((item) => ({
          productId: item.product_id,
          quantity: Number(returnQuantities[item.product_id] || 0),
          unitCostPaisa: item.unit_cost_paisa,
        }))
        .filter((item) => item.quantity > 0);

      if (items.length === 0) {
        throw new Error('Enter return quantity for at least one item');
      }

      return purchasingApi.createReturn({
        supplierId: returnTarget.supplier_id,
        branchId: returnTarget.branch_id,
        purchaseInvoiceId: returnTarget.id,
        reason: returnReason.trim() || undefined,
        items,
      });
    },
    onSuccess: (ret) => {
      toast.success(`Purchase return ${ret.return_number} recorded`);
      queryClient.invalidateQueries({ queryKey: ['purchasing'] });
      setReturnTarget(null);
      setSelectedInvoiceId(null);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to record purchase return'));
    },
  });

  const invoices = invoicesQuery.data?.data ?? [];
  const returns = returnsQuery.data?.data ?? [];
  const activeDetail = invoiceDetailQuery.data;

  const returnItemsPreview = (returnTarget?.items ?? [])
    .map((item) => ({
      quantity: Number(returnQuantities[item.product_id] || 0),
      unitCostPaisa: item.unit_cost_paisa,
    }))
    .filter((i) => i.quantity > 0);
  const returnTotalPreview = calculatePurchaseReturnTotals(returnItemsPreview);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchase Invoices & Returns"
        description="Receive supplier stock, recalculate weighted-average cost, and manage returns."
        actions={
          canReceive ? (
            <Button asChild size="sm">
              <Link to="/purchasing/invoices/new">
                <Plus className="h-4 w-4" />
                New Purchase Invoice
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by invoice number..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="pl-9"
          />
        </div>
        <div className="w-48">
          <Select
            value={supplierId}
            onValueChange={(val) => {
              setSupplierId(val);
              setPage(1);
              setReturnsPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="All Suppliers" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Suppliers</SelectItem>
              {(suppliersQuery.data?.data ?? []).map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {canViewBranches && (
          <div className="w-44">
            <Select
              value={branchId}
              onValueChange={(val) => {
                setBranchId(val);
                setPage(1);
                setReturnsPage(1);
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="All Branches" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Branches</SelectItem>
                {(branchesQuery.data ?? []).map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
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
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="RECEIVED">Received</SelectItem>
              <SelectItem value="PENDING">Pending</SelectItem>
              <SelectItem value="CANCELLED">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <Tabs defaultValue="invoices">
        <TabsList>
          <TabsTrigger value="invoices">Purchase Invoices</TabsTrigger>
          <TabsTrigger value="returns">Purchase Returns</TabsTrigger>
        </TabsList>

        <TabsContent value="invoices" className="space-y-4">
          {invoicesQuery.isLoading ? (
            <TableSkeleton rows={6} columns={7} />
          ) : invoices.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No purchase invoices found"
              description="Record a purchase invoice to receive stock into inventory and update supplier payables."
              action={
                canReceive ? (
                  <Button asChild size="sm">
                    <Link to="/purchasing/invoices/new">
                      <Plus className="h-4 w-4" />
                      New Purchase Invoice
                    </Link>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice #</TableHead>
                    <TableHead>Supplier</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Paid</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell className="font-medium">{inv.invoice_number}</TableCell>
                      <TableCell>
                        {inv.supplier ? (
                          <Link
                            to={`/purchasing/suppliers/${inv.supplier.id}`}
                            className="text-primary hover:underline"
                          >
                            {inv.supplier.name}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell>{inv.branch?.name ?? '—'}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(inv.invoice_date)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            inv.status === 'RECEIVED'
                              ? 'success'
                              : inv.status === 'CANCELLED'
                                ? 'destructive'
                                : 'secondary'
                          }
                        >
                          {inv.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-semibold">
                        <MoneyDisplay paisa={inv.total_paisa} />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={inv.paid_amount_paisa} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="View Invoice"
                          onClick={() => setSelectedInvoiceId(inv.id)}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="p-4">
                <PaginationControls meta={invoicesQuery.data?.meta} onPageChange={setPage} />
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="returns" className="space-y-4">
          {returnsQuery.isLoading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : returns.length === 0 ? (
            <EmptyState
              icon={RotateCcw}
              title="No purchase returns recorded"
              description="Open any received purchase invoice to return items back to the supplier."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Return #</TableHead>
                    <TableHead>Supplier</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead className="text-right">Total Credit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {returns.map((ret) => (
                    <TableRow key={ret.id}>
                      <TableCell className="font-medium">{ret.return_number}</TableCell>
                      <TableCell>{ret.supplier?.name ?? '—'}</TableCell>
                      <TableCell>{ret.branch?.name ?? '—'}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(ret.return_date)}
                      </TableCell>
                      <TableCell className="text-sm">{ret.reason || '—'}</TableCell>
                      <TableCell className="text-right font-semibold text-emerald-700">
                        <MoneyDisplay paisa={ret.total_paisa} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="p-4">
                <PaginationControls meta={returnsQuery.data?.meta} onPageChange={setReturnsPage} />
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Invoice Detail Dialog */}
      <Dialog
        open={Boolean(selectedInvoiceId)}
        onOpenChange={(open) => !open && setSelectedInvoiceId(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              Purchase Invoice {activeDetail ? `· ${activeDetail.invoice_number}` : ''}
            </DialogTitle>
            <DialogDescription>
              {activeDetail
                ? `${activeDetail.supplier?.name ?? ''} · ${activeDetail.branch?.name ?? ''} · ${formatDate(activeDetail.invoice_date)}`
                : 'Loading invoice details...'}
            </DialogDescription>
          </DialogHeader>

          {invoiceDetailQuery.isLoading || !activeDetail ? (
            <TableSkeleton rows={3} columns={4} />
          ) : (
            <div className="space-y-4">
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Unit Cost</TableHead>
                      <TableHead className="text-right">Subtotal</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(activeDetail.items ?? []).map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="font-medium">{item.product?.name ?? item.product_id}</div>
                          {item.product?.sku && (
                            <div className="text-xs text-muted-foreground">{item.product.sku}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{item.quantity}</TableCell>
                        <TableCell className="text-right">
                          <MoneyDisplay paisa={item.unit_cost_paisa} />
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          <MoneyDisplay paisa={item.subtotal_paisa} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/40 p-3 text-sm sm:grid-cols-5">
                <div>
                  <span className="text-xs text-muted-foreground">Subtotal</span>
                  <div className="font-medium">
                    <MoneyDisplay paisa={activeDetail.subtotal_paisa} />
                  </div>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">Discount</span>
                  <div className="font-medium">
                    <MoneyDisplay paisa={activeDetail.discount_paisa} />
                  </div>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">Tax + Shipping</span>
                  <div className="font-medium">
                    <MoneyDisplay
                      paisa={activeDetail.tax_paisa + activeDetail.shipping_cost_paisa}
                    />
                  </div>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">Total</span>
                  <div className="font-bold">
                    <MoneyDisplay paisa={activeDetail.total_paisa} />
                  </div>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">Paid</span>
                  <div className="font-semibold text-emerald-700">
                    <MoneyDisplay paisa={activeDetail.paid_amount_paisa} />
                  </div>
                </div>
              </div>

              {activeDetail.notes && (
                <p className="text-xs text-muted-foreground">Notes: {activeDetail.notes}</p>
              )}
            </div>
          )}

          <DialogFooter>
            {canReceive && activeDetail?.status === 'RECEIVED' && (
              <Button
                type="button"
                variant="outline"
                onClick={() => openReturnDialog(activeDetail)}
              >
                <RotateCcw className="h-4 w-4" />
                Create Purchase Return
              </Button>
            )}
            <Button type="button" onClick={() => setSelectedInvoiceId(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Purchase Return Dialog */}
      <Dialog open={Boolean(returnTarget)} onOpenChange={(open) => !open && setReturnTarget(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Purchase Return · {returnTarget?.invoice_number}</DialogTitle>
            <DialogDescription>
              Select item quantities to return to {returnTarget?.supplier?.name}. Stock will be
              deducted and supplier payable reduced.
            </DialogDescription>
          </DialogHeader>

          {returnTarget && (
            <div className="space-y-4">
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead className="text-right">Invoiced</TableHead>
                      <TableHead className="text-right">Unit Cost</TableHead>
                      <TableHead className="w-28 text-right">Return Qty</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(returnTarget.items ?? []).map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="font-medium">
                          {item.product?.name ?? item.product_id}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{item.quantity}</TableCell>
                        <TableCell className="text-right">
                          <MoneyDisplay paisa={item.unit_cost_paisa} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="number"
                            min={0}
                            max={item.quantity}
                            step="1"
                            value={returnQuantities[item.product_id] ?? 0}
                            onChange={(e) =>
                              setReturnQuantities((prev) => ({
                                ...prev,
                                [item.product_id]: Math.max(
                                  0,
                                  Math.min(item.quantity, Number(e.target.value) || 0),
                                ),
                              }))
                            }
                            className="h-8 text-right"
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-2">
                <Label htmlFor="pur-ret-reason">Reason (optional)</Label>
                <Textarea
                  id="pur-ret-reason"
                  rows={2}
                  placeholder="Damaged goods, expired batch, wrong item..."
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-4 py-2 text-sm">
                <span className="text-muted-foreground">
                  Total Credit ({fromPaisa(returnTotalPreview)})
                </span>
                <span className="font-bold">
                  <MoneyDisplay paisa={returnTotalPreview} />
                </span>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setReturnTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={createReturnMutation.isPending || returnTotalPreview <= 0}
              onClick={() => createReturnMutation.mutate()}
            >
              {createReturnMutation.isPending ? 'Submitting...' : 'Confirm Return'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
