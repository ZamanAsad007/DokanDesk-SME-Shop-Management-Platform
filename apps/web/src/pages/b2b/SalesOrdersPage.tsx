import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { ClipboardCheck, Eye, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { b2bApi, catalogApi, customersApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate } from '@/lib/utils';
import type { SalesOrder } from '@/lib/types';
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

function orderStatusVariant(status: SalesOrder['status']) {
  switch (status) {
    case 'DELIVERED':
      return 'success' as const;
    case 'PARTIALLY_DELIVERED':
    case 'CONFIRMED':
      return 'default' as const;
    case 'CANCELLED':
      return 'destructive' as const;
    default:
      return 'secondary' as const;
  }
}

export function SalesOrdersPage() {
  const { activeBranchId, hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.ORDERS_MANAGE);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [creditTermsDays, setCreditTermsDays] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<Array<{ productId: string; quantity: string }>>([
    { productId: '', quantity: '1' },
  ]);

  const ordersQuery = useQuery({
    queryKey: ['b2b', 'orders', { activeBranchId, statusFilter, page }],
    queryFn: () =>
      b2bApi.listSalesOrders({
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

  const createMutation = useMutation({
    mutationFn: () => {
      if (!activeBranchId) throw new Error('Select an active branch first');
      if (!customerId) throw new Error('Select a customer');
      const parsedItems = items
        .filter((i) => i.productId && Number(i.quantity) > 0)
        .map((i) => ({ productId: i.productId, quantity: Number(i.quantity) }));
      if (parsedItems.length === 0) throw new Error('Add at least one item');

      return b2bApi.createSalesOrder({
        branchId: activeBranchId,
        customerId,
        creditTermsDays: creditTermsDays !== '' ? Number(creditTermsDays) : undefined,
        saveAsDraft: false,
        notes: notes.trim() || undefined,
        items: parsedItems,
      });
    },
    onSuccess: (order) => {
      toast.success(`Sales Order ${order.order_number} confirmed & stock reserved`);
      void queryClient.invalidateQueries({ queryKey: ['b2b'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      setCreateOpen(false);
      navigate(`/b2b/orders/${order.id}`);
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create sales order')),
  });

  const orders = ordersQuery.data?.data ?? [];
  const customers = customersQuery.data?.data ?? [];
  const products = productsQuery.data?.products ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="B2B Sales Orders"
        description="Reserve branch stock softly, dispatch partial or full delivery challans, and bill customers on credit terms."
        actions={
          canManage ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              New Sales Order
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
        <div className="w-52">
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
              <SelectItem value="CONFIRMED">Confirmed</SelectItem>
              <SelectItem value="PARTIALLY_DELIVERED">Partially Delivered</SelectItem>
              <SelectItem value="DELIVERED">Delivered</SelectItem>
              <SelectItem value="CANCELLED">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {ordersQuery.isLoading ? (
        <TableSkeleton rows={5} columns={6} />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="No sales orders found"
          description="Create a sales order directly or convert an approved quotation."
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order #</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => (
                <TableRow key={order.id}>
                  <TableCell className="font-mono text-xs font-semibold">
                    <Link to={`/b2b/orders/${order.id}`} className="text-primary hover:underline">
                      {order.order_number}
                    </Link>
                  </TableCell>
                  <TableCell>{order.customer?.name ?? '—'}</TableCell>
                  <TableCell className="text-xs">{formatDate(order.created_at)}</TableCell>
                  <TableCell>
                    <Badge variant={orderStatusVariant(order.status)}>{order.status}</Badge>
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <MoneyDisplay paisa={order.total_paisa} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button asChild variant="outline" size="sm">
                      <Link to={`/b2b/orders/${order.id}`}>
                        <Eye className="h-3.5 w-3.5" />
                        Open
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="p-4">
            <PaginationControls meta={ordersQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>New B2B Sales Order</DialogTitle>
            <DialogDescription>
              Confirms order immediately, applying customer group price tiers and reserving stock.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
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
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
              <Label>Items</Label>
              {items.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 items-end gap-2 rounded-md border p-2.5">
                  <div className="col-span-8 space-y-1">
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
                  <div className="col-span-3 space-y-1">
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
                onClick={() => setItems((prev) => [...prev, { productId: '', quantity: '1' }])}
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
              {createMutation.isPending ? 'Creating...' : 'Confirm & Reserve Stock'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
