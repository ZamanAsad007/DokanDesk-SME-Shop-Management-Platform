import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, fromPaisa, toPaisa } from '@dokandesk/shared';
import { Boxes, PackagePlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { catalogApi, promotionsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { ProductBundleRecord } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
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

interface BundleComponentDraft {
  componentProductId: string;
  quantity: string;
}

export function BundlesPage() {
  const { hasAnyPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasAnyPermission([Permission.PROMOTIONS_MANAGE, Permission.CATALOG_MANAGE]);

  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingBundle, setEditingBundle] = useState<ProductBundleRecord | null>(null);

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [unitId, setUnitId] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [vatRatePercent, setVatRatePercent] = useState('0');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<BundleComponentDraft[]>([
    { componentProductId: '', quantity: '1' },
  ]);

  const bundlesQuery = useQuery({
    queryKey: ['bundles', 'list', search],
    queryFn: () =>
      promotionsApi.listBundles({
        search: search.trim() || undefined,
        limit: 100,
      }),
  });

  const productsQuery = useQuery({
    queryKey: ['bundles', 'component-products'],
    queryFn: () => catalogApi.listProducts({ isActive: true, limit: 100 }),
    enabled: dialogOpen,
  });

  const unitsQuery = useQuery({
    queryKey: ['bundles', 'units'],
    queryFn: () => catalogApi.listUnits(),
    enabled: dialogOpen,
  });

  const componentProducts = useMemo(
    () => (productsQuery.data?.products ?? []).filter((p) => !p.isBundle),
    [productsQuery.data?.products],
  );

  const productMap = useMemo(
    () => new Map(componentProducts.map((p) => [p.id, p])),
    [componentProducts],
  );

  const estimatedComponentTotals = useMemo(() => {
    let costPaisa = 0;
    let retailPaisa = 0;
    for (const item of items) {
      const p = productMap.get(item.componentProductId);
      const qty = Number(item.quantity || 0);
      if (p && qty > 0) {
        costPaisa += Math.round(p.costPricePaisa * qty);
        retailPaisa += Math.round(p.sellingPricePaisa * qty);
      }
    }
    return { costPaisa, retailPaisa };
  }, [items, productMap]);

  const openCreateDialog = () => {
    setEditingBundle(null);
    setName('');
    setSku('');
    setBarcode('');
    setUnitId('');
    setSellingPrice('');
    setVatRatePercent('0');
    setNotes('');
    setItems([{ componentProductId: '', quantity: '1' }]);
    setDialogOpen(true);
  };

  const openEditDialog = (bundle: ProductBundleRecord) => {
    setEditingBundle(bundle);
    setName(bundle.product.name);
    setSku(bundle.product.sku);
    setBarcode(bundle.product.barcode ?? '');
    setUnitId(bundle.product.unit.id);
    setSellingPrice(String(fromPaisa(bundle.product.sellingPricePaisa)));
    setVatRatePercent(String(bundle.product.vatRatePercent));
    setNotes(bundle.notes ?? '');
    setItems(
      bundle.items.map((i) => ({
        componentProductId: i.componentProductId,
        quantity: String(i.quantity),
      })),
    );
    setDialogOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const cleanItems = items
        .filter((i) => i.componentProductId && Number(i.quantity) > 0)
        .map((i) => ({
          componentProductId: i.componentProductId,
          quantity: Number(i.quantity),
        }));

      if (editingBundle) {
        return promotionsApi.updateBundle(editingBundle.id, {
          notes: notes.trim() || null,
          sellingPricePaisa: toPaisa(Number(sellingPrice || 0)),
          items: cleanItems,
        });
      }

      return promotionsApi.createBundle({
        name: name.trim(),
        sku: sku.trim().toUpperCase(),
        barcode: barcode.trim() || null,
        unitId,
        sellingPricePaisa: toPaisa(Number(sellingPrice || 0)),
        vatRatePercent: Number(vatRatePercent || 0),
        notes: notes.trim() || null,
        items: cleanItems,
      });
    },
    onSuccess: () => {
      toast.success(editingBundle ? 'Bundle updated' : 'Bundle created');
      setDialogOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['bundles'] });
      void queryClient.invalidateQueries({ queryKey: ['pos'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to save bundle')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => promotionsApi.deleteBundle(id),
    onSuccess: () => {
      toast.success('Bundle removed');
      void queryClient.invalidateQueries({ queryKey: ['bundles'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to delete bundle')),
  });

  const bundles = bundlesQuery.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bundles & Kits"
        description="Sell pre-packaged combos whose component stock deducts automatically on POS checkout and restores on return/void."
        actions={
          canManage ? (
            <Button onClick={openCreateDialog}>
              <PackagePlus className="h-4 w-4" />
              New Bundle
            </Button>
          ) : null
        }
      />

      <div className="flex items-center gap-3">
        <Input
          placeholder="Search bundles by name, SKU, barcode..."
          className="w-72"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {bundlesQuery.isLoading ? (
        <TableSkeleton rows={5} />
      ) : bundles.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title="No bundles configured"
          description="Create combo kits that expand into component stock movements at checkout."
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Bundle Product</TableHead>
                <TableHead>Components</TableHead>
                <TableHead className="text-right">Component Cost</TableHead>
                <TableHead className="text-right">Bundle Price</TableHead>
                <TableHead className="text-right">Savings</TableHead>
                <TableHead>Status</TableHead>
                {canManage ? <TableHead className="text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {bundles.map((bundle) => (
                <TableRow key={bundle.id}>
                  <TableCell>
                    <div className="font-medium">{bundle.product.name}</div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {bundle.product.sku}
                      {bundle.product.barcode ? ` · ${bundle.product.barcode}` : ''}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">
                    <ul className="space-y-0.5">
                      {bundle.items.map((item) => (
                        <li key={item.id}>
                          {item.quantity} × {item.componentProduct.name} ({item.componentProduct.sku})
                        </li>
                      ))}
                    </ul>
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyDisplay paisa={bundle.componentTotalCostPaisa} />
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <MoneyDisplay paisa={bundle.product.sellingPricePaisa} />
                  </TableCell>
                  <TableCell className="text-right text-emerald-700">
                    <MoneyDisplay paisa={bundle.savingsPaisa} />
                  </TableCell>
                  <TableCell>
                    <Badge variant={bundle.product.isActive ? 'success' : 'secondary'}>
                      {bundle.product.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </TableCell>
                  {canManage ? (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${bundle.product.name}`}
                          onClick={() => openEditDialog(bundle)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${bundle.product.name}`}
                          onClick={() => deleteMutation.mutate(bundle.id)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingBundle ? 'Edit Bundle' : 'New Product Bundle'}</DialogTitle>
            <DialogDescription>
              Component stock is validated and deducted automatically whenever this bundle is sold.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Bundle Name *</Label>
                <Input
                  disabled={Boolean(editingBundle)}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Breakfast Combo Pack"
                />
              </div>
              <div className="space-y-1.5">
                <Label>SKU *</Label>
                <Input
                  disabled={Boolean(editingBundle)}
                  value={sku}
                  onChange={(e) => setSku(e.target.value.toUpperCase())}
                  placeholder="COMBO-001"
                />
              </div>
            </div>

            {!editingBundle ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Barcode</Label>
                  <Input
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="Optional"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Unit *</Label>
                  <Select value={unitId} onValueChange={setUnitId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select unit" />
                    </SelectTrigger>
                    <SelectContent>
                      {(unitsQuery.data ?? []).map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.name} ({u.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>VAT (%)</Label>
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={vatRatePercent}
                    onChange={(e) => setVatRatePercent(e.target.value)}
                  />
                </div>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Bundle Selling Price *</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                />
              </div>
              <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs">
                <div>
                  Components Cost: <MoneyDisplay paisa={estimatedComponentTotals.costPaisa} />
                </div>
                <div>
                  Components Retail Sum:{' '}
                  <MoneyDisplay paisa={estimatedComponentTotals.retailPaisa} />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Bundle Components *</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setItems([...items, { componentProductId: '', quantity: '1' }])}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Component
                </Button>
              </div>
              <div className="space-y-2">
                {items.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Select
                      value={row.componentProductId}
                      onValueChange={(val) =>
                        setItems(
                          items.map((it, i) =>
                            i === idx ? { ...it, componentProductId: val } : it,
                          ),
                        )
                      }
                    >
                      <SelectTrigger className="flex-1">
                        <SelectValue placeholder="Select component product" />
                      </SelectTrigger>
                      <SelectContent>
                        {componentProducts.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name} ({p.sku})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      type="number"
                      min="0.001"
                      step="any"
                      className="w-24"
                      value={row.quantity}
                      onChange={(e) =>
                        setItems(
                          items.map((it, i) => (i === idx ? { ...it, quantity: e.target.value } : it)),
                        )
                      }
                    />
                    {items.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setItems(items.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Notes</Label>
              <Textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional kit description..."
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                saveMutation.isPending ||
                (!editingBundle && (!name.trim() || !sku.trim() || !unitId)) ||
                !sellingPrice ||
                items.every((i) => !i.componentProductId)
              }
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? 'Saving...' : 'Save Bundle'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
