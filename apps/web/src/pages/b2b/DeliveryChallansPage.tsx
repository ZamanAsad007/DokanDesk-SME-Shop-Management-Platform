import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { b2bApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate, triggerBlobDownload } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export function DeliveryChallansPage() {
  const { activeBranchId } = useAuth();
  const [page, setPage] = useState(1);

  const challansQuery = useQuery({
    queryKey: ['b2b', 'challans', 'list', { activeBranchId, page }],
    queryFn: () =>
      b2bApi.listDeliveryChallans({
        branchId: activeBranchId ?? undefined,
        page,
        limit: 20,
      }),
  });

  const challans = challansQuery.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Delivery Challans"
        description="Track dispatched B2B shipments, print challan PDFs, and verify invoicing status."
      />

      {challansQuery.isLoading ? (
        <TableSkeleton rows={5} columns={6} />
      ) : challans.length === 0 ? (
        <EmptyState
          icon={Truck}
          title="No delivery challans yet"
          description="Open a confirmed sales order to dispatch a partial or full delivery challan."
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Challan #</TableHead>
                <TableHead>Sales Order</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Dispatched</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">PDF</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {challans.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-mono text-xs font-semibold">
                    {c.challan_number}
                  </TableCell>
                  <TableCell>
                    {c.sales_order ? (
                      <Link
                        to={`/b2b/orders/${c.sales_order_id}`}
                        className="font-mono text-xs text-primary hover:underline"
                      >
                        {c.sales_order.order_number}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell>{c.customer?.name ?? '—'}</TableCell>
                  <TableCell className="text-xs">{formatDate(c.dispatched_at)}</TableCell>
                  <TableCell>
                    <Badge variant={c.status === 'INVOICED' ? 'success' : 'secondary'}>
                      {c.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={async () => {
                        try {
                          const { blob, filename } = await b2bApi.downloadDeliveryChallanPdf(c.id);
                          triggerBlobDownload(blob, filename || `challan-${c.challan_number}.pdf`);
                        } catch (err) {
                          toast.error(formatApiError(err, 'Failed to download challan PDF'));
                        }
                      }}
                    >
                      <Download className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="p-4">
            <PaginationControls meta={challansQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}
    </div>
  );
}
