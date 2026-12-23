import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, PromotionScope, PromotionType, fromPaisa, toPaisa } from '@dokandesk/shared';
import { Percent, Plus, Sparkles, Trash2, Pencil, Power } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { b2bApi, catalogApi, promotionsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { PromotionRecord } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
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

const WEEKDAYS = [
  { day: 0, label: 'Sun' },
  { day: 1, label: 'Mon' },
  { day: 2, label: 'Tue' },
  { day: 3, label: 'Wed' },
  { day: 4, label: 'Thu' },
  { day: 5, label: 'Fri' },
  { day: 6, label: 'Sat' },
];

interface PromoFormState {
  name: string;
  code: string;
  description: string;
  type: PromotionType;
  scope: PromotionScope;
  discountPercent: string;
  discountAmount: string;
  maxDiscount: string;
  buyQty: string;
  getQty: string;
  getDiscountPercent: string;
  productIds: string[];
  rewardProductIds: string[];
  categoryIds: string[];
  brandIds: string[];
  customerGroupIds: string[];
  minCart: string;
  priority: string;
  stackable: boolean;
  validFrom: string;
  validTo: string;
  happyHourStart: string;
  happyHourEnd: string;
  happyHourDays: number[];
  usageLimit: string;
  perCustomerLimit: string;
  isActive: boolean;
}

const DEFAULT_FORM: PromoFormState = {
  name: '',
  code: '',
  description: '',
  type: PromotionType.PERCENTAGE_OFF,
  scope: PromotionScope.CART,
  discountPercent: '10',
  discountAmount: '',
  maxDiscount: '',
  buyQty: '2',
  getQty: '1',
  getDiscountPercent: '100',
  productIds: [],
  rewardProductIds: [],
  categoryIds: [],
  brandIds: [],
  customerGroupIds: [],
  minCart: '0',
  priority: '10',
  stackable: true,
  validFrom: '',
  validTo: '',
  happyHourStart: '',
  happyHourEnd: '',
  happyHourDays: [],
  usageLimit: '',
  perCustomerLimit: '',
  isActive: true,
};

function toFormState(promo: PromotionRecord): PromoFormState {
  const c = promo.conditions ?? {};
  return {
    name: promo.name,
    code: promo.code ?? '',
    description: promo.description ?? '',
    type: promo.type,
    scope: promo.scope,
    discountPercent: c.discountPercent !== undefined ? String(c.discountPercent) : '',
    discountAmount:
      c.discountAmountPaisa !== undefined ? String(fromPaisa(c.discountAmountPaisa)) : '',
    maxDiscount: c.maxDiscountPaisa ? String(fromPaisa(c.maxDiscountPaisa)) : '',
    buyQty: c.buyQty !== undefined ? String(c.buyQty) : '2',
    getQty: c.getQty !== undefined ? String(c.getQty) : '1',
    getDiscountPercent:
      c.getDiscountPercent !== undefined ? String(c.getDiscountPercent) : '100',
    productIds: c.productIds ?? [],
    rewardProductIds: c.rewardProductIds ?? [],
    categoryIds: c.categoryIds ?? [],
    brandIds: c.brandIds ?? [],
    customerGroupIds: c.customerGroupIds ?? [],
    minCart: String(fromPaisa(promo.minCartPaisa ?? 0)),
    priority: String(promo.priority),
    stackable: promo.stackable,
    validFrom: promo.validFrom ? promo.validFrom.slice(0, 10) : '',
    validTo: promo.validTo ? promo.validTo.slice(0, 10) : '',
    happyHourStart: promo.happyHourStart ?? '',
    happyHourEnd: promo.happyHourEnd ?? '',
    happyHourDays: promo.happyHourDays ?? [],
    usageLimit: promo.usageLimit ? String(promo.usageLimit) : '',
    perCustomerLimit: promo.perCustomerLimit ? String(promo.perCustomerLimit) : '',
    isActive: promo.isActive,
  };
}

function toggleId(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

export function PromotionsPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.PROMOTIONS_MANAGE);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | PromotionType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState<PromotionRecord | null>(null);
  const [form, setForm] = useState<PromoFormState>(DEFAULT_FORM);

  const promotionsQuery = useQuery({
    queryKey: ['promotions', 'list', { search, typeFilter, statusFilter }],
    queryFn: () =>
      promotionsApi.listPromotions({
        search: search.trim() || undefined,
        type: typeFilter === 'ALL' ? undefined : typeFilter,
        isActive: statusFilter === 'ALL' ? undefined : statusFilter === 'ACTIVE',
        limit: 100,
      }),
  });

  const productsQuery = useQuery({
    queryKey: ['promotions', 'products-lookup'],
    queryFn: () => catalogApi.listProducts({ isActive: true, limit: 100 }),
    enabled: dialogOpen,
  });

  const categoriesQuery = useQuery({
    queryKey: ['promotions', 'categories-lookup'],
    queryFn: () => catalogApi.listCategories(),
    enabled: dialogOpen,
  });

  const brandsQuery = useQuery({
    queryKey: ['promotions', 'brands-lookup'],
    queryFn: () => catalogApi.listBrands(),
    enabled: dialogOpen,
  });

  const groupsQuery = useQuery({
    queryKey: ['promotions', 'groups-lookup'],
    queryFn: () => b2bApi.listCustomerGroups({ isActive: true, limit: 100 }),
    enabled: dialogOpen,
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const conditions: Record<string, unknown> = {};
      if (form.type === PromotionType.PERCENTAGE_OFF) {
        conditions.discountPercent = Number(form.discountPercent || 0);
      } else if (form.type === PromotionType.AMOUNT_OFF) {
        conditions.discountAmountPaisa = toPaisa(Number(form.discountAmount || 0));
      } else if (form.type === PromotionType.BUY_X_GET_Y) {
        conditions.buyQty = Number(form.buyQty || 1);
        conditions.getQty = Number(form.getQty || 1);
        conditions.getDiscountPercent = Number(form.getDiscountPercent || 100);
        if (form.rewardProductIds.length > 0) {
          conditions.rewardProductIds = form.rewardProductIds;
        }
      }

      if (form.maxDiscount.trim() && Number(form.maxDiscount) > 0) {
        conditions.maxDiscountPaisa = toPaisa(Number(form.maxDiscount));
      }
      if (form.scope === PromotionScope.PRODUCT) {
        conditions.productIds = form.productIds;
      } else if (form.scope === PromotionScope.CATEGORY) {
        conditions.categoryIds = form.categoryIds;
      } else if (form.scope === PromotionScope.BRAND) {
        conditions.brandIds = form.brandIds;
      }
      if (form.customerGroupIds.length > 0) {
        conditions.customerGroupIds = form.customerGroupIds;
      }

      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        code: form.code.trim() ? form.code.trim().toUpperCase() : null,
        description: form.description.trim() || null,
        type: form.type,
        scope: form.scope,
        conditions,
        priority: Number(form.priority || 10),
        stackable: form.stackable,
        validFrom: form.validFrom ? new Date(`${form.validFrom}T00:00:00.000Z`).toISOString() : null,
        validTo: form.validTo ? new Date(`${form.validTo}T23:59:59.999Z`).toISOString() : null,
        happyHourStart: form.happyHourStart.trim() || null,
        happyHourEnd: form.happyHourEnd.trim() || null,
        happyHourDays: form.happyHourDays.length > 0 ? form.happyHourDays : null,
        minCartPaisa: toPaisa(Number(form.minCart || 0)),
        usageLimit: form.usageLimit.trim() ? Number(form.usageLimit) : null,
        perCustomerLimit: form.perCustomerLimit.trim() ? Number(form.perCustomerLimit) : null,
        isActive: form.isActive,
      };

      return editingPromo
        ? promotionsApi.updatePromotion(editingPromo.id, payload)
        : promotionsApi.createPromotion(payload);
    },
    onSuccess: () => {
      toast.success(editingPromo ? 'Promotion updated' : 'Promotion created');
      setDialogOpen(false);
      setEditingPromo(null);
      setForm(DEFAULT_FORM);
      void queryClient.invalidateQueries({ queryKey: ['promotions'] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to save promotion'));
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      promotionsApi.updatePromotion(id, { isActive }),
    onSuccess: () => {
      toast.success('Promotion status updated');
      void queryClient.invalidateQueries({ queryKey: ['promotions'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update status')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => promotionsApi.deletePromotion(id),
    onSuccess: () => {
      toast.success('Promotion deleted');
      void queryClient.invalidateQueries({ queryKey: ['promotions'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to delete promotion')),
  });

  const promotions = promotionsQuery.data?.data ?? [];

  const describeOffer = useMemo(() => {
    return (p: PromotionRecord) => {
      const c = p.conditions ?? {};
      if (p.type === 'PERCENTAGE_OFF') {
        return `${c.discountPercent ?? 0}% off (${p.scope})`;
      }
      if (p.type === 'AMOUNT_OFF') {
        return `Fixed ${fromPaisa(c.discountAmountPaisa ?? 0).toFixed(2)} off (${p.scope})`;
      }
      return `Buy ${c.buyQty ?? 0} Get ${c.getQty ?? 0} (${c.getDiscountPercent ?? 100}% off)`;
    };
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Promotions & Offers"
        description="Configure automatic percentage/amount discounts, Buy X Get Y offers, happy hours, and redemption limits."
        actions={
          canManage ? (
            <Button
              onClick={() => {
                setEditingPromo(null);
                setForm(DEFAULT_FORM);
                setDialogOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              New Promotion
            </Button>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Input
          placeholder="Search promotions by name or code..."
          className="w-64"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          value={typeFilter}
          onValueChange={(v) => setTypeFilter(v as 'ALL' | PromotionType)}
        >
          <SelectTrigger className="w-44">
            <SelectValue placeholder="All Types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Types</SelectItem>
            <SelectItem value={PromotionType.PERCENTAGE_OFF}>Percentage Off</SelectItem>
            <SelectItem value={PromotionType.AMOUNT_OFF}>Amount Off</SelectItem>
            <SelectItem value={PromotionType.BUY_X_GET_Y}>Buy X Get Y</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as 'ALL' | 'ACTIVE' | 'INACTIVE')}
        >
          <SelectTrigger className="w-36">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Status</SelectItem>
            <SelectItem value="ACTIVE">Active</SelectItem>
            <SelectItem value="INACTIVE">Inactive</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {promotionsQuery.isLoading ? (
        <TableSkeleton rows={5} />
      ) : promotions.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No promotions configured"
          description="Create automatic discounts, happy-hour deals, or Buy X Get Y offers for your POS."
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Promotion</TableHead>
                <TableHead>Offer Rule</TableHead>
                <TableHead>Stacking &amp; Priority</TableHead>
                <TableHead>Schedule / Min Cart</TableHead>
                <TableHead className="text-right">Redemptions</TableHead>
                <TableHead>Status</TableHead>
                {canManage ? <TableHead className="text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {promotions.map((promo) => (
                <TableRow key={promo.id}>
                  <TableCell>
                    <div className="font-medium">{promo.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {promo.code ? <span className="font-mono">{promo.code} · </span> : null}
                      {promo.description || '—'}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5 text-sm">
                      <Percent className="h-3.5 w-3.5 text-primary" />
                      <span>{describeOffer(promo)}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">
                    <div>Priority: {promo.priority}</div>
                    <Badge variant={promo.stackable ? 'secondary' : 'outline'} className="mt-1">
                      {promo.stackable ? 'Stackable' : 'Exclusive'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {promo.minCartPaisa > 0 ? (
                      <div>
                        Min Cart: <MoneyDisplay paisa={promo.minCartPaisa} />
                      </div>
                    ) : null}
                    {promo.happyHourStart && promo.happyHourEnd ? (
                      <div>
                        Happy Hour: {promo.happyHourStart}–{promo.happyHourEnd}
                      </div>
                    ) : null}
                    {promo.validFrom || promo.validTo ? (
                      <div>
                        {promo.validFrom ? promo.validFrom.slice(0, 10) : 'Any'} →{' '}
                        {promo.validTo ? promo.validTo.slice(0, 10) : 'Any'}
                      </div>
                    ) : (
                      <span>Always valid</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-sm">
                    {promo.redemptionCount}
                    {promo.usageLimit ? ` / ${promo.usageLimit}` : ''}
                    {promo.perCustomerLimit ? (
                      <div className="text-[11px] text-muted-foreground">
                        Max {promo.perCustomerLimit}/cust
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <Badge variant={promo.isActive ? 'success' : 'secondary'}>
                      {promo.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </TableCell>
                  {canManage ? (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${promo.name}`}
                          onClick={() => {
                            setEditingPromo(promo);
                            setForm(toFormState(promo));
                            setDialogOpen(true);
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Toggle ${promo.name}`}
                          onClick={() =>
                            toggleActiveMutation.mutate({
                              id: promo.id,
                              isActive: !promo.isActive,
                            })
                          }
                        >
                          <Power className="h-4 w-4" />
                        </Button>
                        {promo.redemptionCount === 0 ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${promo.name}`}
                            onClick={() => deleteMutation.mutate(promo.id)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Create / Edit Promotion Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingPromo ? 'Edit Promotion' : 'New Promotion'}</DialogTitle>
            <DialogDescription>
              Promotions evaluate deterministically by priority and never produce negative prices.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Promotion Name *</Label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Weekend Drinks 10% Off"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Code (Optional)</Label>
                <Input
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  placeholder="WEEKEND10"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Notes shown to staff..."
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Promotion Type</Label>
                <Select
                  value={form.type}
                  onValueChange={(v) => setForm({ ...form, type: v as PromotionType })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={PromotionType.PERCENTAGE_OFF}>Percentage Off</SelectItem>
                    <SelectItem value={PromotionType.AMOUNT_OFF}>Fixed Amount Off</SelectItem>
                    <SelectItem value={PromotionType.BUY_X_GET_Y}>Buy X Get Y</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Target Scope</Label>
                <Select
                  value={form.scope}
                  onValueChange={(v) => setForm({ ...form, scope: v as PromotionScope })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={PromotionScope.CART}>Entire Cart</SelectItem>
                    <SelectItem value={PromotionScope.PRODUCT}>Specific Products</SelectItem>
                    <SelectItem value={PromotionScope.CATEGORY}>Categories</SelectItem>
                    <SelectItem value={PromotionScope.BRAND}>Brands</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Type-specific fields */}
            {form.type === PromotionType.PERCENTAGE_OFF ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Discount Percent (%)</Label>
                  <Input
                    type="number"
                    min="0.01"
                    max="100"
                    step="0.01"
                    value={form.discountPercent}
                    onChange={(e) => setForm({ ...form, discountPercent: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Max Discount Cap (Optional)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.maxDiscount}
                    onChange={(e) => setForm({ ...form, maxDiscount: e.target.value })}
                    placeholder="No cap"
                  />
                </div>
              </div>
            ) : form.type === PromotionType.AMOUNT_OFF ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Discount Amount (Major currency)</Label>
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={form.discountAmount}
                    onChange={(e) => setForm({ ...form, discountAmount: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Max Discount Cap (Optional)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.maxDiscount}
                    onChange={(e) => setForm({ ...form, maxDiscount: e.target.value })}
                  />
                </div>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Buy Qty (X)</Label>
                  <Input
                    type="number"
                    min="1"
                    value={form.buyQty}
                    onChange={(e) => setForm({ ...form, buyQty: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Get Qty (Y)</Label>
                  <Input
                    type="number"
                    min="1"
                    value={form.getQty}
                    onChange={(e) => setForm({ ...form, getQty: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Get Discount (%)</Label>
                  <Input
                    type="number"
                    min="1"
                    max="100"
                    value={form.getDiscountPercent}
                    onChange={(e) => setForm({ ...form, getDiscountPercent: e.target.value })}
                  />
                </div>
              </div>
            )}

            {/* Scope Target Pickers */}
            {form.scope === PromotionScope.PRODUCT ? (
              <div className="space-y-1.5">
                <Label>Target Products ({form.productIds.length} selected)</Label>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border p-2">
                  {(productsQuery.data?.products ?? []).map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={form.productIds.includes(p.id)}
                        onChange={() =>
                          setForm({ ...form, productIds: toggleId(form.productIds, p.id) })
                        }
                      />
                      <span>
                        {p.name} ({p.sku})
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            {form.scope === PromotionScope.CATEGORY ? (
              <div className="space-y-1.5">
                <Label>Target Categories ({form.categoryIds.length} selected)</Label>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border p-2">
                  {(categoriesQuery.data ?? []).map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={form.categoryIds.includes(c.id)}
                        onChange={() =>
                          setForm({ ...form, categoryIds: toggleId(form.categoryIds, c.id) })
                        }
                      />
                      <span>{c.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            {form.scope === PromotionScope.BRAND ? (
              <div className="space-y-1.5">
                <Label>Target Brands ({form.brandIds.length} selected)</Label>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border p-2">
                  {(brandsQuery.data ?? []).map((b) => (
                    <label key={b.id} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={form.brandIds.includes(b.id)}
                        onChange={() =>
                          setForm({ ...form, brandIds: toggleId(form.brandIds, b.id) })
                        }
                      />
                      <span>{b.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            {form.type === PromotionType.BUY_X_GET_Y ? (
              <div className="space-y-1.5">
                <Label>
                  Optional Reward Products ({form.rewardProductIds.length} selected; leave empty for
                  same-pool BOGO)
                </Label>
                <div className="max-h-28 space-y-1 overflow-y-auto rounded-md border p-2">
                  {(productsQuery.data?.products ?? []).map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={form.rewardProductIds.includes(p.id)}
                        onChange={() =>
                          setForm({
                            ...form,
                            rewardProductIds: toggleId(form.rewardProductIds, p.id),
                          })
                        }
                      />
                      <span>
                        {p.name} ({p.sku})
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Conditions: Min Cart, Priority, Stackable */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Min Cart Value</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.minCart}
                  onChange={(e) => setForm({ ...form, minCart: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Priority (lower = first)</Label>
                <Input
                  type="number"
                  min="0"
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: e.target.value })}
                />
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 pt-2">
                <Label>Stackable</Label>
                <Switch
                  checked={form.stackable}
                  onCheckedChange={(checked) => setForm({ ...form, stackable: checked })}
                />
              </div>
            </div>

            {/* Validity & Happy Hour */}
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label>Valid From</Label>
                <Input
                  type="date"
                  value={form.validFrom}
                  onChange={(e) => setForm({ ...form, validFrom: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Valid To</Label>
                <Input
                  type="date"
                  value={form.validTo}
                  onChange={(e) => setForm({ ...form, validTo: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Happy Hour Start</Label>
                <Input
                  type="time"
                  value={form.happyHourStart}
                  onChange={(e) => setForm({ ...form, happyHourStart: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Happy Hour End</Label>
                <Input
                  type="time"
                  value={form.happyHourEnd}
                  onChange={(e) => setForm({ ...form, happyHourEnd: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Happy Hour Days (optional)</Label>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((w) => {
                  const active = form.happyHourDays.includes(w.day);
                  return (
                    <Button
                      key={w.day}
                      type="button"
                      size="sm"
                      variant={active ? 'default' : 'outline'}
                      className="h-7 px-2.5 text-xs"
                      onClick={() =>
                        setForm({
                          ...form,
                          happyHourDays: active
                            ? form.happyHourDays.filter((d) => d !== w.day)
                            : [...form.happyHourDays, w.day],
                        })
                      }
                    >
                      {w.label}
                    </Button>
                  );
                })}
              </div>
            </div>

            {/* Limits & Customer Groups */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Overall Usage Limit</Label>
                <Input
                  type="number"
                  min="1"
                  value={form.usageLimit}
                  onChange={(e) => setForm({ ...form, usageLimit: e.target.value })}
                  placeholder="Unlimited"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Per-Customer Limit</Label>
                <Input
                  type="number"
                  min="1"
                  value={form.perCustomerLimit}
                  onChange={(e) => setForm({ ...form, perCustomerLimit: e.target.value })}
                  placeholder="Unlimited"
                />
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 pt-2">
                <Label>Active</Label>
                <Switch
                  checked={form.isActive}
                  onCheckedChange={(checked) => setForm({ ...form, isActive: checked })}
                />
              </div>
            </div>

            {(groupsQuery.data?.data ?? []).length > 0 ? (
              <div className="space-y-1.5">
                <Label>Restrict to Customer Groups (optional)</Label>
                <div className="flex flex-wrap gap-2">
                  {(groupsQuery.data?.data ?? []).map((g) => (
                    <label key={g.id} className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={form.customerGroupIds.includes(g.id)}
                        onChange={() =>
                          setForm({
                            ...form,
                            customerGroupIds: toggleId(form.customerGroupIds, g.id),
                          })
                        }
                      />
                      <span>{g.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={saveMutation.isPending || !form.name.trim()}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? 'Saving...' : 'Save Promotion'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
