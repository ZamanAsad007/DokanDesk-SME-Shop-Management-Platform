import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OnlineOrderSource, OnlineOrderStatus, Permission, toPaisa } from '@dokandesk/shared';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  MessageSquare,
  Pencil,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { catalogApi, commerceApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate } from '@/lib/utils';
import type { OnlineOrderRecord } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { MoneyDisplay } from '@/components/shared/money-display';
import { QrCodeSvg } from '@/components/shared/QrCodeSvg';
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

const STATUS_VARIANTS: Record<OnlineOrderStatus, 'secondary' | 'default' | 'outline' | 'destructive'> = {
  PENDING: 'secondary',
  CONFIRMED: 'default',
  INVOICED: 'outline',
  CANCELLED: 'destructive',
};

interface DraftItemRow {
  productId: string;
  quantity: string;
  unitPriceBdt: string;
}

export function OnlineOrdersPage() {
  const { tenant, activeBranchId, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canManage = hasPermission(Permission.COMMERCE_MANAGE);
  const canConvert = canManage && hasPermission(Permission.SALES_CREATE);
  const canCourier = hasPermission(Permission.COURIER_MANAGE);

  const [statusFilter, setStatusFilter] = useState<'ALL' | OnlineOrderStatus>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | OnlineOrderSource>('ALL');
  const [search, setSearch] = useState('');

  const [qrOpen, setQrOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OnlineOrderRecord | null>(null);
  const [cancelTarget, setCancelTarget] = useState<OnlineOrderRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [shipmentTarget, setShipmentTarget] = useState<OnlineOrderRecord | null>(null);
  const [shipmentProviderCode, setShipmentProviderCode] = useState('STEADFAST_MOCK');

  const [formSource, setFormSource] = useState<OnlineOrderSource>(OnlineOrderSource.FACEBOOK);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formArea, setFormArea] = useState('');
  const [formDeliveryBdt, setFormDeliveryBdt] = useState('60');
  const [formDiscountBdt, setFormDiscountBdt] = useState('0');
  const [formNotes, setFormNotes] = useState('');
  const [formIsCod, setFormIsCod] = useState(true);
  const [formItems, setFormItems] = useState<DraftItemRow[]>([
    { productId: '', quantity: '1', unitPriceBdt: '' },
  ]);

  const catalogUrl =
    typeof window !== 'undefined' && tenant?.slug
      ? `${window.location.origin}/shop/${tenant.slug}`
      : `/shop/${tenant?.slug ?? ''}`;

  const ordersQuery = useQuery({
    queryKey: ['commerce', 'orders', statusFilter, sourceFilter, search, activeBranchId],
    queryFn: () =>
      commerceApi.listOrders({
        branchId: activeBranchId || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        source: sourceFilter === 'ALL' ? undefined : sourceFilter,
        search: search.trim() || undefined,
        limit: 50,
      }),
  });

  const productsQuery = useQuery({
    queryKey: ['catalog', 'products-for-commerce'],
    queryFn: () => catalogApi.listProducts({ isActive: true, limit: 100 }),
  });

  const providersQuery = useQuery({
    queryKey: ['commerce', 'providers'],
    queryFn: () => commerceApi.listProviders(),
    enabled: canCourier,
  });

  const invalidateOrders = () => {
    void queryClient.invalidateQueries({ queryKey: ['commerce', 'orders'] });
    void queryClient.invalidateQueries({ queryKey: ['commerce', 'shipments'] });
  };

  const resetForm = () => {
    setFormSource(OnlineOrderSource.FACEBOOK);
    setFormName('');
    setFormPhone('');
    setFormAddress('');
    setFormArea('');
    setFormDeliveryBdt('60');
    setFormDiscountBdt('0');
    setFormNotes('');
    setFormIsCod(true);
    setFormItems([{ productId: '', quantity: '1', unitPriceBdt: '' }]);
  };

  const openEditDialog = (order: OnlineOrderRecord) => {
    setEditingOrder(order);
    setFormSource(order.source);
    setFormName(order.customer_name);
    setFormPhone(order.customer_phone);
    setFormAddress(order.delivery_address);
    setFormArea(order.delivery_area ?? '');
    setFormDeliveryBdt(String(order.delivery_charge_paisa / 100));
    setFormDiscountBdt(String(order.discount_paisa / 100));
    setFormNotes(order.notes ?? '');
    setFormIsCod(order.is_cod);
    setFormItems(
      order.items.map((item) => ({
        productId: item.product_id,
        quantity: String(item.quantity),
        unitPriceBdt: String(item.unit_price_paisa / 100),
      })),
    );
  };

  const createMutation = useMutation({
    mutationFn: () =>
      commerceApi.createOrder({
        branchId: activeBranchId || undefined,
        source: formSource,
        customerName: formName,
        customerPhone: formPhone,
        deliveryAddress: formAddress,
        deliveryArea: formArea || null,
        deliveryChargePaisa: toPaisa(Number(formDeliveryBdt || '0')),
        discountPaisa: toPaisa(Number(formDiscountBdt || '0')),
        notes: formNotes || null,
        isCod: formIsCod,
        items: formItems
          .filter((i) => i.productId)
          .map((i) => ({
            productId: i.productId,
            quantity: Number(i.quantity || '1'),
            ...(i.unitPriceBdt ? { unitPricePaisa: toPaisa(Number(i.unitPriceBdt)) } : {}),
          })),
      }),
    onSuccess: (created) => {
      toast.success(`Online order ${created.order_number} created`);
      setCreateOpen(false);
      resetForm();
      invalidateOrders();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create online order')),
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editingOrder) throw new Error('No order selected');
      return commerceApi.updateOrder(editingOrder.id, {
        source: formSource,
        customerName: formName,
        customerPhone: formPhone,
        deliveryAddress: formAddress,
        deliveryArea: formArea || null,
        deliveryChargePaisa: toPaisa(Number(formDeliveryBdt || '0')),
        discountPaisa: toPaisa(Number(formDiscountBdt || '0')),
        notes: formNotes || null,
        isCod: formIsCod,
        items: formItems
          .filter((i) => i.productId)
          .map((i) => ({
            productId: i.productId,
            quantity: Number(i.quantity || '1'),
            ...(i.unitPriceBdt ? { unitPricePaisa: toPaisa(Number(i.unitPriceBdt)) } : {}),
          })),
      });
    },
    onSuccess: (updated) => {
      toast.success(`Order ${updated.order_number} updated`);
      setEditingOrder(null);
      resetForm();
      invalidateOrders();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update order')),
  });

  const notifyOrderMutation = useMutation({
    mutationFn: (payload: { id: string; channel: 'SMS' | 'WHATSAPP' }) =>
      commerceApi.notifyOrder(payload.id, { channel: payload.channel }),
    onSuccess: (res, vars) => {
      if (res.skipped) {
        toast.warning(`Skipped (${res.reason}): customer opted out of ${vars.channel}`);
      } else {
        toast.success(`Order status update sent via ${vars.channel}`);
      }
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to send order update')),
  });

  const confirmMutation = useMutation({
    mutationFn: (id: string) => commerceApi.confirmOrder(id),
    onSuccess: (o) => {
      toast.success(`Order ${o.order_number} confirmed`);
      invalidateOrders();
    },
    onError: (err) => toast.error(formatApiError(err, 'Could not confirm order')),
  });

  const convertMutation = useMutation({
    mutationFn: (id: string) => commerceApi.convertOrderToInvoice(id, {}),
    onSuccess: (o) => {
      toast.success(`Order ${o.order_number} converted to invoice ${o.sale?.invoice_number ?? ''}`);
      invalidateOrders();
    },
    onError: (err) => toast.error(formatApiError(err, 'Could not convert order to invoice')),
  });

  const cancelMutation = useMutation({
    mutationFn: () => {
      if (!cancelTarget) throw new Error('No order selected');
      return commerceApi.cancelOrder(cancelTarget.id, cancelReason);
    },
    onSuccess: (o) => {
      toast.success(`Order ${o.order_number} cancelled`);
      setCancelTarget(null);
      setCancelReason('');
      invalidateOrders();
    },
    onError: (err) => toast.error(formatApiError(err, 'Could not cancel order')),
  });

  const createShipmentMutation = useMutation({
    mutationFn: () => {
      if (!shipmentTarget) throw new Error('No order selected');
      return commerceApi.createShipment({
        onlineOrderId: shipmentTarget.id,
        providerCode: shipmentProviderCode,
      });
    },
    onSuccess: (shp) => {
      toast.success(`Shipment ${shp.shipment_number} (${shp.tracking_code}) created`);
      setShipmentTarget(null);
      invalidateOrders();
    },
    onError: (err) => toast.error(formatApiError(err, 'Could not book shipment')),
  });

  const copyCatalogLink = async () => {
    try {
      await navigator.clipboard.writeText(catalogUrl);
      toast.success('Public catalog link copied');
    } catch {
      toast.info(catalogUrl);
    }
  };

  const orders = ordersQuery.data?.data ?? [];
  const products = productsQuery.data?.products ?? [];
  const providers = providersQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Online Orders & Social Commerce"
        description="Share your shop catalog link/QR and manage incoming Facebook, WhatsApp, Instagram, and catalog orders."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setQrOpen(true)}>
              <QrCode className="h-4 w-4" />
              Share Catalog & QR
            </Button>
            {canManage ? (
              <Button
                onClick={() => {
                  resetForm();
                  setCreateOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                New Social Order
              </Button>
            ) : null}
          </div>
        }
      />

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-0.5">
            <p className="text-xs font-medium uppercase text-muted-foreground">
              Public Catalog URL
            </p>
            <p className="font-mono text-sm">{catalogUrl}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={copyCatalogLink}>
              <Copy className="h-3.5 w-3.5" />
              Copy Link
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to={`/shop/${tenant?.slug ?? ''}`} target="_blank" rel="noreferrer">
                <ExternalLink className="h-3.5 w-3.5" />
                Open Public Catalog
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search order #, customer name, phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as 'ALL' | OnlineOrderStatus)}
        >
          <SelectTrigger className="w-[170px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Statuses</SelectItem>
            {Object.values(OnlineOrderStatus).map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={sourceFilter}
          onValueChange={(v) => setSourceFilter(v as 'ALL' | OnlineOrderSource)}
        >
          <SelectTrigger className="w-[170px]">
            <SelectValue placeholder="Source" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Sources</SelectItem>
            {Object.values(OnlineOrderSource).map((src) => (
              <SelectItem key={src} value={src}>
                {src}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {ordersQuery.isLoading ? (
        <TableSkeleton rows={5} columns={7} />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="No online orders yet"
          description="Share your public catalog QR or log incoming social commerce orders here."
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order #</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Invoice / Shipment</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => {
                const canEdit =
                  canManage &&
                  (order.status === OnlineOrderStatus.PENDING ||
                    order.status === OnlineOrderStatus.CONFIRMED);
                const latestShipment = order.shipments?.[0];

                return (
                  <TableRow key={order.id}>
                    <TableCell>
                      <div className="font-mono font-medium">{order.order_number}</div>
                      <div className="text-xs text-muted-foreground">
                        {formatDate(order.created_at)}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{order.customer_name}</div>
                      <div className="text-xs text-muted-foreground">{order.customer_phone}</div>
                      <div className="max-w-[220px] truncate text-xs text-muted-foreground">
                        {order.delivery_address}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{order.source}</Badge>
                      {order.is_cod ? (
                        <Badge variant="secondary" className="ml-1">
                          COD
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_VARIANTS[order.status]}>{order.status}</Badge>
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      <MoneyDisplay paisa={order.total_paisa} currency={tenant?.currency} />
                      {order.delivery_charge_paisa > 0 ? (
                        <div className="text-xs text-muted-foreground">
                          incl.{' '}
                          <MoneyDisplay
                            paisa={order.delivery_charge_paisa}
                            currency={tenant?.currency}
                          />{' '}
                          delivery
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs">
                      {order.sale ? (
                        <div className="font-mono text-emerald-700 dark:text-emerald-400">
                          {order.sale.invoice_number}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Not invoiced</span>
                      )}
                      {latestShipment ? (
                        <div className="mt-0.5 font-mono text-muted-foreground">
                          {latestShipment.tracking_code} ({latestShipment.status})
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        {canManage && order.status === OnlineOrderStatus.PENDING ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => confirmMutation.mutate(order.id)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Confirm
                          </Button>
                        ) : null}
                        {canEdit ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEditDialog(order)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                        ) : null}
                        {canConvert &&
                        (order.status === OnlineOrderStatus.PENDING ||
                          order.status === OnlineOrderStatus.CONFIRMED) ? (
                          <Button
                            size="sm"
                            onClick={() => convertMutation.mutate(order.id)}
                            disabled={convertMutation.isPending}
                          >
                            <FileText className="h-3.5 w-3.5" />
                            Invoice
                          </Button>
                        ) : null}
                        {canCourier &&
                        order.status !== OnlineOrderStatus.CANCELLED &&
                        !latestShipment ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setShipmentTarget(order)}
                          >
                            <Truck className="h-3.5 w-3.5" />
                            Ship
                          </Button>
                        ) : null}
                        {canManage ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={notifyOrderMutation.isPending}
                            onClick={() =>
                              notifyOrderMutation.mutate({ id: order.id, channel: 'WHATSAPP' })
                            }
                            title="Send status update via WhatsApp"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Notify
                          </Button>
                        ) : null}
                        {canEdit ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive"
                            onClick={() => {
                              setCancelTarget(order);
                              setCancelReason('');
                            }}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Share Catalog & QR Modal */}
      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Shareable Shop Catalog & QR Code</DialogTitle>
            <DialogDescription>
              Customers can scan this QR code or open the link to browse products and submit COD
              order requests without logging in.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-4 py-2">
            <QrCodeSvg value={catalogUrl} size={200} filename={`${tenant?.slug ?? 'shop'}-qr.svg`} />
            <div className="flex w-full items-center gap-2">
              <Input readOnly value={catalogUrl} className="font-mono text-xs" />
              <Button type="button" variant="outline" size="sm" onClick={copyCatalogLink}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Online Order Dialog */}
      <Dialog
        open={createOpen || Boolean(editingOrder)}
        onOpenChange={(open) => {
          if (!open) {
            setCreateOpen(false);
            setEditingOrder(null);
          }
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editingOrder ? `Edit Order ${editingOrder.order_number}` : 'New Social Commerce Order'}
            </DialogTitle>
            <DialogDescription>
              Capture or refine customer details, delivery charges, and ordered items.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (editingOrder) {
                updateMutation.mutate();
              } else {
                createMutation.mutate();
              }
            }}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Channel / Source</Label>
                <Select
                  value={formSource}
                  onValueChange={(v) => setFormSource(v as OnlineOrderSource)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.values(OnlineOrderSource).map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ord-name">Customer Name</Label>
                <Input
                  id="ord-name"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ord-phone">Phone</Label>
                <Input
                  id="ord-phone"
                  required
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="ord-address">Delivery Address</Label>
                <Textarea
                  id="ord-address"
                  required
                  rows={2}
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <div className="space-y-1">
                  <Label htmlFor="ord-area">Delivery Area</Label>
                  <Input
                    id="ord-area"
                    value={formArea}
                    onChange={(e) => setFormArea(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="ord-delivery">Delivery Fee (BDT)</Label>
                    <Input
                      id="ord-delivery"
                      type="number"
                      min="0"
                      step="0.01"
                      value={formDeliveryBdt}
                      onChange={(e) => setFormDeliveryBdt(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ord-discount">Discount (BDT)</Label>
                    <Input
                      id="ord-discount"
                      type="number"
                      min="0"
                      step="0.01"
                      value={formDiscountBdt}
                      onChange={(e) => setFormDiscountBdt(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Order Items</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setFormItems((prev) => [
                      ...prev,
                      { productId: '', quantity: '1', unitPriceBdt: '' },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Item
                </Button>
              </div>
              <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {formItems.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 items-center gap-2">
                    <div className="col-span-6">
                      <select
                        className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                        value={row.productId}
                        required
                        onChange={(e) => {
                          const pid = e.target.value;
                          const prod = products.find((p) => p.id === pid);
                          setFormItems((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    productId: pid,
                                    unitPriceBdt: prod
                                      ? String(prod.sellingPricePaisa / 100)
                                      : item.unitPriceBdt,
                                  }
                                : item,
                            ),
                          );
                        }}
                      >
                        <option value="">Select product...</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.sku})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2">
                      <Input
                        type="number"
                        min="0.001"
                        step="any"
                        placeholder="Qty"
                        value={row.quantity}
                        onChange={(e) =>
                          setFormItems((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, quantity: e.target.value } : item,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="col-span-3">
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Price"
                        value={row.unitPriceBdt}
                        onChange={(e) =>
                          setFormItems((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, unitPriceBdt: e.target.value } : item,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="col-span-1 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={formItems.length <= 1}
                        onClick={() =>
                          setFormItems((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={formIsCod}
                  onChange={(e) => setFormIsCod(e.target.checked)}
                />
                Cash on Delivery (COD)
              </label>
              <Input
                placeholder="Internal notes (optional)"
                className="max-w-xs"
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setCreateOpen(false);
                  setEditingOrder(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {editingOrder ? 'Save Changes' : 'Create Order'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancel Order Modal */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel Order {cancelTarget?.order_number}</DialogTitle>
            <DialogDescription>Provide a reason for cancelling this order.</DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Reason for cancellation"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelTarget(null)}>
              Back
            </Button>
            <Button
              variant="destructive"
              disabled={!cancelReason.trim() || cancelMutation.isPending}
              onClick={() => cancelMutation.mutate()}
            >
              Confirm Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Book Shipment Modal */}
      <Dialog open={Boolean(shipmentTarget)} onOpenChange={(o) => !o && setShipmentTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Book Courier Shipment</DialogTitle>
            <DialogDescription>
              Dispatch order {shipmentTarget?.order_number} via a configured courier provider.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Courier Provider</Label>
              <Select value={shipmentProviderCode} onValueChange={setShipmentProviderCode}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(providers.length > 0
                    ? providers
                    : [
                        { providerCode: 'STEADFAST_MOCK', displayName: 'Steadfast Courier (Mock)' },
                        { providerCode: 'PATHAO_MOCK', displayName: 'Pathao Courier (Mock)' },
                        { providerCode: 'SELF_DELIVERY', displayName: 'Shop Own Rider' },
                      ]
                  ).map((p) => (
                    <SelectItem key={p.providerCode} value={p.providerCode}>
                      {p.displayName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShipmentTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={createShipmentMutation.isPending}
              onClick={() => createShipmentMutation.mutate()}
            >
              Book Shipment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
