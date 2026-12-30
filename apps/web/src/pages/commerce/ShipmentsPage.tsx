import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, ShipmentStatus, toPaisa } from '@dokandesk/shared';
import { CheckCircle2, PackageCheck, Plus, RotateCcw, Search, Settings2, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { commerceApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate } from '@/lib/utils';
import type { CourierProviderRecord, ShipmentRecord } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { MoneyDisplay } from '@/components/shared/money-display';
import { TableSkeleton } from '@/components/shared/table-skeleton';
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

const SHIPMENT_BADGE_MAP: Record<
  ShipmentStatus,
  'secondary' | 'default' | 'outline' | 'destructive'
> = {
  PENDING: 'secondary',
  PICKED: 'outline',
  IN_TRANSIT: 'default',
  DELIVERED: 'default',
  RETURNED: 'destructive',
};

export function ShipmentsPage() {
  const { tenant, activeBranchId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManageCourier = hasPermission(Permission.COURIER_MANAGE);

  const [statusFilter, setStatusFilter] = useState<'ALL' | ShipmentStatus>('ALL');
  const [providerFilter, setProviderFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const [bookOpen, setBookOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [selectedProviderCode, setSelectedProviderCode] = useState('STEADFAST_MOCK');

  const [activeShipment, setActiveShipment] = useState<ShipmentRecord | null>(null);
  const [collectedBdt, setCollectedBdt] = useState('');
  const [webhookNotes, setWebhookNotes] = useState('');

  const [providerConfigTarget, setProviderConfigTarget] = useState<CourierProviderRecord | null>(
    null,
  );
  const [cfgDisplayName, setCfgDisplayName] = useState('');
  const [cfgChargeBdt, setCfgChargeBdt] = useState('0');
  const [cfgSecret, setCfgSecret] = useState('');
  const [cfgActive, setCfgActive] = useState(true);

  const providersQuery = useQuery({
    queryKey: ['commerce', 'providers'],
    queryFn: () => commerceApi.listProviders(),
  });

  const shipmentsQuery = useQuery({
    queryKey: ['commerce', 'shipments', statusFilter, providerFilter, search, activeBranchId],
    queryFn: () =>
      commerceApi.listShipments({
        branchId: activeBranchId || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        providerCode: providerFilter === 'ALL' ? undefined : providerFilter,
        search: search.trim() || undefined,
        limit: 50,
      }),
  });

  const ordersQuery = useQuery({
    queryKey: ['commerce', 'orders-for-shipment'],
    queryFn: () => commerceApi.listOrders({ limit: 50 }),
    enabled: bookOpen,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['commerce', 'shipments'] });
    void queryClient.invalidateQueries({ queryKey: ['commerce', 'orders'] });
    void queryClient.invalidateQueries({ queryKey: ['commerce', 'providers'] });
    void queryClient.invalidateQueries({ queryKey: ['commerce', 'cod-reconciliation'] });
  };

  const createShipmentMutation = useMutation({
    mutationFn: () =>
      commerceApi.createShipment({
        onlineOrderId: selectedOrderId,
        providerCode: selectedProviderCode,
      }),
    onSuccess: (shp) => {
      toast.success(`Shipment ${shp.shipment_number} booked (${shp.tracking_code})`);
      setBookOpen(false);
      setSelectedOrderId('');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Could not book shipment')),
  });

  const simulateWebhookMutation = useMutation({
    mutationFn: (payload: { shipmentId: string; status: ShipmentStatus }) =>
      commerceApi.simulateWebhook(payload.shipmentId, {
        status: payload.status,
        ...(payload.status === ShipmentStatus.DELIVERED && collectedBdt.trim() !== ''
          ? { codCollectedPaisa: toPaisa(Number(collectedBdt)) }
          : {}),
        notes: webhookNotes.trim() || undefined,
      }),
    onSuccess: (updated) => {
      toast.success(`Tracking updated to ${updated.status}`);
      setActiveShipment(updated);
      setWebhookNotes('');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Could not update shipment status')),
  });

  const saveProviderMutation = useMutation({
    mutationFn: () => {
      if (!providerConfigTarget) throw new Error('No provider selected');
      return commerceApi.upsertProviderConfig({
        providerCode: providerConfigTarget.providerCode,
        displayName: cfgDisplayName,
        isActive: cfgActive,
        defaultChargePaisa: toPaisa(Number(cfgChargeBdt || '0')),
        ...(cfgSecret.trim() ? { webhookSecret: cfgSecret.trim() } : {}),
      });
    },
    onSuccess: () => {
      toast.success('Courier provider configuration saved');
      setProviderConfigTarget(null);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to save provider config')),
  });

  const providers = providersQuery.data ?? [];
  const shipments = shipmentsQuery.data?.data ?? [];
  const bookableOrders = (ordersQuery.data?.data ?? []).filter(
    (o) => o.status !== 'CANCELLED' && (!o.shipments || o.shipments.length === 0),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Courier Shipments & Tracking"
        description="Book courier parcels, track lifecycle events, simulate webhooks, and automate Return-to-Origin (RTO) restocking."
        actions={
          canManageCourier ? (
            <Button onClick={() => setBookOpen(true)}>
              <Plus className="h-4 w-4" />
              Book Shipment
            </Button>
          ) : null
        }
      />

      {providers.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {providers.map((p) => (
            <Card key={p.providerCode}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{p.displayName}</CardTitle>
                <Badge variant={p.isActive ? 'secondary' : 'outline'}>
                  {p.isActive ? 'Active' : 'Disabled'}
                </Badge>
              </CardHeader>
              <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
                <div>
                  <div>Code: {p.providerCode}</div>
                  <div>
                    Default Fee:{' '}
                    <MoneyDisplay paisa={p.defaultChargePaisa} currency={tenant?.currency} />
                  </div>
                </div>
                {canManageCourier ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setProviderConfigTarget(p);
                      setCfgDisplayName(p.displayName);
                      setCfgChargeBdt(String(p.defaultChargePaisa / 100));
                      setCfgActive(p.isActive);
                      setCfgSecret('');
                    }}
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Configure
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search tracking code, shipment #, recipient..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as 'ALL' | ShipmentStatus)}
        >
          <SelectTrigger className="w-[170px]">
            <SelectValue placeholder="Lifecycle Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Statuses</SelectItem>
            {Object.values(ShipmentStatus).map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={providerFilter} onValueChange={setProviderFilter}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="Courier Provider" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Couriers</SelectItem>
            {providers.map((p) => (
              <SelectItem key={p.providerCode} value={p.providerCode}>
                {p.displayName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {shipmentsQuery.isLoading ? (
        <TableSkeleton rows={5} columns={7} />
      ) : shipments.length === 0 ? (
        <EmptyState
          icon={Truck}
          title="No shipments found"
          description="Book a shipment from an online order or sale invoice to start courier tracking."
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Shipment / Tracking</TableHead>
                <TableHead>Recipient</TableHead>
                <TableHead>Courier</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">COD Expected / Collected</TableHead>
                <TableHead>RTO / Invoice</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shipments.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <div className="font-mono font-medium">{s.shipment_number}</div>
                    <div className="font-mono text-xs text-muted-foreground">{s.tracking_code}</div>
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{s.recipient_name}</div>
                    <div className="text-xs text-muted-foreground">{s.recipient_phone}</div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{s.provider_code}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={SHIPMENT_BADGE_MAP[s.status]}>{s.status}</Badge>
                  </TableCell>
                  <TableCell className="text-right text-sm">
                    <div>
                      <MoneyDisplay paisa={s.cod_expected_paisa} currency={tenant?.currency} />
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Collected:{' '}
                      <MoneyDisplay paisa={s.cod_collected_paisa} currency={tenant?.currency} />
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">
                    {s.sale ? (
                      <div className="font-mono">{s.sale.invoice_number}</div>
                    ) : (
                      <span className="text-muted-foreground">No invoice</span>
                    )}
                    {s.rto_restocked_at ? (
                      <Badge variant="outline" className="mt-1">
                        <RotateCcw className="mr-1 h-3 w-3" />
                        RTO Restocked
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setActiveShipment(s);
                        setCollectedBdt(String(s.cod_expected_paisa / 100));
                      }}
                    >
                      <PackageCheck className="h-3.5 w-3.5" />
                      Track / Webhook
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Book Shipment Modal */}
      <Dialog open={bookOpen} onOpenChange={setBookOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Book New Courier Shipment</DialogTitle>
            <DialogDescription>
              Select an online order and courier provider to generate a tracking code.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Online Order</Label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={selectedOrderId}
                onChange={(e) => setSelectedOrderId(e.target.value)}
              >
                <option value="">Select online order...</option>
                {bookableOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.order_number} · {o.customer_name} ({o.status})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Courier Provider</Label>
              <Select value={selectedProviderCode} onValueChange={setSelectedProviderCode}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {providers.map((p) => (
                    <SelectItem key={p.providerCode} value={p.providerCode}>
                      {p.displayName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBookOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!selectedOrderId || createShipmentMutation.isPending}
              onClick={() => createShipmentMutation.mutate()}
            >
              Book Shipment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tracking Timeline & Simulate Webhook Modal */}
      <Dialog
        open={Boolean(activeShipment)}
        onOpenChange={(o) => !o && setActiveShipment(null)}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Shipment {activeShipment?.shipment_number} ({activeShipment?.tracking_code})
            </DialogTitle>
            <DialogDescription>
              Status: {activeShipment?.status} · COD Status: {activeShipment?.cod_status}
            </DialogDescription>
          </DialogHeader>

          {activeShipment ? (
            <div className="space-y-4">
              <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border p-3 text-xs">
                {activeShipment.events.map((ev) => (
                  <div key={ev.id} className="flex items-start justify-between gap-2 border-b pb-1.5 last:border-b-0">
                    <div>
                      <Badge variant="outline" className="mr-2">
                        {ev.status}
                      </Badge>
                      <span>{ev.notes || ev.source}</span>
                    </div>
                    <span className="shrink-0 text-muted-foreground">
                      {formatDate(ev.occurred_at)}
                    </span>
                  </div>
                ))}
              </div>

              {canManageCourier &&
              activeShipment.status !== ShipmentStatus.DELIVERED &&
              activeShipment.status !== ShipmentStatus.RETURNED ? (
                <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Simulate Courier Webhook Update
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="sim-cod">COD Collected (BDT)</Label>
                      <Input
                        id="sim-cod"
                        type="number"
                        min="0"
                        step="0.01"
                        value={collectedBdt}
                        onChange={(e) => setCollectedBdt(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="sim-notes">Webhook Note</Label>
                      <Input
                        id="sim-notes"
                        placeholder="Optional note..."
                        value={webhookNotes}
                        onChange={(e) => setWebhookNotes(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activeShipment.status === ShipmentStatus.PENDING ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={simulateWebhookMutation.isPending}
                        onClick={() =>
                          simulateWebhookMutation.mutate({
                            shipmentId: activeShipment.id,
                            status: ShipmentStatus.PICKED,
                          })
                        }
                      >
                        Mark Picked
                      </Button>
                    ) : null}
                    {activeShipment.status === ShipmentStatus.PENDING ||
                    activeShipment.status === ShipmentStatus.PICKED ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={simulateWebhookMutation.isPending}
                        onClick={() =>
                          simulateWebhookMutation.mutate({
                            shipmentId: activeShipment.id,
                            status: ShipmentStatus.IN_TRANSIT,
                          })
                        }
                      >
                        Mark In Transit
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      disabled={simulateWebhookMutation.isPending}
                      onClick={() =>
                        simulateWebhookMutation.mutate({
                          shipmentId: activeShipment.id,
                          status: ShipmentStatus.DELIVERED,
                        })
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Delivered
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={simulateWebhookMutation.isPending}
                      onClick={() =>
                        simulateWebhookMutation.mutate({
                          shipmentId: activeShipment.id,
                          status: ShipmentStatus.RETURNED,
                        })
                      }
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Return to Origin (RTO)
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Configure Courier Provider Modal */}
      <Dialog
        open={Boolean(providerConfigTarget)}
        onOpenChange={(o) => !o && setProviderConfigTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Configure {providerConfigTarget?.providerCode}</DialogTitle>
            <DialogDescription>
              Set display name, default delivery charge, and optional HMAC-SHA256 webhook secret.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="cfg-name">Display Name</Label>
              <Input
                id="cfg-name"
                value={cfgDisplayName}
                onChange={(e) => setCfgDisplayName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cfg-fee">Default Delivery Fee (BDT)</Label>
              <Input
                id="cfg-fee"
                type="number"
                min="0"
                step="0.01"
                value={cfgChargeBdt}
                onChange={(e) => setCfgChargeBdt(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cfg-secret">Webhook Secret (Optional)</Label>
              <Input
                id="cfg-secret"
                type="password"
                placeholder="Leave blank to keep existing secret"
                value={cfgSecret}
                onChange={(e) => setCfgSecret(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={cfgActive}
                onChange={(e) => setCfgActive(e.target.checked)}
              />
              Provider Enabled
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setProviderConfigTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={saveProviderMutation.isPending}
              onClick={() => saveProviderMutation.mutate()}
            >
              Save Config
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
