import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MessageSquareHeart, Star } from 'lucide-react';
import { branchesApi, customersApi } from '@/lib/endpoints';
import { formatDateTime } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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

export function SatisfactionReportPage() {
  const [branchId, setBranchId] = useState<string>('ALL');
  const [ratingFilter, setRatingFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
  });

  const reportQuery = useQuery({
    queryKey: ['customers', 'satisfaction-report', { branchId }],
    queryFn: () =>
      customersApi.getSatisfactionReport({
        branchId: branchId === 'ALL' ? undefined : branchId,
      }),
  });

  const feedbackQuery = useQuery({
    queryKey: ['customers', 'feedback-list', { branchId, ratingFilter, search, page }],
    queryFn: () =>
      customersApi.listFeedback({
        branchId: branchId === 'ALL' ? undefined : branchId,
        rating: ratingFilter === 'ALL' ? undefined : Number(ratingFilter),
        search: search.trim() || undefined,
        page,
        limit: 15,
      }),
  });

  const report = reportQuery.data;
  const feedbackItems = feedbackQuery.data?.data ?? [];
  const meta = feedbackQuery.data?.meta;
  const branches = branchesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Satisfaction Report"
        description="Post-purchase ratings and comments collected from digital receipts."
        actions={
          <Select
            value={branchId}
            onValueChange={(v) => {
              setBranchId(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-48">
              <SelectValue placeholder="All Branches" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Branches</SelectItem>
              {branches.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      {report ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Total Responses
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{report.totalResponses}</div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Average Rating
                </CardTitle>
              </CardHeader>
              <CardContent className="flex items-center gap-2">
                <div className="text-2xl font-bold">{report.averageRating.toFixed(2)}</div>
                <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Positive (4–5★)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                  {report.positivePercent}%
                </div>
                <p className="text-xs text-muted-foreground">{report.positiveCount} responses</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Needs Attention (1–2★)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">
                  {report.negativePercent}%
                </div>
                <p className="text-xs text-muted-foreground">{report.negativeCount} responses</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Rating Distribution</CardTitle>
                <CardDescription>Breakdown across 1 to 5 stars</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {(['5', '4', '3', '2', '1'] as const).map((starKey) => {
                  const count = report.distribution[starKey] ?? 0;
                  const pct =
                    report.totalResponses > 0
                      ? Math.round((count / report.totalResponses) * 100)
                      : 0;
                  return (
                    <div key={starKey} className="flex items-center gap-3 text-sm">
                      <span className="w-10 font-medium">{starKey} ★</span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-amber-400"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-16 text-right text-xs text-muted-foreground">
                        {count} ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">By Branch &amp; Cashier</CardTitle>
                <CardDescription>Average rating across locations and team members</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div>
                  <h4 className="mb-1.5 text-xs font-semibold uppercase text-muted-foreground">
                    Branches
                  </h4>
                  {report.byBranch.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No branch ratings yet.</p>
                  ) : (
                    <div className="space-y-1">
                      {report.byBranch.map((b) => (
                        <div key={b.branchId} className="flex justify-between">
                          <span>{b.branchName}</span>
                          <span className="font-medium">
                            {b.averageRating.toFixed(2)} ★ ({b.count})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <h4 className="mb-1.5 text-xs font-semibold uppercase text-muted-foreground">
                    Cashiers
                  </h4>
                  {report.byCashier.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No cashier ratings yet.</p>
                  ) : (
                    <div className="space-y-1">
                      {report.byCashier.map((c) => (
                        <div key={c.cashierId} className="flex justify-between">
                          <span>{c.cashierName}</span>
                          <span className="font-medium">
                            {c.averageRating.toFixed(2)} ★ ({c.count})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Input
          placeholder="Search comment, invoice #, or customer..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="max-w-xs"
        />
        <Select
          value={ratingFilter}
          onValueChange={(v) => {
            setRatingFilter(v);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-36">
            <SelectValue placeholder="All Ratings" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Ratings</SelectItem>
            <SelectItem value="5">5 Stars</SelectItem>
            <SelectItem value="4">4 Stars</SelectItem>
            <SelectItem value="3">3 Stars</SelectItem>
            <SelectItem value="2">2 Stars</SelectItem>
            <SelectItem value="1">1 Star</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {feedbackQuery.isLoading ? (
        <TableSkeleton rows={5} columns={5} />
      ) : feedbackItems.length === 0 ? (
        <EmptyState
          icon={MessageSquareHeart}
          title="No customer feedback yet"
          description="Customers can leave ratings and comments from any digital receipt link."
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Invoice</TableHead>
                <TableHead>Customer / Cashier</TableHead>
                <TableHead>Rating</TableHead>
                <TableHead>Comment</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {feedbackItems.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="text-xs">{formatDateTime(item.createdAt)}</TableCell>
                  <TableCell>
                    <div className="font-mono text-xs font-medium">{item.sale.invoiceNumber}</div>
                    <div className="text-xs text-muted-foreground">{item.branch.name}</div>
                  </TableCell>
                  <TableCell className="text-xs">
                    <div>{item.customer?.name ?? 'Walk-in'}</div>
                    <div className="text-muted-foreground">
                      Cashier: {item.cashier?.name ?? '-'}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={item.rating >= 4 ? 'default' : 'secondary'}>
                      {item.rating} / 5 ★
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-md text-sm text-muted-foreground">
                    {item.comment || '-'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {meta ? <PaginationControls meta={meta} onPageChange={setPage} /> : null}
        </Card>
      )}
    </div>
  );
}
