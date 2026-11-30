import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, toPaisa } from '@dokandesk/shared';
import { ArrowLeftRight, CheckCircle2, PackageCheck, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, catalogApi, inventoryApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function InventoryOperationsPage() {
  const { activeBranchId, branches: userBranches, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canAdjust = hasPermission(Permission.INVENTORY_ADJUST);
  const canTransfer = hasPermission(Permission.INVENTORY_TRANSFER);
  const canViewBranches = hasPermission(Permission.BRANCHES_VIEW);

  const [adjPage, setAdjPage] = useState(1);
  const [trfPage, setTrfPage] = useState(1);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: canViewBranches,
  });

  const productsQuery = useQuery({
    queryKey: ['catalog', 'products', 'all-for-select'],
    queryFn: () => catalogApi.listProducts({ page: 1, limit: 100 }),
  });

  const adjustmentsQuery = useQuery({
    queryKey: ['inventory', 'adjustments', adjPage],
    queryFn: () => inventoryApi.listAdjustments({ page: adjPage, limit: 15 }),
  });

  const transfersQuery = useQuery({
    queryKey: ['inventory', 'transfers', trfPage],
    queryFn: () => inventoryApi.listTransfers({ page: trfPage, limit: 15 }),
  });

  const branchOptions =
    branchesQuery.data?.map((b) => ({ id: b.id, name: b.name, code: b.code })) ?? userBranches;
  const productOptions = productsQuery.data?.products ?? [];
  const defaultBranchId = activeBranchId || branchOptions[0]?.id || '';

  // Adjustment form state
  const [adjBranchId, setAdjBranchId] = useState('');
  const [adjProductId, setAdjProductId] = useState('');
  const [adjDelta, setAdjDelta] = useState('1');
  const [adjReason, setAdjReason] = useState('');
  const [adjNotes, setAdjNotes] = useState('');

  // Opening stock form state
  const [openBranchId, setOpenBranchId] = useState('');
  const [openProductId, setOpenProductId] = useState('');
  const [openQty, setOpenQty] = useState('10');
  const [openCost, setOpenCost] = useState('0');
  const [openNotes, setOpenNotes] = useState('');

  // Damage form state
  const [dmgBranchId, setDmgBranchId] = useState('');
  const [dmgProductId, setDmgProductId] = useState('');
  const [dmgQty, setDmgQty] = useState('1');
  const [dmgReason, setDmgReason] = useState('Damaged goods');
  const [dmgNotes, setDmgNotes] = useState('');

  // Transfer form state
  const [fromBranchId, setFromBranchId] = useState('');
  const [toBranchId, setToBranchId] = useState('');
  const [transferNotes, setTransferNotes] = useState('');
  const [transferItems, setTransferItems] = useState<Array<{ productId: string; quantity: string }>>([
    { productId: '', quantity: '1' },
  ]);

  const invalidateInventory = () => {
    void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const adjustMutation = useMutation({
    mutationFn: () =>
      inventoryApi.recordAdjustment({
        branchId: adjBranchId || defaultBranchId,
        productId: adjProductId,
        quantityDelta: Number(adjDelta),
        reason: adjReason.trim(),
        notes: adjNotes.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success('Stock adjustment recorded');
      setAdjReason('');
      setAdjNotes('');
      invalidateInventory();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const openingMutation = useMutation({
    mutationFn: () =>
      inventoryApi.recordOpeningStock({
        branchId: openBranchId || defaultBranchId,
        productId: openProductId,
        quantity: Number(openQty),
        unitCostPaisa: toPaisa(openCost || 0),
        notes: openNotes.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success('Opening stock recorded');
      setOpenNotes('');
      invalidateInventory();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const damageMutation = useMutation({
    mutationFn: () =>
      inventoryApi.recordDamage({
        branchId: dmgBranchId || defaultBranchId,
        productId: dmgProductId,
        quantity: Number(dmgQty),
        reason: dmgReason.trim() || 'Damaged goods',
        notes: dmgNotes.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success('Damaged stock recorded');
      setDmgNotes('');
      invalidateInventory();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const createTransferMutation = useMutation({
    mutationFn: () =>
      inventoryApi.createTransfer({
        fromBranchId: fromBranchId || defaultBranchId,
        toBranchId,
        items: transferItems
          .filter((item) => item.productId && Number(item.quantity) > 0)
          .map((item) => ({ productId: item.productId, quantity: Number(item.quantity) })),
        notes: transferNotes.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success('Stock transfer dispatched');
      setTransferItems([{ productId: '', quantity: '1' }]);
      setTransferNotes('');
      invalidateInventory();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const receiveTransferMutation = useMutation({
    mutationFn: (id: string) => inventoryApi.receiveTransfer(id),
    onSuccess: () => {
      toast.success('Stock transfer received at destination branch');
      invalidateInventory();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Operations"
        description="Record opening stock, manual adjustments, damages, and inter-branch stock transfers."
      />

      <Tabs defaultValue="adjustments">
        <TabsList>
          <TabsTrigger value="adjustments">Adjustments</TabsTrigger>
          <TabsTrigger value="opening">Opening Stock</TabsTrigger>
          <TabsTrigger value="damage">Damage / Spoilage</TabsTrigger>
          <TabsTrigger value="transfers">Branch Transfers</TabsTrigger>
        </TabsList>

        <TabsContent value="adjustments" className="space-y-4">
          {canAdjust ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Record Stock Adjustment</CardTitle>
                <CardDescription>
                  Use positive numbers to add stock and negative numbers to deduct stock.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    adjustMutation.mutate();
                  }}
                  className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
                >
                  <div className="space-y-1.5">
                    <Label>Branch</Label>
                    <Select
                      value={adjBranchId || defaultBranchId}
                      onValueChange={setAdjBranchId}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select branch" />
                      </SelectTrigger>
                      <SelectContent>
                        {branchOptions.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Product</Label>
                    <Select value={adjProductId} onValueChange={setAdjProductId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select product" />
                      </SelectTrigger>
                      <SelectContent>
                        {productOptions.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name} ({p.sku})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="adjDelta">Quantity Delta</Label>
                    <Input
                      id="adjDelta"
                      type="number"
                      step="0.001"
                      value={adjDelta}
                      onChange={(e) => setAdjDelta(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="adjReason">Reason</Label>
                    <Input
                      id="adjReason"
                      placeholder="Physical count correction"
                      value={adjReason}
                      onChange={(e) => setAdjReason(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                    <Label htmlFor="adjNotes">Notes (optional)</Label>
                    <Input
                      id="adjNotes"
                      value={adjNotes}
                      onChange={(e) => setAdjNotes(e.target.value)}
                    />
                  </div>

                  <div className="flex items-end">
                    <Button
                      type="submit"
                      className="w-full"
                      disabled={
                        !adjProductId ||
                        !adjReason.trim() ||
                        Number(adjDelta) === 0 ||
                        adjustMutation.isPending
                      }
                    >
                      {adjustMutation.isPending ? 'Saving...' : 'Submit Adjustment'}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {adjustmentsQuery.isLoading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : (adjustmentsQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState
              icon={PackageCheck}
              title="No adjustments recorded"
              description="Manual stock adjustments appear here with full audit attribution."
            />
          ) : (
            <Card className="p-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead className="text-right">Delta</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {adjustmentsQuery.data!.items.map((adj) => {
                    const delta = Number(adj.quantity_delta);
                    return (
                      <TableRow key={adj.id}>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTime(adj.created_at)}
                        </TableCell>
                        <TableCell>
                          <p className="font-medium">{adj.product.name}</p>
                          <p className="text-xs text-muted-foreground">{adj.product.sku}</p>
                        </TableCell>
                        <TableCell className="text-xs">{adj.branch.name}</TableCell>
                        <TableCell
                          className={`text-right font-semibold tabular-nums ${
                            delta >= 0 ? 'text-emerald-700' : 'text-destructive'
                          }`}
                        >
                          {delta >= 0 ? `+${delta}` : delta}
                        </TableCell>
                        <TableCell className="text-xs">{adj.reason}</TableCell>
                        <TableCell>
                          <Badge variant="success">{adj.status}</Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <div className="mt-4">
                <PaginationControls meta={adjustmentsQuery.data?.meta} onPageChange={setAdjPage} />
              </div>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="opening">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Record Opening Stock</CardTitle>
              <CardDescription>
                Initializes stock balance and recalculates product weighted-average cost.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!canAdjust ? (
                <p className="text-sm text-muted-foreground">
                  You do not have permission to record opening stock.
                </p>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    openingMutation.mutate();
                  }}
                  className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
                >
                  <div className="space-y-1.5">
                    <Label>Branch</Label>
                    <Select
                      value={openBranchId || defaultBranchId}
                      onValueChange={setOpenBranchId}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select branch" />
                      </SelectTrigger>
                      <SelectContent>
                        {branchOptions.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Product</Label>
                    <Select value={openProductId} onValueChange={setOpenProductId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select product" />
                      </SelectTrigger>
                      <SelectContent>
                        {productOptions.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name} ({p.sku})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="openQty">Opening Quantity</Label>
                    <Input
                      id="openQty"
                      type="number"
                      step="0.001"
                      min="0.001"
                      value={openQty}
                      onChange={(e) => setOpenQty(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="openCost">Unit Cost</Label>
                    <Input
                      id="openCost"
                      type="number"
                      step="0.01"
                      min="0"
                      value={openCost}
                      onChange={(e) => setOpenCost(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                    <Label htmlFor="openNotes">Notes</Label>
                    <Input
                      id="openNotes"
                      placeholder="Initial stock count"
                      value={openNotes}
                      onChange={(e) => setOpenNotes(e.target.value)}
                    />
                  </div>

                  <div className="flex items-end">
                    <Button
                      type="submit"
                      className="w-full"
                      disabled={
                        !openProductId || Number(openQty) <= 0 || openingMutation.isPending
                      }
                    >
                      {openingMutation.isPending ? 'Recording...' : 'Record Opening Stock'}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="damage">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Record Damaged / Expired Stock</CardTitle>
              <CardDescription>
                Deducts damaged units from branch stock using an append-only DAMAGE movement.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!canAdjust ? (
                <p className="text-sm text-muted-foreground">
                  You do not have permission to record damaged inventory.
                </p>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    damageMutation.mutate();
                  }}
                  className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
                >
                  <div className="space-y-1.5">
                    <Label>Branch</Label>
                    <Select
                      value={dmgBranchId || defaultBranchId}
                      onValueChange={setDmgBranchId}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select branch" />
                      </SelectTrigger>
                      <SelectContent>
                        {branchOptions.map((b) => (
                          <SelectItem key={b.id} value={b.id}>
                            {b.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Product</Label>
                    <Select value={dmgProductId} onValueChange={setDmgProductId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select product" />
                      </SelectTrigger>
                      <SelectContent>
                        {productOptions.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name} ({p.sku})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dmgQty">Damaged Quantity</Label>
                    <Input
                      id="dmgQty"
                      type="number"
                      step="0.001"
                      min="0.001"
                      value={dmgQty}
                      onChange={(e) => setDmgQty(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="dmgReason">Reason</Label>
                    <Input
                      id="dmgReason"
                      value={dmgReason}
                      onChange={(e) => setDmgReason(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                    <Label htmlFor="dmgNotes">Notes</Label>
                    <Textarea
                      id="dmgNotes"
                      rows={2}
                      value={dmgNotes}
                      onChange={(e) => setDmgNotes(e.target.value)}
                    />
                  </div>

                  <div className="flex items-end">
                    <Button
                      type="submit"
                      variant="destructive"
                      className="w-full"
                      disabled={
                        !dmgProductId || Number(dmgQty) <= 0 || damageMutation.isPending
                      }
                    >
                      {damageMutation.isPending ? 'Recording...' : 'Record Damage'}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="transfers" className="space-y-4">
          {canTransfer ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Dispatch Branch Transfer</CardTitle>
                <CardDescription>
                  Deducts stock at source branch immediately; destination branch receives it on
                  arrival.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    createTransferMutation.mutate();
                  }}
                  className="space-y-4"
                >
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label>From Branch</Label>
                      <Select
                        value={fromBranchId || defaultBranchId}
                        onValueChange={setFromBranchId}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Source branch" />
                        </SelectTrigger>
                        <SelectContent>
                          {branchOptions.map((b) => (
                            <SelectItem key={b.id} value={b.id}>
                              {b.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label>To Branch</Label>
                      <Select value={toBranchId} onValueChange={setToBranchId}>
                        <SelectTrigger>
                          <SelectValue placeholder="Destination branch" />
                        </SelectTrigger>
                        <SelectContent>
                          {branchOptions.map((b) => (
                            <SelectItem key={b.id} value={b.id}>
                              {b.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="transferNotes">Notes</Label>
                      <Input
                        id="transferNotes"
                        value={transferNotes}
                        onChange={(e) => setTransferNotes(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>Transfer Items</Label>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setTransferItems((prev) => [...prev, { productId: '', quantity: '1' }])
                        }
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Line
                      </Button>
                    </div>

                    {transferItems.map((line, idx) => (
                      <div key={idx} className="grid gap-2 sm:grid-cols-12">
                        <div className="sm:col-span-8">
                          <Select
                            value={line.productId}
                            onValueChange={(val) =>
                              setTransferItems((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, productId: val } : item,
                                ),
                              )
                            }
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Select product" />
                            </SelectTrigger>
                            <SelectContent>
                              {productOptions.map((p) => (
                                <SelectItem key={p.id} value={p.id}>
                                  {p.name} ({p.sku})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="sm:col-span-3">
                          <Input
                            type="number"
                            step="0.001"
                            min="0.001"
                            value={line.quantity}
                            onChange={(e) =>
                              setTransferItems((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, quantity: e.target.value } : item,
                                ),
                              )
                            }
                          />
                        </div>
                        <div className="sm:col-span-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={transferItems.length === 1}
                            onClick={() =>
                              setTransferItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <Button
                    type="submit"
                    disabled={
                      !toBranchId ||
                      toBranchId === (fromBranchId || defaultBranchId) ||
                      !transferItems.some((i) => i.productId && Number(i.quantity) > 0) ||
                      createTransferMutation.isPending
                    }
                  >
                    {createTransferMutation.isPending ? 'Dispatching...' : 'Dispatch Transfer'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {transfersQuery.isLoading ? (
            <TableSkeleton rows={4} columns={5} />
          ) : (transfersQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState
              icon={ArrowLeftRight}
              title="No stock transfers yet"
              description="Create a second branch under Settings → Branches to transfer stock between outlets."
            />
          ) : (
            <Card className="p-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Route</TableHead>
                    <TableHead>Items</TableHead>
                    <TableHead>Status</TableHead>
                    {canTransfer ? <TableHead>Action</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transfersQuery.data!.items.map((trf) => (
                    <TableRow key={trf.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(trf.created_at)}
                      </TableCell>
                      <TableCell className="text-sm font-medium">
                        {trf.from_branch.name} → {trf.to_branch.name}
                      </TableCell>
                      <TableCell className="text-xs">
                        {trf.items
                          .map((it) => `${it.product.name} × ${Number(it.quantity)}`)
                          .join(', ')}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            trf.status === 'RECEIVED'
                              ? 'success'
                              : trf.status === 'DISPATCHED'
                                ? 'warning'
                                : 'secondary'
                          }
                        >
                          {trf.status}
                        </Badge>
                      </TableCell>
                      {canTransfer ? (
                        <TableCell>
                          {trf.status === 'DISPATCHED' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={receiveTransferMutation.isPending}
                              onClick={() => receiveTransferMutation.mutate(trf.id)}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Receive
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">Completed</span>
                          )}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="mt-4">
                <PaginationControls meta={transfersQuery.data?.meta} onPageChange={setTrfPage} />
              </div>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
