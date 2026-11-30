import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { AlertTriangle, Boxes, Plus } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, inventoryApi } from '@/lib/endpoints';
import { formatDateTime } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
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

export function InventoryLevelsPage() {
  const { activeBranchId, hasPermission } = useAuth();
  const canAdjust = hasPermission(Permission.INVENTORY_ADJUST);
  const canViewBranches = hasPermission(Permission.BRANCHES_VIEW);

  const [branchId, setBranchId] = useState<string>(activeBranchId || 'all');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [page, setPage] = useState(1);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: canViewBranches,
  });

  const levelsQuery = useQuery({
    queryKey: ['inventory', 'levels', { branchId, lowStockOnly, page }],
    queryFn: () =>
      inventoryApi.getLevels({
        branchId: branchId === 'all' ? undefined : branchId,
        lowStockOnly: lowStockOnly || undefined,
        page,
        limit: 20,
      }),
  });

  const items = levelsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock Levels"
        description="Real-time branch stock balances derived from the append-only movement ledger."
        actions={
          canAdjust ? (
            <Button asChild size="sm">
              <Link to="/inventory/operations">
                <Plus className="h-4 w-4" />
                Adjust / Opening Stock
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-4">
        <div className="w-full sm:w-64">
          <Select
            value={branchId}
            onValueChange={(val) => {
              setBranchId(val);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="All Branches" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Branches</SelectItem>
              {branchesQuery.data?.map((branch) => (
                <SelectItem key={branch.id} value={branch.id}>
                  {branch.name} ({branch.code})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2.5">
          <Switch
            id="lowStockOnly"
            checked={lowStockOnly}
            onCheckedChange={(checked) => {
              setLowStockOnly(checked);
              setPage(1);
            }}
          />
          <Label htmlFor="lowStockOnly" className="flex items-center gap-1.5 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Low Stock Only
          </Label>
        </div>
      </div>

      {levelsQuery.isLoading ? (
        <TableSkeleton rows={6} columns={6} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title={lowStockOnly ? 'No low-stock items' : 'No stock levels recorded yet'}
          description={
            lowStockOnly
              ? 'All tracked products in this view are above their reorder points.'
              : 'Record opening stock or receive a purchase to initialize branch stock levels.'
          }
          action={
            canAdjust ? (
              <Button asChild size="sm">
                <Link to="/inventory/operations">Record Opening Stock</Link>
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="rounded-lg border bg-card p-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead className="text-right">Available Qty</TableHead>
                <TableHead className="text-right">Reserved</TableHead>
                <TableHead className="text-right">Reorder Point</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((row) => {
                const qty = Number(row.current_quantity);
                const reorder = Number(row.reorder_point);
                const isOut = qty <= 0;
                const isLow = qty <= reorder;
                return (
                  <TableRow key={row.id}>
                    <TableCell>
                      <p className="font-medium">{row.product.name}</p>
                      <p className="text-xs text-muted-foreground">{row.product.sku}</p>
                    </TableCell>
                    <TableCell className="text-sm">{row.branch.name}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{qty}</TableCell>
                    <TableCell className="text-right text-muted-foreground tabular-nums">
                      {Number(row.reserved_quantity)}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground tabular-nums">
                      {reorder}
                    </TableCell>
                    <TableCell>
                      <Badge variant={isOut ? 'destructive' : isLow ? 'warning' : 'success'}>
                        {isOut ? 'Out of Stock' : isLow ? 'Low Stock' : 'In Stock'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTime(row.updated_at)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="mt-4">
            <PaginationControls meta={levelsQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}
    </div>
  );
}
