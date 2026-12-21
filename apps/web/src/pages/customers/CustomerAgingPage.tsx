import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { ArrowLeft, Clock, HandCoins } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { customersApi } from '@/lib/endpoints';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { MoneyDisplay } from '@/components/shared/money-display';
import {
  CollectPaymentDialog,
  type CollectPaymentTarget,
} from '@/components/customers/CollectPaymentDialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export function CustomerAgingPage() {
  const { hasPermission } = useAuth();
  const canCollect = hasPermission(Permission.DUES_COLLECT);

  const [asOfDate, setAsOfDate] = useState(new Date().toISOString().slice(0, 10));
  const [includeZeroBalance, setIncludeZeroBalance] = useState(false);
  const [collectTarget, setCollectTarget] = useState<CollectPaymentTarget | null>(null);

  const agingQuery = useQuery({
    queryKey: ['customers', 'shop-aging', { asOfDate, includeZeroBalance }],
    queryFn: () =>
      customersApi.getShopAging({
        asOfDate: asOfDate || undefined,
        includeZeroBalance,
      }),
  });

  const report = agingQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link to="/customers">
            <ArrowLeft className="h-4 w-4" />
            Customers
          </Link>
        </Button>
      </div>

      <PageHeader
        title="Customer Due Aging"
        description="FIFO receivables aging breakdown across 0–30, 31–60, and 60+ day overdue buckets."
      />

      <div className="flex flex-wrap items-end justify-between gap-4 rounded-lg border bg-card p-4">
        <div className="space-y-1">
          <Label htmlFor="aging-as-of" className="text-xs">
            As of Date
          </Label>
          <Input
            id="aging-as-of"
            type="date"
            value={asOfDate}
            onChange={(e) => setAsOfDate(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2.5">
          <Switch
            id="aging-zero"
            checked={includeZeroBalance}
            onCheckedChange={setIncludeZeroBalance}
          />
          <Label htmlFor="aging-zero" className="text-sm">
            Include Zero-Balance Customers
          </Label>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Total Outstanding Due
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-700">
              <MoneyDisplay paisa={report?.totalDuePaisa ?? 0} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Across {report?.customerCount ?? 0} customers
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Within Terms (Not Due)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">
              <MoneyDisplay paisa={report?.totalNotDueYetPaisa ?? 0} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Past Terms Overdue
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-destructive">
              <MoneyDisplay paisa={report?.totalOverduePaisa ?? 0} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">0 – 30 Days</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              <MoneyDisplay paisa={report?.totalDays0To30Paisa ?? 0} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">31 – 60 Days</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-600">
              <MoneyDisplay paisa={report?.totalDays31To60Paisa ?? 0} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              60+ Days Overdue
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-destructive">
              <MoneyDisplay paisa={report?.totalDays61PlusPaisa ?? 0} />
            </div>
          </CardContent>
        </Card>
      </div>

      {agingQuery.isLoading ? (
        <TableSkeleton rows={6} columns={7} />
      ) : (report?.customers ?? []).length === 0 ? (
        <EmptyState
          icon={Clock}
          title="No overdue balances"
          description="All active customers currently have zero outstanding baki."
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead>Terms</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead className="text-right">Within Terms</TableHead>
                <TableHead className="text-right">Overdue</TableHead>
                <TableHead className="text-right">0–30 Days</TableHead>
                <TableHead className="text-right">31–60 Days</TableHead>
                <TableHead className="text-right">60+ Days</TableHead>
                <TableHead className="text-right">Total Due</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report?.customers.map((row) => (
                <TableRow key={row.customerId}>
                  <TableCell>
                    <Link
                      to={`/customers/${row.customerId}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {row.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-xs">
                    {row.creditTermsDays && row.creditTermsDays > 0 ? (
                      <Badge variant="outline">Net {row.creditTermsDays}</Badge>
                    ) : (
                      <span className="text-muted-foreground">Net 0</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{row.phone || '—'}</TableCell>
                  <TableCell className="text-right text-emerald-700">
                    <MoneyDisplay paisa={row.aging.notDueYetPaisa ?? 0} />
                  </TableCell>
                  <TableCell className="text-right text-destructive">
                    <MoneyDisplay paisa={row.aging.overduePaisa ?? 0} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyDisplay paisa={row.aging.days0To30Paisa} />
                  </TableCell>
                  <TableCell className="text-right text-amber-600">
                    <MoneyDisplay paisa={row.aging.days31To60Paisa} />
                  </TableCell>
                  <TableCell className="text-right text-destructive">
                    <MoneyDisplay paisa={row.aging.days61PlusPaisa} />
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <MoneyDisplay paisa={row.currentDuePaisa} />
                  </TableCell>
                  <TableCell className="text-right">
                    {canCollect && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setCollectTarget({
                            id: row.customerId,
                            name: row.name,
                            current_due_paisa: row.currentDuePaisa,
                          })
                        }
                      >
                        <HandCoins className="h-3.5 w-3.5" />
                        Collect
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <CollectPaymentDialog
        customer={collectTarget}
        open={Boolean(collectTarget)}
        onOpenChange={(open) => !open && setCollectTarget(null)}
      />
    </div>
  );
}
