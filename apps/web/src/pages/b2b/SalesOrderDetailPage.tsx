import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { ArrowLeft, Ban, Download, FileSpreadsheet, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { b2bApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate, triggerBlobDownload } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export function SalesOrderDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.ORDERS_MANAGE);

  const [challanOpen, setChallanOpen] = useState(false);
  const [deliverQtyByItem, setDeliverQtyByItem] = useState<Record<string, string>>({});
  const [driverName, setDriverName] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [challanNotes, setChallanNotes] = useState('');

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [selectedChallanIds, setSelectedChallanIds] = useState<string[]>([]);
  const [invoiceTermsDays, setInvoiceTermsDays] = useState('');

  const orderQuery = useQuery({
    queryKey: ['b2b', 'orders', 'detail', id],
    queryFn: () => b2bApi.getSalesOrder(id),
    enabled: Boolean(id),
  });

  const challansQuery = useQuery({
    queryKey: ['b2b', 'challans', 'by-order', id],
    queryFn: () => b2bApi.listDeliveryChallans({ salesOrderId: id, limit: 50 }),
    enabled: Boolean(id),
  });

  const order = orderQuery.data;
  const challans = challansQuery.data?.data ?? [];

  const openChallanDialog = () => {
    if (!order?.items) return;
    const initial: Record<string, string> = {};
    for (const item of order.items) {
      const remaining = Math.max(0, Number(item.ordered_quantity) - Number(item.delivered_quantity));
      if (remaining > 0) initial[item.id] = String(remaining);
    }
    setDeliverQtyByItem(initial);
    setDriverName('');
    setVehicleNumber('');
    setChallanNotes('');
    setChallanOpen(true);
  };

  const openInvoiceDialog = () => {
    const unbilledIds = challans.filter((c) => c.status !== 'INVOICED').map((c) => c.id);
    setSelectedChallanIds(unbilledIds);
    setInvoiceTermsDays(order?.credit_terms_days ? String(order.credit_terms_days) : '');
    setInvoiceOpen(true);
  };

  const challanMutation = useMutation({
    mutationFn: () => {
      const items = Object.entries(deliverQtyByItem)
        .map(([salesOrderItemId, q]) => ({ salesOrderItemId, quantity: Number(q) }))
        .filter((i) => i.quantity > 0);
      if (items.length === 0) throw new Error('Enter at least one positive delivery quantity');
      return b2bApi.createDeliveryChallan(id, {
        items,
        driverName: driverName.trim() || undefined,
        vehicleNumber: vehicleNumber.trim() || undefined,
        notes: challanNotes.trim() || undefined,
      });
    },
    onSuccess: (challan) => {
      toast.success(`Dispatched Delivery Challan ${challan.challan_number}`);
      void queryClient.invalidateQueries({ queryKey: ['b2b'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      setChallanOpen(false);
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to dispatch delivery challan')),
  });

  const cancelMutation = useMutation({
    mutationFn: () => {
      if (!cancelReason.trim()) throw new Error('Cancellation reason is required');
      return b2bApi.cancelSalesOrder(id, cancelReason.trim());
    },
    onSuccess: () => {
      toast.success('Sales order cancelled and remaining stock reservation released');
      void queryClient.invalidateQueries({ queryKey: ['b2b'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      setCancelOpen(false);
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to cancel sales order')),
  });

  const invoiceMutation = useMutation({
    mutationFn: () => {
      if (selectedChallanIds.length === 0) throw new Error('Select at least one challan');
      return b2bApi.createInvoiceFromChallans({
        challanIds: selectedChallanIds,
        creditTermsDays: invoiceTermsDays !== '' ? Number(invoiceTermsDays) : undefined,
      });
    },
    onSuccess: (sale) => {
      toast.success(`Generated Invoice ${sale.invoice_number}`);
      void queryClient.invalidateQueries({ queryKey: ['b2b'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      setInvoiceOpen(false);
      navigate(`/sales/${sale.id}`);
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to generate invoice from challans')),
  });

  if (orderQuery.isLoading) return <TableSkeleton rows={5} columns={5} />;
  if (!order) return <div className="p-6 text-muted-foreground">Sales order not found.</div>;

  const canDeliver =
    canManage && (order.status === 'CONFIRMED' || order.status === 'PARTIALLY_DELIVERED');
  const canCancel =
    canManage &&
    (order.status === 'DRAFT' ||
      order.status === 'CONFIRMED' ||
      order.status === 'PARTIALLY_DELIVERED');
  const hasUnbilledChallans = challans.some((c) => c.status !== 'INVOICED' && c.status !== 'CANCELLED');

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm">
        <Link to="/b2b/orders">
          <ArrowLeft className="h-4 w-4" />
          Sales Orders
        </Link>
      </Button>

      <PageHeader
        title={`Order ${order.order_number}`}
        description={`Customer: ${order.customer?.name ?? '—'} · Status: ${order.status}${
          order.credit_terms_days ? ` · Net ${order.credit_terms_days} days` : ''
        }`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                const { blob, filename } = await b2bApi.downloadSalesOrderPdf(order.id);
                triggerBlobDownload(blob, filename || `sales-order-${order.order_number}.pdf`);
              }}
            >
              <Download className="h-4 w-4" />
              Order PDF
            </Button>
            {canDeliver && (
              <Button size="sm" onClick={openChallanDialog}>
                <Truck className="h-4 w-4" />
                Dispatch Challan
              </Button>
            )}
            {canManage && hasUnbilledChallans && (
              <Button size="sm" variant="secondary" onClick={openInvoiceDialog}>
                <FileSpreadsheet className="h-4 w-4" />
                Invoice Challans
              </Button>
            )}
            {canCancel && (
              <Button variant="destructive" size="sm" onClick={() => setCancelOpen(true)}>
                <Ban className="h-4 w-4" />
                Cancel Order
              </Button>
            )}
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Order Items &amp; Fulfillment Progress</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead className="text-right">Ordered</TableHead>
                <TableHead className="text-right">Reserved</TableHead>
                <TableHead className="text-right">Delivered</TableHead>
                <TableHead className="text-right">Invoiced</TableHead>
                <TableHead className="text-right">Unit Price</TableHead>
                <TableHead className="text-right">Line Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(order.items ?? []).map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <div className="font-medium">{item.product_name}</div>
                    <div className="text-xs text-muted-foreground">{item.sku}</div>
                  </TableCell>
                  <TableCell className="text-right">{item.ordered_quantity}</TableCell>
                  <TableCell className="text-right text-amber-700">
                    {item.reserved_quantity}
                  </TableCell>
                  <TableCell className="text-right text-primary">
                    {item.delivered_quantity}
                  </TableCell>
                  <TableCell className="text-right">{item.invoiced_quantity}</TableCell>
                  <TableCell className="text-right">
                    <MoneyDisplay paisa={item.unit_price_paisa} />
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <MoneyDisplay paisa={item.total_paisa} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Delivery Challans ({challans.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {challans.length === 0 ? (
              <p className="text-sm text-muted-foreground">No challans dispatched yet.</p>
            ) : (
              <div className="space-y-2">
                {challans.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-md border p-3 text-sm"
                  >
                    <div>
                      <p className="font-mono font-semibold">{c.challan_number}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(c.dispatched_at)} · {c.items.length} items
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={c.status === 'INVOICED' ? 'success' : 'secondary'}>
                        {c.status}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={async () => {
                          const { blob, filename } = await b2bApi.downloadDeliveryChallanPdf(c.id);
                          triggerBlobDownload(blob, filename || `challan-${c.challan_number}.pdf`);
                        }}
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Generated Invoices ({order.sales?.length ?? 0})</CardTitle>
          </CardHeader>
          <CardContent>
            {(order.sales ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No invoices generated yet.</p>
            ) : (
              <div className="space-y-2">
                {order.sales?.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-md border p-3 text-sm"
                  >
                    <div>
                      <Link
                        to={`/sales/${s.id}`}
                        className="font-mono font-semibold text-primary hover:underline"
                      >
                        {s.invoice_number}
                      </Link>
                      <p className="text-xs text-muted-foreground">{formatDate(s.created_at)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold">
                        <MoneyDisplay paisa={s.total_paisa} />
                      </p>
                      {s.due_paisa > 0 ? (
                        <p className="text-xs text-amber-700">
                          Due: <MoneyDisplay paisa={s.due_paisa} />
                        </p>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Dispatch Challan Dialog */}
      <Dialog open={challanOpen} onOpenChange={setChallanOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Dispatch Delivery Challan</DialogTitle>
            <DialogDescription>
              Specify partial or full delivery quantities per line item. Stock is deducted upon dispatch.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {(order.items ?? []).map((item) => {
              const remaining = Math.max(
                0,
                Number(item.ordered_quantity) - Number(item.delivered_quantity),
              );
              if (remaining <= 0) return null;
              return (
                <div key={item.id} className="flex items-center justify-between gap-3 rounded-md border p-2.5">
                  <div>
                    <p className="text-sm font-medium">{item.product_name}</p>
                    <p className="text-xs text-muted-foreground">Remaining: {remaining}</p>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    max={remaining}
                    step="any"
                    className="w-28"
                    value={deliverQtyByItem[item.id] ?? ''}
                    onChange={(e) =>
                      setDeliverQtyByItem((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                  />
                </div>
              );
            })}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">Driver Name</Label>
                <Input value={driverName} onChange={(e) => setDriverName(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Vehicle #</Label>
                <Input value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Notes</Label>
              <Input value={challanNotes} onChange={(e) => setChallanNotes(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setChallanOpen(false)}>
              Cancel
            </Button>
            <Button disabled={challanMutation.isPending} onClick={() => challanMutation.mutate()}>
              {challanMutation.isPending ? 'Dispatching...' : 'Dispatch Challan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Invoice Challans Dialog */}
      <Dialog open={invoiceOpen} onOpenChange={setInvoiceOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invoice Delivery Challans</DialogTitle>
            <DialogDescription>
              Select unbilled challans to generate a B2B credit invoice with Net terms.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {challans
              .filter((c) => c.status !== 'INVOICED' && c.status !== 'CANCELLED')
              .map((c) => {
                const checked = selectedChallanIds.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className="flex items-center justify-between rounded-md border p-2.5 text-sm cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedChallanIds((prev) =>
                            e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id),
                          )
                        }
                      />
                      <span className="font-mono font-semibold">{c.challan_number}</span>
                    </div>
                    <Badge variant="outline">{c.status}</Badge>
                  </label>
                );
              })}

            <div className="space-y-1.5">
              <Label>Credit Terms (Days, e.g. 15 or 30)</Label>
              <Input
                type="number"
                min="0"
                max="365"
                value={invoiceTermsDays}
                onChange={(e) => setInvoiceTermsDays(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInvoiceOpen(false)}>
              Cancel
            </Button>
            <Button disabled={invoiceMutation.isPending} onClick={() => invoiceMutation.mutate()}>
              {invoiceMutation.isPending ? 'Generating...' : 'Create Invoice'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cancel Order Dialog */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel Sales Order</DialogTitle>
            <DialogDescription>
              All remaining soft stock reservations for this order will be released immediately.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Reason *</Label>
            <Input
              placeholder="Customer cancelled remaining balance"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelOpen(false)}>
              Keep Order
            </Button>
            <Button
              variant="destructive"
              disabled={cancelMutation.isPending}
              onClick={() => cancelMutation.mutate()}
            >
              {cancelMutation.isPending ? 'Cancelling...' : 'Confirm Cancel'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
