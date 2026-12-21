import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, fromPaisa, toPaisa } from '@dokandesk/shared';
import { Plus, Tags, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { b2bApi, catalogApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { PriceList } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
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

interface DraftTierRow {
  productId: string;
  minQty: string;
  unitPriceMajor: string;
}

export function PriceListsPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.PRICELISTS_MANAGE);

  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [groupId, setGroupId] = useState('all');
  const [priority, setPriority] = useState('10');
  const [isActive, setIsActive] = useState(true);

  const [tierDialogOpen, setTierDialogOpen] = useState(false);
  const [tierRows, setTierRows] = useState<DraftTierRow[]>([
    { productId: '', minQty: '1', unitPriceMajor: '' },
  ]);

  const groupsQuery = useQuery({
    queryKey: ['b2b', 'customer-groups'],
    queryFn: () => b2bApi.listCustomerGroups({ limit: 100 }),
  });

  const listsQuery = useQuery({
    queryKey: ['b2b', 'price-lists'],
    queryFn: () => b2bApi.listPriceLists({ limit: 100 }),
  });

  const detailQuery = useQuery({
    queryKey: ['b2b', 'price-lists', 'detail', selectedListId],
    queryFn: () => b2bApi.getPriceList(selectedListId!),
    enabled: Boolean(selectedListId),
  });

  const productsQuery = useQuery({
    queryKey: ['b2b', 'products-picker'],
    queryFn: () => catalogApi.listProducts({ isActive: true, limit: 100 }),
    enabled: tierDialogOpen,
  });

  const createMutation = useMutation({
    mutationFn: () => {
      if (!name.trim()) throw new Error('Price list name is required');
      return b2bApi.createPriceList({
        name: name.trim(),
        customerGroupId: groupId === 'all' ? null : groupId,
        priority: Number(priority) || 0,
        isActive,
        items: [],
      });
    },
    onSuccess: (created: PriceList) => {
      toast.success('Price list created');
      void queryClient.invalidateQueries({ queryKey: ['b2b', 'price-lists'] });
      setCreateOpen(false);
      setName('');
      setSelectedListId(created.id);
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create price list')),
  });

  const saveTiersMutation = useMutation({
    mutationFn: () => {
      if (!selectedListId) throw new Error('Select a price list first');
      const validItems = tierRows
        .filter((r) => r.productId && Number(r.minQty) > 0 && r.unitPriceMajor !== '')
        .map((r) => ({
          productId: r.productId,
          minQty: Number(r.minQty),
          unitPricePaisa: toPaisa(Number(r.unitPriceMajor)),
        }));
      if (validItems.length === 0) {
        throw new Error('Add at least one valid product price tier');
      }
      return b2bApi.upsertPriceListItems(selectedListId, {
        items: validItems,
        replaceAll: true,
      });
    },
    onSuccess: () => {
      toast.success('Price tiers updated');
      void queryClient.invalidateQueries({ queryKey: ['b2b', 'price-lists'] });
      setTierDialogOpen(false);
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to save price tiers')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => b2bApi.deletePriceList(id),
    onSuccess: (_, id) => {
      toast.success('Price list deleted');
      if (selectedListId === id) setSelectedListId(null);
      void queryClient.invalidateQueries({ queryKey: ['b2b', 'price-lists'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to delete price list')),
  });

  const openEditTiers = () => {
    const existing = detailQuery.data?.items ?? [];
    if (existing.length > 0) {
      setTierRows(
        existing.map((i) => ({
          productId: i.product_id,
          minQty: String(i.min_qty),
          unitPriceMajor: String(fromPaisa(i.unit_price_paisa)),
        })),
      );
    } else {
      setTierRows([{ productId: '', minQty: '1', unitPriceMajor: '' }]);
    }
    setTierDialogOpen(true);
  };

  const lists = listsQuery.data?.data ?? [];
  const selectedDetail = detailQuery.data;
  const products = productsQuery.data?.products ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tiered Price Lists"
        description="Define customer-group and quantity-tier pricing automatically used by POS and B2B documents."
        actions={
          canManage ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              New Price List
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">Price Lists</CardTitle>
          </CardHeader>
          <CardContent>
            {listsQuery.isLoading ? (
              <TableSkeleton rows={4} columns={3} />
            ) : lists.length === 0 ? (
              <EmptyState
                icon={Tags}
                title="No price lists"
                description="Create a price list for Wholesale or Dealer groups with quantity breaks."
              />
            ) : (
              <div className="space-y-2">
                {lists.map((list) => {
                  const isSelected = selectedListId === list.id;
                  return (
                    <div
                      key={list.id}
                      className={`flex items-center justify-between rounded-md border p-3 cursor-pointer transition-colors ${
                        isSelected ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
                      }`}
                      onClick={() => setSelectedListId(list.id)}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium text-sm">{list.name}</span>
                          <Badge variant={list.is_active ? 'success' : 'secondary'}>
                            {list.is_active ? 'Active' : 'Inactive'}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Group: {list.customer_group?.name ?? 'All / General'} · Priority{' '}
                          {list.priority} · {list._count?.items ?? 0} tiers
                        </p>
                      </div>
                      {canManage && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteMutation.mutate(list.id);
                          }}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">
              {selectedDetail ? `${selectedDetail.name} — Quantity Tiers` : 'Select a Price List'}
            </CardTitle>
            {selectedDetail && canManage && (
              <Button size="sm" variant="outline" onClick={openEditTiers}>
                <Plus className="h-4 w-4" />
                Manage Tiers
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {!selectedListId ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Click a price list on the left to inspect or configure product quantity tiers.
              </p>
            ) : detailQuery.isLoading ? (
              <TableSkeleton rows={4} columns={4} />
            ) : (selectedDetail?.items ?? []).length === 0 ? (
              <EmptyState
                icon={Tags}
                title="No tier rules configured"
                description="Add product quantity breaks (e.g. Min Qty 10 -> discounted price)."
                action={
                  canManage ? (
                    <Button size="sm" onClick={openEditTiers}>
                      Add Price Tiers
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead className="text-right">Min Qty</TableHead>
                    <TableHead className="text-right">Base Price</TableHead>
                    <TableHead className="text-right">Tier Price</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedDetail?.items?.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <div className="font-medium">{item.product?.name ?? item.product_id}</div>
                        <div className="text-xs text-muted-foreground">{item.product?.sku}</div>
                      </TableCell>
                      <TableCell className="text-right font-mono">{item.min_qty}+</TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        {item.product ? <MoneyDisplay paisa={item.product.selling_price} /> : '—'}
                      </TableCell>
                      <TableCell className="text-right font-semibold text-primary">
                        <MoneyDisplay paisa={item.unit_price_paisa} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Create Price List Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Price List</DialogTitle>
            <DialogDescription>
              Link a price list to a customer group or leave general for quantity-break pricing.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="pl-name">Name *</Label>
              <Input
                id="pl-name"
                placeholder="Wholesale Price List 2026"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="pl-group">Customer Group</Label>
              <Select value={groupId} onValueChange={setGroupId}>
                <SelectTrigger id="pl-group">
                  <SelectValue placeholder="All / General" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All / General</SelectItem>
                  {(groupsQuery.data?.data ?? []).map((grp) => (
                    <SelectItem key={grp.id} value={grp.id}>
                      {grp.name} ({grp.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="pl-priority">Priority (higher wins)</Label>
              <Input
                id="pl-priority"
                type="number"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between">
              <Label htmlFor="pl-active">Active</Label>
              <Switch id="pl-active" checked={isActive} onCheckedChange={setIsActive} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button disabled={createMutation.isPending} onClick={() => createMutation.mutate()}>
              {createMutation.isPending ? 'Creating...' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manage Tier Items Dialog */}
      <Dialog open={tierDialogOpen} onOpenChange={setTierDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Configure Price Tiers</DialogTitle>
            <DialogDescription>
              Set minimum quantity thresholds and unit prices for products in this price list.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
            {tierRows.map((row, idx) => (
              <div key={idx} className="grid grid-cols-12 items-end gap-2 rounded-md border p-2.5">
                <div className="col-span-6 space-y-1">
                  <Label className="text-xs">Product</Label>
                  <Select
                    value={row.productId}
                    onValueChange={(val) =>
                      setTierRows((prev) =>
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
                  <Label className="text-xs">Min Qty</Label>
                  <Input
                    type="number"
                    min="0.001"
                    step="any"
                    value={row.minQty}
                    onChange={(e) =>
                      setTierRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, minQty: e.target.value } : r)),
                      )
                    }
                  />
                </div>

                <div className="col-span-3 space-y-1">
                  <Label className="text-xs">Unit Price</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.unitPriceMajor}
                    onChange={(e) =>
                      setTierRows((prev) =>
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
                    onClick={() => setTierRows((prev) => prev.filter((_, i) => i !== idx))}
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
                setTierRows((prev) => [...prev, { productId: '', minQty: '1', unitPriceMajor: '' }])
              }
            >
              <Plus className="h-4 w-4" />
              Add Tier Row
            </Button>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setTierDialogOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saveTiersMutation.isPending} onClick={() => saveTiersMutation.mutate()}>
              {saveTiersMutation.isPending ? 'Saving...' : 'Save Tiers'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
