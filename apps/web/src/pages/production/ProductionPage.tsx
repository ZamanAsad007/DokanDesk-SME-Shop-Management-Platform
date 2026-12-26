import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Permission,
  computeProductionCostRollup,
  fromPaisa,
  toPaisa,
} from '@dokandesk/shared';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Factory,
  FlaskConical,
  Pencil,
  Play,
  Plus,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, catalogApi, productionApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';
import type {
  ProductionOrderRecord,
  ProductionOrderStatus,
  RecipeRecord,
  WastageReason,
  WastageType,
} from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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

interface RecipeItemDraft {
  rawProductId: string;
  quantity: string;
  wastagePercent: string;
}

interface ConsumptionDraft {
  rawProductId: string;
  name: string;
  unitCode: string;
  plannedQty: number;
  unitCostPaisa: number;
  consumedQty: string;
  wastageQty: string;
}

const ORDER_STATUS_BADGE: Record<
  ProductionOrderStatus,
  { label: string; variant: 'secondary' | 'default' | 'outline' | 'destructive' }
> = {
  DRAFT: { label: 'Draft', variant: 'secondary' },
  IN_PROGRESS: { label: 'In Progress', variant: 'outline' },
  COMPLETED: { label: 'Completed', variant: 'default' },
  CANCELLED: { label: 'Cancelled', variant: 'destructive' },
};

const WASTAGE_REASONS: WastageReason[] = [
  'SPOILAGE',
  'TRIMMING',
  'DEFECT',
  'SPILLAGE',
  'OVERCOOKED',
  'OTHER',
];

export function ProductionPage() {
  const { activeBranchId, tenant, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = tenant?.currency ?? 'BDT';
  const canManage = hasPermission(Permission.PRODUCTION_MANAGE);

  const [tab, setTab] = useState<'recipes' | 'orders' | 'wastage' | 'yield'>('orders');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>(activeBranchId || 'ALL');

  // Recipe dialog state
  const [recipeDialogOpen, setRecipeDialogOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<RecipeRecord | null>(null);
  const [recipeFinishedProductId, setRecipeFinishedProductId] = useState('');
  const [recipeCode, setRecipeCode] = useState('');
  const [recipeName, setRecipeName] = useState('');
  const [recipeExpectedYield, setRecipeExpectedYield] = useState('10');
  const [recipeAdditionalCost, setRecipeAdditionalCost] = useState('0');
  const [recipeDescription, setRecipeDescription] = useState('');
  const [recipeItems, setRecipeItems] = useState<RecipeItemDraft[]>([
    { rawProductId: '', quantity: '1', wastagePercent: '0' },
  ]);

  // Order creation dialog state
  const [orderDialogOpen, setOrderDialogOpen] = useState(false);
  const [orderBranchId, setOrderBranchId] = useState(activeBranchId || '');
  const [orderRecipeId, setOrderRecipeId] = useState('');
  const [orderPlannedQty, setOrderPlannedQty] = useState('');
  const [orderAdditionalCost, setOrderAdditionalCost] = useState('');
  const [orderNotes, setOrderNotes] = useState('');

  // Complete order dialog state
  const [completingOrder, setCompletingOrder] = useState<ProductionOrderRecord | null>(null);
  const [actualOutputQty, setActualOutputQty] = useState('');
  const [wastageOutputQty, setWastageOutputQty] = useState('0');
  const [completeAdditionalCost, setCompleteAdditionalCost] = useState('0');
  const [completeNotes, setCompleteNotes] = useState('');
  const [consumptions, setConsumptions] = useState<ConsumptionDraft[]>([]);

  // Detail modal
  const [viewingOrder, setViewingOrder] = useState<ProductionOrderRecord | null>(null);

  // Wastage log dialog
  const [wastageDialogOpen, setWastageDialogOpen] = useState(false);
  const [wastageBranchId, setWastageBranchId] = useState(activeBranchId || '');
  const [wastageType, setWastageType] = useState<WastageType>('RAW_MATERIAL');
  const [wastageProductId, setWastageProductId] = useState('');
  const [wastageQty, setWastageQty] = useState('1');
  const [wastageReason, setWastageReason] = useState<WastageReason>('SPOILAGE');
  const [wastageNotes, setWastageNotes] = useState('');
  const [wastageDeductStock, setWastageDeductStock] = useState(true);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: hasPermission(Permission.BRANCHES_VIEW),
  });

  const productsQuery = useQuery({
    queryKey: ['production', 'products'],
    queryFn: () => catalogApi.listProducts({ isActive: true, limit: 100 }),
    enabled: recipeDialogOpen || wastageDialogOpen || orderDialogOpen,
  });

  const eligibleProducts = useMemo(
    () =>
      (productsQuery.data?.products ?? []).filter((p) => !p.isBundle && !p.isSerialTracked),
    [productsQuery.data?.products],
  );

  const recipesQuery = useQuery({
    queryKey: ['production', 'recipes', search],
    queryFn: () =>
      productionApi.listRecipes({
        search: search.trim() || undefined,
        limit: 100,
      }),
  });

  const activeBranchParam = branchFilter === 'ALL' ? undefined : branchFilter;

  const ordersQuery = useQuery({
    queryKey: ['production', 'orders', { branchFilter, statusFilter, search }],
    queryFn: () =>
      productionApi.listOrders({
        branchId: activeBranchParam,
        status: statusFilter === 'ALL' ? undefined : (statusFilter as ProductionOrderStatus),
        search: search.trim() || undefined,
        limit: 100,
      }),
  });

  const wastageQuery = useQuery({
    queryKey: ['production', 'wastage', { branchFilter }],
    queryFn: () =>
      productionApi.listWastage({
        branchId: activeBranchParam,
        limit: 100,
      }),
    enabled: tab === 'wastage',
  });

  const yieldQuery = useQuery({
    queryKey: ['production', 'yield-variance', { branchFilter }],
    queryFn: () =>
      productionApi.getYieldVariance({
        branchId: activeBranchParam,
      }),
    enabled: tab === 'yield',
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['production'] });
    queryClient.invalidateQueries({ queryKey: ['inventory'] });
    queryClient.invalidateQueries({ queryKey: ['catalog'] });
    queryClient.invalidateQueries({ queryKey: ['reports'] });
  };

  // Mutations
  const saveRecipeMutation = useMutation({
    mutationFn: async () => {
      const validItems = recipeItems
        .filter((i) => i.rawProductId && Number(i.quantity) > 0)
        .map((i) => ({
          rawProductId: i.rawProductId,
          quantity: Number(i.quantity),
          wastagePercent: Number(i.wastagePercent || 0),
        }));
      if (validItems.length === 0) {
        throw new Error('Add at least one raw material with a positive quantity.');
      }

      if (editingRecipe) {
        return productionApi.updateRecipe(editingRecipe.id, {
          code: recipeCode.trim() || undefined,
          name: recipeName.trim(),
          description: recipeDescription.trim() || null,
          expectedYieldQty: Number(recipeExpectedYield),
          defaultAdditionalCostPaisa: toPaisa(Number(recipeAdditionalCost || 0)),
          items: validItems,
        });
      }
      return productionApi.createRecipe({
        finishedProductId: recipeFinishedProductId,
        code: recipeCode.trim() || undefined,
        name: recipeName.trim(),
        description: recipeDescription.trim() || undefined,
        expectedYieldQty: Number(recipeExpectedYield),
        defaultAdditionalCostPaisa: toPaisa(Number(recipeAdditionalCost || 0)),
        items: validItems,
      });
    },
    onSuccess: () => {
      toast.success(editingRecipe ? 'Recipe updated' : 'Recipe created');
      setRecipeDialogOpen(false);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to save recipe')),
  });

  const deleteRecipeMutation = useMutation({
    mutationFn: (id: string) => productionApi.deleteRecipe(id),
    onSuccess: (res) => {
      toast.success(res.deleted ? 'Recipe deleted' : 'Recipe deactivated (has existing orders)');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to remove recipe')),
  });

  const createOrderMutation = useMutation({
    mutationFn: () =>
      productionApi.createOrder({
        branchId: orderBranchId || activeBranchId || branchesQuery.data?.[0]?.id || '',
        recipeId: orderRecipeId,
        plannedOutputQty: orderPlannedQty ? Number(orderPlannedQty) : undefined,
        additionalCostPaisa: orderAdditionalCost
          ? toPaisa(Number(orderAdditionalCost))
          : undefined,
        notes: orderNotes.trim() || undefined,
      }),
    onSuccess: (order) => {
      toast.success(`Created production order ${order.order_number}`);
      setOrderDialogOpen(false);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create production order')),
  });

  const startOrderMutation = useMutation({
    mutationFn: (id: string) => productionApi.startOrder(id),
    onSuccess: (order) => {
      toast.success(`Started ${order.order_number} and consumed raw materials`);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to start production order')),
  });

  const completeOrderMutation = useMutation({
    mutationFn: () => {
      if (!completingOrder) throw new Error('No order selected');
      return productionApi.completeOrder(completingOrder.id, {
        actualOutputQty: Number(actualOutputQty),
        wastageOutputQty: Number(wastageOutputQty || 0),
        additionalCostPaisa: toPaisa(Number(completeAdditionalCost || 0)),
        materialConsumptions: consumptions.map((c) => ({
          rawProductId: c.rawProductId,
          consumedQty: Number(c.consumedQty || 0),
          wastageQty: Number(c.wastageQty || 0),
        })),
        notes: completeNotes.trim() || undefined,
      });
    },
    onSuccess: (order) => {
      toast.success(
        `Completed ${order.order_number} — unit cost rolled up to ${fromPaisa(order.unit_cost_paisa).toFixed(2)}`,
      );
      setCompletingOrder(null);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to complete production order')),
  });

  const cancelOrderMutation = useMutation({
    mutationFn: (id: string) =>
      productionApi.cancelOrder(id, { reason: 'Cancelled from Production Desk' }),
    onSuccess: (order) => {
      toast.success(`Cancelled ${order.order_number}`);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to cancel production order')),
  });

  const recordWastageMutation = useMutation({
    mutationFn: () =>
      productionApi.recordWastage({
        branchId: wastageBranchId || activeBranchId || branchesQuery.data?.[0]?.id || '',
        wastageType,
        productId: wastageProductId,
        quantity: Number(wastageQty),
        reason: wastageReason,
        notes: wastageNotes.trim() || undefined,
        deductStock: wastageDeductStock,
      }),
    onSuccess: () => {
      toast.success('Wastage log recorded');
      setWastageDialogOpen(false);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to record wastage')),
  });

  const openNewRecipeDialog = () => {
    setEditingRecipe(null);
    setRecipeFinishedProductId('');
    setRecipeCode('');
    setRecipeName('');
    setRecipeExpectedYield('10');
    setRecipeAdditionalCost('0');
    setRecipeDescription('');
    setRecipeItems([{ rawProductId: '', quantity: '1', wastagePercent: '0' }]);
    setRecipeDialogOpen(true);
  };

  const openEditRecipeDialog = (recipe: RecipeRecord) => {
    setEditingRecipe(recipe);
    setRecipeFinishedProductId(recipe.finished_product_id);
    setRecipeCode(recipe.code);
    setRecipeName(recipe.name);
    setRecipeExpectedYield(String(recipe.expected_yield_qty));
    setRecipeAdditionalCost(String(fromPaisa(recipe.default_additional_cost_paisa)));
    setRecipeDescription(recipe.description ?? '');
    setRecipeItems(
      recipe.items.map((item) => ({
        rawProductId: item.raw_product_id,
        quantity: String(item.quantity),
        wastagePercent: String(item.wastage_percent),
      })),
    );
    setRecipeDialogOpen(true);
  };

  const openNewOrderDialog = (presetRecipe?: RecipeRecord) => {
    const defaultBranch = activeBranchId || branchesQuery.data?.[0]?.id || '';
    const recipe = presetRecipe ?? recipesQuery.data?.items.find((r) => r.is_active);
    setOrderBranchId(defaultBranch);
    setOrderRecipeId(recipe?.id ?? '');
    setOrderPlannedQty(recipe ? String(recipe.expected_yield_qty) : '');
    setOrderAdditionalCost(
      recipe ? String(fromPaisa(recipe.default_additional_cost_paisa)) : '0',
    );
    setOrderNotes('');
    setOrderDialogOpen(true);
  };

  const openCompleteDialog = (order: ProductionOrderRecord) => {
    setCompletingOrder(order);
    setActualOutputQty(String(order.planned_output_qty));
    setWastageOutputQty('0');
    setCompleteAdditionalCost(String(fromPaisa(order.additional_cost_paisa)));
    setCompleteNotes(order.notes ?? '');
    setConsumptions(
      order.items.map((item) => ({
        rawProductId: item.raw_product_id,
        name: item.raw_product.name,
        unitCode: item.raw_product.unit.code,
        plannedQty: item.planned_qty,
        unitCostPaisa: item.unit_cost_paisa,
        consumedQty: String(order.status === 'IN_PROGRESS' ? item.consumed_qty : item.planned_qty),
        wastageQty: String(item.wastage_qty || 0),
      })),
    );
  };

  const completionPreview = useMemo(() => {
    if (!completingOrder) return null;
    return computeProductionCostRollup({
      materials: consumptions.map((c) => ({
        consumedQty: Number(c.consumedQty || 0),
        unitCostPaisa: c.unitCostPaisa,
      })),
      additionalCostPaisa: toPaisa(Number(completeAdditionalCost || 0)),
      actualOutputQty: Number(actualOutputQty || 0),
    });
  }, [completingOrder, consumptions, completeAdditionalCost, actualOutputQty]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Production & Recipes (BOM)"
        description="Define bills of materials, run atomic production batches, track wastage, and roll costs into finished goods."
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={openNewRecipeDialog}>
                <FlaskConical className="mr-2 h-4 w-4" />
                New Recipe
              </Button>
              <Button onClick={() => openNewOrderDialog()}>
                <Plus className="mr-2 h-4 w-4" />
                New Production Order
              </Button>
            </div>
          ) : undefined
        }
      />

      <div className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-3">
        <Input
          placeholder="Search recipes, order #, or product..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select value={branchFilter} onValueChange={setBranchFilter}>
          <SelectTrigger>
            <SelectValue placeholder="All branches" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Branches</SelectItem>
            {(branchesQuery.data ?? []).map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.name} ({b.code})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger>
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Order Statuses</SelectItem>
            <SelectItem value="DRAFT">Draft</SelectItem>
            <SelectItem value="IN_PROGRESS">In Progress</SelectItem>
            <SelectItem value="COMPLETED">Completed</SelectItem>
            <SelectItem value="CANCELLED">Cancelled</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="orders">Production Orders</TabsTrigger>
          <TabsTrigger value="recipes">Recipes (BOM)</TabsTrigger>
          <TabsTrigger value="wastage">Wastage Logs</TabsTrigger>
          <TabsTrigger value="yield">Yield Variance</TabsTrigger>
        </TabsList>

        {/* TAB 1: PRODUCTION ORDERS */}
        <TabsContent value="orders" className="mt-4">
          {ordersQuery.isLoading ? (
            <TableSkeleton rows={5} columns={7} />
          ) : (ordersQuery.data?.items ?? []).length === 0 ? (
            <EmptyState
              icon={Factory}
              title="No production orders yet"
              description="Create a recipe first, then schedule a production batch to consume raw materials and produce finished goods."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order #</TableHead>
                    <TableHead>Recipe & Finished Good</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Planned / Actual</TableHead>
                    <TableHead className="text-right">Total / Unit Cost</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(ordersQuery.data?.items ?? []).map((order) => {
                    const badge = ORDER_STATUS_BADGE[order.status];
                    return (
                      <TableRow key={order.id}>
                        <TableCell>
                          <button
                            type="button"
                            className="font-mono text-xs font-semibold text-primary hover:underline"
                            onClick={() => setViewingOrder(order)}
                          >
                            {order.order_number}
                          </button>
                          <div className="text-xs text-muted-foreground">
                            {formatDateTime(order.created_at)}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{order.finished_product.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {order.recipe.code} · {order.recipe.name}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">{order.branch.name}</TableCell>
                        <TableCell>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm">
                          <div>
                            Plan: {order.planned_output_qty} {order.finished_product.unit.code}
                          </div>
                          {order.status === 'COMPLETED' && (
                            <div className="text-xs text-muted-foreground">
                              Actual: {order.actual_output_qty} ({order.yield_rate_percent}%)
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {order.status === 'COMPLETED' ? (
                            <div>
                              <MoneyDisplay paisa={order.total_cost_paisa} currency={currency} />
                              <div className="text-xs text-muted-foreground">
                                Unit:{' '}
                                <MoneyDisplay paisa={order.unit_cost_paisa} currency={currency} />
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">Pending</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            {canManage && order.status === 'DRAFT' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => startOrderMutation.mutate(order.id)}
                                disabled={startOrderMutation.isPending}
                                title="Start & consume raw materials"
                              >
                                <Play className="mr-1 h-3.5 w-3.5" />
                                Start
                              </Button>
                            )}
                            {canManage &&
                              (order.status === 'DRAFT' || order.status === 'IN_PROGRESS') && (
                                <>
                                  <Button
                                    size="sm"
                                    onClick={() => openCompleteDialog(order)}
                                  >
                                    <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                                    Complete
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => cancelOrderMutation.mutate(order.id)}
                                    disabled={cancelOrderMutation.isPending}
                                    title="Cancel order"
                                  >
                                    <XCircle className="h-4 w-4 text-destructive" />
                                  </Button>
                                </>
                              )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* TAB 2: RECIPES (BOM) */}
        <TabsContent value="recipes" className="mt-4">
          {recipesQuery.isLoading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : (recipesQuery.data?.items ?? []).length === 0 ? (
            <EmptyState
              icon={FlaskConical}
              title="No recipes defined"
              description="Define a Bill of Materials (BOM) linking raw materials and expected yield to a finished product."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code & Recipe</TableHead>
                    <TableHead>Finished Product</TableHead>
                    <TableHead className="text-right">Expected Yield</TableHead>
                    <TableHead>Raw Materials</TableHead>
                    <TableHead className="text-right">Est. Batch / Unit Cost</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(recipesQuery.data?.items ?? []).map((recipe) => (
                    <TableRow key={recipe.id}>
                      <TableCell>
                        <div className="font-medium">{recipe.name}</div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <span className="font-mono">{recipe.code}</span>
                          {!recipe.is_active && <Badge variant="secondary">Inactive</Badge>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{recipe.finished_product.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {recipe.finished_product.sku}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {recipe.expected_yield_qty} {recipe.finished_product.unit.code}
                      </TableCell>
                      <TableCell>
                        <div className="space-y-0.5 text-xs">
                          {recipe.items.map((item) => (
                            <div key={item.id}>
                              {item.raw_product.name}: {item.quantity} {item.raw_product.unit.code}
                            </div>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay
                          paisa={recipe.estimated_total_cost_paisa}
                          currency={currency}
                        />
                        <div className="text-xs text-muted-foreground">
                          Unit:{' '}
                          <MoneyDisplay
                            paisa={recipe.estimated_unit_cost_paisa}
                            currency={currency}
                          />
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {canManage && recipe.is_active && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openNewOrderDialog(recipe)}
                            >
                              Produce
                            </Button>
                          )}
                          {canManage && (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => openEditRecipeDialog(recipe)}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => deleteRecipeMutation.mutate(recipe.id)}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* TAB 3: WASTAGE LOGS */}
        <TabsContent value="wastage" className="mt-4 space-y-4">
          {canManage && (
            <div className="flex justify-end">
              <Button
                variant="outline"
                onClick={() => {
                  setWastageBranchId(activeBranchId || branchesQuery.data?.[0]?.id || '');
                  setWastageProductId('');
                  setWastageQty('1');
                  setWastageNotes('');
                  setWastageDialogOpen(true);
                }}
              >
                <AlertTriangle className="mr-2 h-4 w-4" />
                Record Wastage
              </Button>
            </div>
          )}

          {wastageQuery.isLoading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : (wastageQuery.data?.items ?? []).length === 0 ? (
            <EmptyState
              icon={AlertTriangle}
              title="No wastage recorded"
              description="Wastage logged during production completion or manual floor loss appears here."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Type / Reason</TableHead>
                    <TableHead>Order</TableHead>
                    <TableHead className="text-right">Quantity</TableHead>
                    <TableHead className="text-right">Loss Value</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(wastageQuery.data?.items ?? []).map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(log.created_at)}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{log.product?.name}</div>
                        <div className="text-xs text-muted-foreground">{log.branch?.name}</div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="outline">{log.wastage_type}</Badge>{' '}
                        <span className="ml-1">{log.reason}</span>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {log.production_order?.order_number ?? 'Standalone'}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {log.quantity} {log.product?.unit.code}
                      </TableCell>
                      <TableCell className="text-right text-destructive">
                        <MoneyDisplay paisa={log.total_cost_paisa} currency={currency} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* TAB 4: YIELD VARIANCE */}
        <TabsContent value="yield" className="mt-4 space-y-4">
          {yieldQuery.isLoading ? (
            <TableSkeleton rows={5} columns={7} />
          ) : !yieldQuery.data || yieldQuery.data.items.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No completed batches yet"
              description="Complete production orders to analyze planned vs actual yield variance and rolled-up unit costs."
            />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Completed Batches
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-2xl font-bold">
                    {yieldQuery.data.summary.totalOrders}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Average Yield Rate
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-2xl font-bold">
                    {yieldQuery.data.summary.averageYieldRatePercent}%
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Total Production Cost
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-2xl font-bold">
                    <MoneyDisplay
                      paisa={yieldQuery.data.summary.totalProductionCostPaisa}
                      currency={currency}
                    />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs font-medium text-muted-foreground">
                      Total Wastage Value
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-2xl font-bold text-destructive">
                    <MoneyDisplay
                      paisa={yieldQuery.data.summary.totalWastageCostPaisa}
                      currency={currency}
                    />
                  </CardContent>
                </Card>
              </div>

              <div className="rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Order #</TableHead>
                      <TableHead>Recipe / Product</TableHead>
                      <TableHead className="text-right">Planned</TableHead>
                      <TableHead className="text-right">Actual</TableHead>
                      <TableHead className="text-right">Wastage</TableHead>
                      <TableHead className="text-right">Variance</TableHead>
                      <TableHead className="text-right">Yield %</TableHead>
                      <TableHead className="text-right">Unit Cost</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {yieldQuery.data.items.map((item) => (
                      <TableRow key={item.orderId}>
                        <TableCell className="font-mono text-xs">{item.orderNumber}</TableCell>
                        <TableCell>
                          <div className="font-medium">{item.finishedProductName}</div>
                          <div className="text-xs text-muted-foreground">
                            {item.recipeCode} · {item.recipeName}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {item.plannedOutputQty} {item.unitCode}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-medium">
                          {item.actualOutputQty} {item.unitCode}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-amber-700">
                          {item.wastageOutputQty} {item.unitCode}
                        </TableCell>
                        <TableCell
                          className={`text-right tabular-nums font-medium ${
                            item.yieldVarianceQty >= 0 ? 'text-emerald-600' : 'text-destructive'
                          }`}
                        >
                          {item.yieldVarianceQty > 0
                            ? `+${item.yieldVarianceQty}`
                            : item.yieldVarianceQty}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {item.yieldRatePercent}%
                        </TableCell>
                        <TableCell className="text-right">
                          <MoneyDisplay paisa={item.unitCostPaisa} currency={currency} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* CREATE / EDIT RECIPE DIALOG */}
      <Dialog open={recipeDialogOpen} onOpenChange={setRecipeDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingRecipe ? 'Edit Recipe (BOM)' : 'Create Recipe (BOM)'}</DialogTitle>
            <DialogDescription>
              Specify the finished good, standard batch yield, and raw material quantities.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            {!editingRecipe && (
              <div className="grid gap-1.5">
                <Label>Finished Product</Label>
                <Select value={recipeFinishedProductId} onValueChange={setRecipeFinishedProductId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select finished product" />
                  </SelectTrigger>
                  <SelectContent>
                    {eligibleProducts.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} ({p.sku})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>Recipe Name</Label>
                <Input
                  value={recipeName}
                  onChange={(e) => setRecipeName(e.target.value)}
                  placeholder="e.g. Standard Loaf Batch"
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Recipe Code (optional)</Label>
                <Input
                  value={recipeCode}
                  onChange={(e) => setRecipeCode(e.target.value)}
                  placeholder="e.g. RCP-LOAF-01"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>Expected Yield Quantity</Label>
                <Input
                  type="number"
                  step="0.001"
                  value={recipeExpectedYield}
                  onChange={(e) => setRecipeExpectedYield(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Default Overhead Cost ({currency})</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={recipeAdditionalCost}
                  onChange={(e) => setRecipeAdditionalCost(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Raw Materials</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setRecipeItems((prev) => [
                      ...prev,
                      { rawProductId: '', quantity: '1', wastagePercent: '0' },
                    ])
                  }
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Add Ingredient
                </Button>
              </div>
              {recipeItems.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <div className="col-span-6">
                    <Select
                      value={row.rawProductId}
                      onValueChange={(val) =>
                        setRecipeItems((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, rawProductId: val } : r)),
                        )
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Raw material" />
                      </SelectTrigger>
                      <SelectContent>
                        {eligibleProducts
                          .filter((p) => p.id !== recipeFinishedProductId)
                          .map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.name} ({p.unit.code})
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-3">
                    <Input
                      type="number"
                      step="0.001"
                      placeholder="Qty"
                      value={row.quantity}
                      onChange={(e) =>
                        setRecipeItems((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)),
                        )
                      }
                    />
                  </div>
                  <div className="col-span-2">
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Loss %"
                      value={row.wastagePercent}
                      onChange={(e) =>
                        setRecipeItems((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, wastagePercent: e.target.value } : r,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="col-span-1 flex items-center justify-end">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      disabled={recipeItems.length === 1}
                      onClick={() =>
                        setRecipeItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid gap-1.5">
              <Label>Notes (optional)</Label>
              <Textarea
                rows={2}
                value={recipeDescription}
                onChange={(e) => setRecipeDescription(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecipeDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => saveRecipeMutation.mutate()}
              disabled={saveRecipeMutation.isPending}
            >
              {saveRecipeMutation.isPending ? 'Saving...' : 'Save Recipe'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CREATE PRODUCTION ORDER DIALOG */}
      <Dialog open={orderDialogOpen} onOpenChange={setOrderDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Production Order</DialogTitle>
            <DialogDescription>
              Schedule a batch from an active recipe. Raw materials are scaled automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-1.5">
              <Label>Branch</Label>
              <Select value={orderBranchId} onValueChange={setOrderBranchId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  {(branchesQuery.data ?? []).map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Recipe</Label>
              <Select
                value={orderRecipeId}
                onValueChange={(val) => {
                  setOrderRecipeId(val);
                  const found = recipesQuery.data?.items.find((r) => r.id === val);
                  if (found) {
                    setOrderPlannedQty(String(found.expected_yield_qty));
                    setOrderAdditionalCost(
                      String(fromPaisa(found.default_additional_cost_paisa)),
                    );
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select recipe" />
                </SelectTrigger>
                <SelectContent>
                  {(recipesQuery.data?.items ?? [])
                    .filter((r) => r.is_active)
                    .map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.code} · {r.name} ({r.finished_product.name})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>Planned Output Qty</Label>
                <Input
                  type="number"
                  step="0.001"
                  value={orderPlannedQty}
                  onChange={(e) => setOrderPlannedQty(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Overhead Cost ({currency})</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={orderAdditionalCost}
                  onChange={(e) => setOrderAdditionalCost(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>Notes</Label>
              <Textarea
                rows={2}
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOrderDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createOrderMutation.mutate()}
              disabled={createOrderMutation.isPending || !orderRecipeId}
            >
              {createOrderMutation.isPending ? 'Creating...' : 'Create Order'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* COMPLETE PRODUCTION ORDER DIALOG */}
      <Dialog
        open={Boolean(completingOrder)}
        onOpenChange={(open) => !open && setCompletingOrder(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Complete {completingOrder?.order_number}</DialogTitle>
            <DialogDescription>
              Atomically consume raw materials, produce finished goods, record wastage, and update
              weighted-average cost.
            </DialogDescription>
          </DialogHeader>
          {completingOrder && (
            <div className="space-y-4 py-2">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="grid gap-1.5">
                  <Label>
                    Actual Output ({completingOrder.finished_product.unit.code})
                  </Label>
                  <Input
                    type="number"
                    step="0.001"
                    value={actualOutputQty}
                    onChange={(e) => setActualOutputQty(e.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label>Wastage Output Qty</Label>
                  <Input
                    type="number"
                    step="0.001"
                    value={wastageOutputQty}
                    onChange={(e) => setWastageOutputQty(e.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label>Overhead Cost ({currency})</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={completeAdditionalCost}
                    onChange={(e) => setCompleteAdditionalCost(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label>Raw Material Consumptions</Label>
                <div className="rounded border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Material</TableHead>
                        <TableHead className="text-right">Planned</TableHead>
                        <TableHead className="text-right">Actual Consumed</TableHead>
                        <TableHead className="text-right">Raw Wastage</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {consumptions.map((c, idx) => (
                        <TableRow key={c.rawProductId}>
                          <TableCell className="text-sm font-medium">{c.name}</TableCell>
                          <TableCell className="text-right text-xs text-muted-foreground">
                            {c.plannedQty} {c.unitCode}
                          </TableCell>
                          <TableCell className="text-right">
                            <Input
                              type="number"
                              step="0.001"
                              className="ml-auto w-28 text-right"
                              value={c.consumedQty}
                              onChange={(e) =>
                                setConsumptions((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, consumedQty: e.target.value } : row,
                                  ),
                                )
                              }
                            />
                          </TableCell>
                          <TableCell className="text-right">
                            <Input
                              type="number"
                              step="0.001"
                              className="ml-auto w-24 text-right"
                              value={c.wastageQty}
                              onChange={(e) =>
                                setConsumptions((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, wastageQty: e.target.value } : row,
                                  ),
                                )
                              }
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>

              {completionPreview && (
                <div className="grid grid-cols-3 gap-3 rounded-lg bg-muted/50 p-3 text-sm">
                  <div>
                    <div className="text-xs text-muted-foreground">Material Cost</div>
                    <div className="font-semibold">
                      <MoneyDisplay
                        paisa={completionPreview.rawMaterialCostPaisa}
                        currency={currency}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Total Batch Cost</div>
                    <div className="font-semibold">
                      <MoneyDisplay
                        paisa={completionPreview.totalCostPaisa}
                        currency={currency}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Rolled-up Unit Cost</div>
                    <div className="font-semibold text-primary">
                      <MoneyDisplay
                        paisa={completionPreview.unitCostPaisa}
                        currency={currency}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="grid gap-1.5">
                <Label>Completion Notes</Label>
                <Textarea
                  rows={2}
                  value={completeNotes}
                  onChange={(e) => setCompleteNotes(e.target.value)}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCompletingOrder(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => completeOrderMutation.mutate()}
              disabled={completeOrderMutation.isPending}
            >
              {completeOrderMutation.isPending ? 'Completing...' : 'Complete Batch'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* RECORD WASTAGE DIALOG */}
      <Dialog open={wastageDialogOpen} onOpenChange={setWastageDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Production Wastage</DialogTitle>
            <DialogDescription>
              Log raw material or finished good spoilage and optionally deduct branch stock.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label>Branch</Label>
              <Select value={wastageBranchId} onValueChange={setWastageBranchId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  {(branchesQuery.data ?? []).map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Type</Label>
                <Select
                  value={wastageType}
                  onValueChange={(v) => setWastageType(v as WastageType)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="RAW_MATERIAL">Raw Material</SelectItem>
                    <SelectItem value="FINISHED_GOOD">Finished Good</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>Reason</Label>
                <Select
                  value={wastageReason}
                  onValueChange={(v) => setWastageReason(v as WastageReason)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WASTAGE_REASONS.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>Product</Label>
              <Select value={wastageProductId} onValueChange={setWastageProductId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select product" />
                </SelectTrigger>
                <SelectContent>
                  {eligibleProducts.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} ({p.unit.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Quantity</Label>
              <Input
                type="number"
                step="0.001"
                value={wastageQty}
                onChange={(e) => setWastageQty(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                id="wastage-deduct"
                type="checkbox"
                checked={wastageDeductStock}
                onChange={(e) => setWastageDeductStock(e.target.checked)}
              />
              <Label htmlFor="wastage-deduct">Deduct damaged quantity from stock</Label>
            </div>
            <div className="grid gap-1.5">
              <Label>Notes</Label>
              <Textarea
                rows={2}
                value={wastageNotes}
                onChange={(e) => setWastageNotes(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setWastageDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => recordWastageMutation.mutate()}
              disabled={recordWastageMutation.isPending || !wastageProductId}
            >
              {recordWastageMutation.isPending ? 'Recording...' : 'Record Wastage'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ORDER DETAIL MODAL */}
      <Dialog open={Boolean(viewingOrder)} onOpenChange={(open) => !open && setViewingOrder(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{viewingOrder?.order_number}</DialogTitle>
            <DialogDescription>
              {viewingOrder?.finished_product.name} · {viewingOrder?.recipe.name}
            </DialogDescription>
          </DialogHeader>
          {viewingOrder && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded border p-3 sm:grid-cols-4">
                <div>
                  <div className="text-xs text-muted-foreground">Status</div>
                  <div className="font-medium">{viewingOrder.status}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Planned / Actual</div>
                  <div className="font-medium">
                    {viewingOrder.planned_output_qty} / {viewingOrder.actual_output_qty}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Batch Unit Cost</div>
                  <div className="font-medium">
                    <MoneyDisplay paisa={viewingOrder.unit_cost_paisa} currency={currency} />
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Product WAC Update</div>
                  <div className="font-medium">
                    {viewingOrder.previous_product_cost_paisa !== null ? (
                      <>
                        <MoneyDisplay
                          paisa={viewingOrder.previous_product_cost_paisa}
                          currency={currency}
                        />{' '}
                        →{' '}
                        <MoneyDisplay
                          paisa={viewingOrder.new_product_cost_paisa ?? 0}
                          currency={currency}
                        />
                      </>
                    ) : (
                      '—'
                    )}
                  </div>
                </div>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Raw Material</TableHead>
                    <TableHead className="text-right">Planned</TableHead>
                    <TableHead className="text-right">Consumed</TableHead>
                    <TableHead className="text-right">Total Cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {viewingOrder.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>{item.raw_product.name}</TableCell>
                      <TableCell className="text-right">{item.planned_qty}</TableCell>
                      <TableCell className="text-right">{item.consumed_qty}</TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={item.total_cost_paisa} currency={currency} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
