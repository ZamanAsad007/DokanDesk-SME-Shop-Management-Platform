import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { Eye, Receipt, Search } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, salesApi } from '@/lib/endpoints';
import { formatDateTime } from '@/lib/utils';
import type { SaleListItem } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

function getSaleStatusVariant(status: SaleListItem['status']) {
  switch (status) {
    case 'COMPLETED':
      return 'success';
    case 'PARTIAL_RETURNED':
      return 'warning';
    case 'RETURNED':
      return 'secondary';
    case 'VOIDED':
      return 'destructive';
  }
}

export function SalesHistoryPage() {
  const { hasPermission } = useAuth();
  const canViewBranches = hasPermission(Permission.BRANCHES_VIEW);
  const canCreateSale = hasPermission(Permission.SALES_CREATE);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [branchId, setBranchId] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SaleListItem['status']>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: canViewBranches,
  });

  const salesQuery = useQuery({
    queryKey: ['sales', 'list', { debouncedSearch, branchId, statusFilter, startDate, endDate, page }],
    queryFn: () =>
      salesApi.listSales({
        search: debouncedSearch || undefined,
        branchId: branchId === 'all' ? undefined : branchId,
        status: statusFilter === 'all' ? undefined : statusFilter,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        page,
        limit: 20,
      }),
  });

  const sales = salesQuery.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales History"
        description="Inspect completed invoices, reprint receipts, process returns, or void with Manager PIN."
        actions={
          canCreateSale ? (
            <Button asChild size="sm">
              <Link to="/pos">Open POS Terminal</Link>
            </Button>
          ) : null
        }
      />

      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by invoice number or notes..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-9"
          />
        </div>

        {canViewBranches && (
          <div className="w-44">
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
                {(branchesQuery.data ?? []).map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="w-44">
          <Select
            value={statusFilter}
            onValueChange={(val: typeof statusFilter) => {
              setStatusFilter(val);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="COMPLETED">Completed</SelectItem>
              <SelectItem value="PARTIAL_RETURNED">Partial Returned</SelectItem>
              <SelectItem value="RETURNED">Returned</SelectItem>
              <SelectItem value="VOIDED">Voided</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="sales-from" className="text-xs">
            From
          </Label>
          <Input
            id="sales-from"
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="sales-to" className="text-xs">
            To
          </Label>
          <Input
            id="sales-to"
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>

      {salesQuery.isLoading ? (
        <TableSkeleton rows={6} columns={8} />
      ) : sales.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No sales found"
          description="No invoices match the selected filters."
          action={
            canCreateSale ? (
              <Button asChild size="sm">
                <Link to="/pos">New POS Sale</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice #</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Cashier</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Due</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sales.map((sale) => (
                <TableRow key={sale.id}>
                  <TableCell>
                    <Link
                      to={`/sales/${sale.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {sale.invoice_number}
                    </Link>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatDateTime(sale.created_at)}
                  </TableCell>
                  <TableCell className="text-sm">{sale.branch.name}</TableCell>
                  <TableCell className="text-sm">
                    {sale.customer ? (
                      <Link
                        to={`/customers/${sale.customer.id}`}
                        className="hover:underline"
                      >
                        {sale.customer.name}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">Walk-in</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{sale.cashier.name}</TableCell>
                  <TableCell>
                    <Badge variant={getSaleStatusVariant(sale.status)}>{sale.status}</Badge>
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <MoneyDisplay paisa={sale.total_paisa} />
                  </TableCell>
                  <TableCell className="text-right">
                    <span className={sale.due_paisa > 0 ? 'font-medium text-amber-700' : ''}>
                      <MoneyDisplay paisa={sale.due_paisa} />
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button asChild variant="ghost" size="icon" title="View Invoice Detail">
                      <Link to={`/sales/${sale.id}`}>
                        <Eye className="h-4 w-4" />
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="p-4">
            <PaginationControls meta={salesQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}
    </div>
  );
}
