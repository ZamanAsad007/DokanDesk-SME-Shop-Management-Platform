import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { ClipboardList } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, inventoryApi } from '@/lib/endpoints';
import { formatDateTime } from '@/lib/utils';
import type { StockMovementType } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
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

const MOVEMENT_TYPES: StockMovementType[] = [
  'OPENING',
  'PURCHASE',
  'SALE',
  'SALE_RETURN',
  'PURCHASE_RETURN',
  'ADJUSTMENT',
  'DAMAGE',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'PRODUCTION_CONSUME',
  'PRODUCTION_PRODUCE',
];

export function InventoryMovementsPage() {
  const { activeBranchId, hasPermission } = useAuth();
  const canViewBranches = hasPermission(Permission.BRANCHES_VIEW);

  const [branchId, setBranchId] = useState<string>(activeBranchId || 'all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [page, setPage] = useState(1);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: canViewBranches,
  });

  const movementsQuery = useQuery({
    queryKey: ['inventory', 'movements', { branchId, typeFilter, page }],
    queryFn: () =>
      inventoryApi.getMovements({
        branchId: branchId === 'all' ? undefined : branchId,
        type: typeFilter === 'all' ? undefined : (typeFilter as StockMovementType),
        page,
        limit: 20,
      }),
  });

  const items = movementsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock Movements Ledger"
        description="Immutable, append-only audit trail of every stock change across branches."
      />

      <div className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3">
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

        <Select
          value={typeFilter}
          onValueChange={(val) => {
            setTypeFilter(val);
            setPage(1);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="All Movement Types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Movement Types</SelectItem>
            {MOVEMENT_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {movementsQuery.isLoading ? (
        <TableSkeleton rows={6} columns={6} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No movements found"
          description="Stock movements appear here automatically when opening stock, purchases, sales, or adjustments are recorded."
        />
      ) : (
        <div className="rounded-lg border bg-card p-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Product</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead className="text-right">Qty Change</TableHead>
                <TableHead className="text-right">Unit Cost</TableHead>
                <TableHead>Notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((m) => {
                const qty = Number(m.quantity);
                return (
                  <TableRow key={m.id}>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTime(m.created_at)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{m.type}</Badge>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium">{m.product.name}</p>
                      <p className="text-xs text-muted-foreground">{m.product.sku}</p>
                    </TableCell>
                    <TableCell className="text-xs">{m.branch.name}</TableCell>
                    <TableCell
                      className={`text-right font-semibold tabular-nums ${
                        qty >= 0 ? 'text-emerald-700' : 'text-destructive'
                      }`}
                    >
                      {qty >= 0 ? `+${qty}` : qty}
                    </TableCell>
                    <TableCell className="text-right text-xs">
                      <MoneyDisplay paisa={m.unit_cost_paisa} />
                    </TableCell>
                    <TableCell className="max-w-[240px] truncate text-xs text-muted-foreground">
                      {m.notes || m.reference_type || '—'}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="mt-4">
            <PaginationControls meta={movementsQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}
    </div>
  );
}
