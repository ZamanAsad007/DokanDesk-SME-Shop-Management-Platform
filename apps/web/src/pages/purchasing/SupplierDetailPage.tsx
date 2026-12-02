import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { ArrowLeft, Banknote, FileText, Plus, ReceiptText } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { purchasingApi } from '@/lib/endpoints';
import { formatDate, formatDateTime } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { MoneyDisplay } from '@/components/shared/money-display';
import { SupplierPaymentDialog } from '@/components/purchasing/SupplierPaymentDialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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

export function SupplierDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const canPay = hasPermission(Permission.PURCHASING_PAY);
  const canReceive = hasPermission(Permission.PURCHASING_RECEIVE);

  const [ledgerType, setLedgerType] = useState<'ALL' | 'INVOICE' | 'PAYMENT' | 'RETURN' | 'ADJUSTMENT'>('ALL');
  const [ledgerPage, setLedgerPage] = useState(1);
  const [invoicesPage, setInvoicesPage] = useState(1);
  const [paymentsPage, setPaymentsPage] = useState(1);
  const [payOpen, setPayOpen] = useState(false);

  const supplierQuery = useQuery({
    queryKey: ['purchasing', 'supplier', id],
    queryFn: () => purchasingApi.getSupplier(id),
    enabled: Boolean(id),
  });

  const ledgerQuery = useQuery({
    queryKey: ['purchasing', 'supplier-ledger', id, { ledgerType, ledgerPage }],
    queryFn: () =>
      purchasingApi.getSupplierLedger(id, {
        type: ledgerType === 'ALL' ? undefined : ledgerType,
        page: ledgerPage,
        limit: 20,
      }),
    enabled: Boolean(id),
  });

  const invoicesQuery = useQuery({
    queryKey: ['purchasing', 'invoices', { supplierId: id, invoicesPage }],
    queryFn: () => purchasingApi.listInvoices({ supplierId: id, page: invoicesPage, limit: 15 }),
    enabled: Boolean(id),
  });

  const paymentsQuery = useQuery({
    queryKey: ['purchasing', 'payments', { supplierId: id, paymentsPage }],
    queryFn: () => purchasingApi.listPayments({ supplierId: id, page: paymentsPage, limit: 15 }),
    enabled: Boolean(id),
  });

  const supplier = supplierQuery.data;

  if (supplierQuery.isLoading) {
    return (
      <div className="space-y-6">
        <TableSkeleton rows={4} columns={4} />
      </div>
    );
  }

  if (!supplier) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/purchasing/suppliers">
            <ArrowLeft className="h-4 w-4" />
            Back to Suppliers
          </Link>
        </Button>
        <div className="rounded-lg border bg-card p-8 text-center text-muted-foreground">
          Supplier not found.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link to="/purchasing/suppliers">
            <ArrowLeft className="h-4 w-4" />
            Suppliers
          </Link>
        </Button>
      </div>

      <PageHeader
        title={supplier.name}
        description={[supplier.contact_person, supplier.phone, supplier.email, supplier.address]
          .filter(Boolean)
          .join(' · ') || 'Vendor profile & append-only payable ledger'}
        actions={
          <div className="flex flex-wrap gap-2">
            {canReceive && (
              <Button asChild variant="outline" size="sm">
                <Link to={`/purchasing/invoices/new?supplierId=${supplier.id}`}>
                  <Plus className="h-4 w-4" />
                  New Invoice
                </Link>
              </Button>
            )}
            {canPay && (
              <Button size="sm" onClick={() => setPayOpen(true)}>
                <Banknote className="h-4 w-4" />
                Record Payment
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Current Payable Balance
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-700">
              <MoneyDisplay paisa={supplier.current_balance_paisa} />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Opening Balance
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              <MoneyDisplay paisa={supplier.opening_balance_paisa} />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Status</CardTitle>
          </CardHeader>
          <CardContent>
            <Badge variant={supplier.is_active ? 'success' : 'secondary'}>
              {supplier.is_active ? 'Active' : 'Inactive'}
            </Badge>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="ledger">
        <TabsList>
          <TabsTrigger value="ledger">Supplier Ledger</TabsTrigger>
          <TabsTrigger value="invoices">Purchase Invoices</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
        </TabsList>

        <TabsContent value="ledger" className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Immutable append-only ledger of invoices, payments, and returns.
            </p>
            <div className="w-44">
              <Select
                value={ledgerType}
                onValueChange={(v: typeof ledgerType) => {
                  setLedgerType(v);
                  setLedgerPage(1);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Entries</SelectItem>
                  <SelectItem value="INVOICE">Invoices</SelectItem>
                  <SelectItem value="PAYMENT">Payments</SelectItem>
                  <SelectItem value="RETURN">Returns</SelectItem>
                  <SelectItem value="ADJUSTMENT">Adjustments</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {ledgerQuery.isLoading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Notes</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Balance After</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(ledgerQuery.data?.data ?? []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                        No ledger entries yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    (ledgerQuery.data?.data ?? []).map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTime(entry.created_at)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{entry.type}</Badge>
                        </TableCell>
                        <TableCell className="text-sm">{entry.notes || '—'}</TableCell>
                        <TableCell
                          className={`text-right font-medium ${
                            entry.amount_paisa > 0 ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {entry.amount_paisa > 0 ? '+' : ''}
                          <MoneyDisplay paisa={entry.amount_paisa} />
                        </TableCell>
                        <TableCell className="text-right font-semibold">
                          <MoneyDisplay paisa={entry.balance_after_paisa} />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
              <div className="p-4">
                <PaginationControls meta={ledgerQuery.data?.meta} onPageChange={setLedgerPage} />
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="invoices" className="space-y-4">
          {invoicesQuery.isLoading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Paid</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(invoicesQuery.data?.data ?? []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                        <FileText className="mx-auto mb-2 h-6 w-6 opacity-40" />
                        No purchase invoices for this supplier.
                      </TableCell>
                    </TableRow>
                  ) : (
                    (invoicesQuery.data?.data ?? []).map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell className="font-medium">{inv.invoice_number}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDate(inv.invoice_date)}
                        </TableCell>
                        <TableCell>{inv.branch?.name ?? '—'}</TableCell>
                        <TableCell>
                          <Badge variant={inv.status === 'RECEIVED' ? 'success' : 'secondary'}>
                            {inv.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          <MoneyDisplay paisa={inv.total_paisa} />
                        </TableCell>
                        <TableCell className="text-right">
                          <MoneyDisplay paisa={inv.paid_amount_paisa} />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
              <div className="p-4">
                <PaginationControls
                  meta={invoicesQuery.data?.meta}
                  onPageChange={setInvoicesPage}
                />
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="payments" className="space-y-4">
          {paymentsQuery.isLoading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Payment #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(paymentsQuery.data?.data ?? []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                        <ReceiptText className="mx-auto mb-2 h-6 w-6 opacity-40" />
                        No supplier payments recorded yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    (paymentsQuery.data?.data ?? []).map((pmt) => (
                      <TableRow key={pmt.id}>
                        <TableCell className="font-medium">{pmt.payment_number}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTime(pmt.payment_date)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{pmt.payment_method}</Badge>
                        </TableCell>
                        <TableCell className="text-sm">{pmt.reference_number || '—'}</TableCell>
                        <TableCell className="text-right font-semibold text-emerald-700">
                          <MoneyDisplay paisa={pmt.amount_paisa} />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
              <div className="p-4">
                <PaginationControls
                  meta={paymentsQuery.data?.meta}
                  onPageChange={setPaymentsPage}
                />
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <SupplierPaymentDialog
        supplier={supplier}
        open={payOpen}
        onOpenChange={setPayOpen}
      />
    </div>
  );
}
