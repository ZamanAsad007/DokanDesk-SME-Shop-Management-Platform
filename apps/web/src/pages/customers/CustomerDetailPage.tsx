import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, toPaisa } from '@dokandesk/shared';
import { ArrowLeft, Copy, Download, HandCoins, Link2, Plus, Send } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { customersApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate, formatDateTime, triggerBlobDownload } from '@/lib/utils';
import { QrCodeSvg } from '@/components/shared/QrCodeSvg';
import { PageHeader } from '@/components/shared/page-header';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { MoneyDisplay } from '@/components/shared/money-display';
import { CollectPaymentDialog } from '@/components/customers/CollectPaymentDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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

export function CustomerDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { activeBranchId, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canCollect = hasPermission(Permission.DUES_COLLECT);
  const canManage = hasPermission(Permission.CUSTOMERS_MANAGE);

  const [ledgerType, setLedgerType] = useState<'ALL' | 'SALE_DUE' | 'PAYMENT' | 'RETURN' | 'ADJUSTMENT'>('ALL');
  const [ledgerPage, setLedgerPage] = useState(1);
  const [paymentsPage, setPaymentsPage] = useState(1);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const [collectOpen, setCollectOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjAmount, setAdjAmount] = useState('');
  const [adjNotes, setAdjNotes] = useState('');

  const [portalOpen, setPortalOpen] = useState(false);
  const [generatedStatementUrl, setGeneratedStatementUrl] = useState('');
  const [reminderChannel, setReminderChannel] = useState<'SMS' | 'WHATSAPP'>('SMS');

  const customerQuery = useQuery({
    queryKey: ['customers', 'detail', id],
    queryFn: () => customersApi.getById(id),
    enabled: Boolean(id),
  });

  const agingQuery = useQuery({
    queryKey: ['customers', 'aging', id],
    queryFn: () => customersApi.getCustomerAging(id),
    enabled: Boolean(id),
  });

  const ledgerQuery = useQuery({
    queryKey: ['customers', 'ledger', id, { ledgerType, ledgerPage }],
    queryFn: () =>
      customersApi.getLedger(id, {
        type: ledgerType === 'ALL' ? undefined : ledgerType,
        page: ledgerPage,
        limit: 20,
      }),
    enabled: Boolean(id),
  });

  const paymentsQuery = useQuery({
    queryKey: ['customers', 'payments', id, { paymentsPage }],
    queryFn: () => customersApi.listPayments({ customerId: id, page: paymentsPage, limit: 15 }),
    enabled: Boolean(id),
  });

  const statementQuery = useQuery({
    queryKey: ['customers', 'statement', id, { startDate, endDate }],
    queryFn: () =>
      customersApi.getStatement(id, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      }),
    enabled: Boolean(id),
  });

  const statementLinksQuery = useQuery({
    queryKey: ['customers', 'statement-links', id],
    queryFn: () => customersApi.listStatementLinks(id),
    enabled: portalOpen && Boolean(id),
  });

  const createStatementLinkMutation = useMutation({
    mutationFn: () => customersApi.createStatementLink(id, 30),
    onSuccess: (created) => {
      if (created.url) setGeneratedStatementUrl(created.url);
      toast.success('Signed e-statement link generated');
      queryClient.invalidateQueries({ queryKey: ['customers', 'statement-links', id] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to generate e-statement link')),
  });

  const revokeStatementLinkMutation = useMutation({
    mutationFn: (linkId: string) => customersApi.revokeStatementLink(id, linkId),
    onSuccess: () => {
      setGeneratedStatementUrl('');
      toast.success('E-statement link revoked');
      queryClient.invalidateQueries({ queryKey: ['customers', 'statement-links', id] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to revoke link')),
  });

  const sendReminderMutation = useMutation({
    mutationFn: () =>
      customersApi.sendDueReminder(id, {
        channel: reminderChannel,
        includeStatementLink: true,
      }),
    onSuccess: (res) => {
      if (res.statementUrl) setGeneratedStatementUrl(res.statementUrl);
      if (res.skipped) {
        toast.warning(`Skipped (${res.reason}): customer opted out of ${reminderChannel}`);
      } else {
        toast.success(`Due reminder with e-statement link sent via ${reminderChannel}`);
      }
      queryClient.invalidateQueries({ queryKey: ['customers', 'statement-links', id] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to send reminder')),
  });

  const adjustMutation = useMutation({
    mutationFn: () => {
      const amountPaisa = toPaisa(Number(adjAmount) || 0);
      if (amountPaisa === 0) throw new Error('Adjustment amount cannot be zero');
      if (!adjNotes.trim()) throw new Error('Adjustment notes are required');
      return customersApi.createAdjustment(id, {
        branchId: activeBranchId || undefined,
        amountPaisa,
        notes: adjNotes.trim(),
      });
    },
    onSuccess: () => {
      toast.success('Ledger adjustment recorded');
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      setAdjustOpen(false);
      setAdjAmount('');
      setAdjNotes('');
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to record adjustment'));
    },
  });

  const handleDownloadStatement = async () => {
    setDownloadingPdf(true);
    try {
      const { blob, filename } = await customersApi.downloadStatementPdf(id, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      const resolvedName = filename || `customer-statement-${id}.pdf`;
      triggerBlobDownload(blob, resolvedName);
      toast.success(`Downloaded ${resolvedName}`);
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to download statement PDF'));
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (customerQuery.isLoading) {
    return <TableSkeleton rows={5} columns={4} />;
  }

  const customer = customerQuery.data;
  if (!customer) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/customers">
            <ArrowLeft className="h-4 w-4" />
            Back to Customers
          </Link>
        </Button>
        <div className="rounded-lg border bg-card p-8 text-center text-muted-foreground">
          Customer not found.
        </div>
      </div>
    );
  }

  const aging = agingQuery.data?.aging;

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
        title={customer.name}
        description={
          [
            customer.phone,
            customer.email,
            customer.address,
            customer.customer_group ? `Group: ${customer.customer_group.name}` : null,
            (customer.credit_terms_days ?? customer.customer_group?.default_credit_terms_days ?? 0) >
            0
              ? `Terms: Net ${customer.credit_terms_days ?? customer.customer_group?.default_credit_terms_days}`
              : null,
          ]
            .filter(Boolean)
            .join(' · ') || 'Customer ledger & due profile'
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPortalOpen(true)}
            >
              <Link2 className="h-4 w-4" />
              E-Statement &amp; Remind
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={downloadingPdf}
              onClick={handleDownloadStatement}
            >
              <Download className="h-4 w-4" />
              {downloadingPdf ? 'Downloading...' : 'Statement PDF'}
            </Button>
            {canManage && (
              <Button variant="outline" size="sm" onClick={() => setAdjustOpen(true)}>
                <Plus className="h-4 w-4" />
                Ledger Adjustment
              </Button>
            )}
            {canCollect && (
              <Button size="sm" onClick={() => setCollectOpen(true)}>
                <HandCoins className="h-4 w-4" />
                Collect Payment
              </Button>
            )}
          </div>
        }
      />

      {/* Balance & Aging Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Current Due Balance
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div
              className={`text-xl font-bold ${
                customer.current_due_paisa > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              <MoneyDisplay paisa={customer.current_due_paisa} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Limit:{' '}
              {customer.credit_limit_paisa !== null ? (
                <MoneyDisplay paisa={customer.credit_limit_paisa} />
              ) : (
                'Unlimited'
              )}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">0 – 30 Days</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold">
              <MoneyDisplay paisa={aging?.days0To30Paisa ?? 0} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">31 – 60 Days</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-amber-600">
              <MoneyDisplay paisa={aging?.days31To60Paisa ?? 0} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">60+ Days</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-destructive">
              <MoneyDisplay paisa={aging?.days61PlusPaisa ?? 0} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Advance Credit
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-emerald-700">
              <MoneyDisplay paisa={aging?.advanceCreditPaisa ?? 0} />
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="ledger">
        <TabsList>
          <TabsTrigger value="ledger">Due Ledger</TabsTrigger>
          <TabsTrigger value="payments">Collected Payments</TabsTrigger>
          <TabsTrigger value="statement">Statement & Export</TabsTrigger>
        </TabsList>

        <TabsContent value="ledger" className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Append-only customer ledger (Invariant: sum of entries equals current due).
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
                  <SelectItem value="SALE_DUE">Sale Due</SelectItem>
                  <SelectItem value="PAYMENT">Payments</SelectItem>
                  <SelectItem value="RETURN">Returns / Voids</SelectItem>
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
                        No ledger entries recorded.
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

        <TabsContent value="payments" className="space-y-4">
          {paymentsQuery.isLoading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Receipt #</TableHead>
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
                        No payments collected yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    (paymentsQuery.data?.data ?? []).map((pmt) => (
                      <TableRow key={pmt.id}>
                        <TableCell className="font-medium">
                          {pmt.receipt_number}
                          {pmt.is_advance && (
                            <Badge variant="secondary" className="ml-2">
                              Advance
                            </Badge>
                          )}
                        </TableCell>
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

        <TabsContent value="statement" className="space-y-4">
          <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
            <div className="space-y-1">
              <Label htmlFor="stmt-start" className="text-xs">
                From Date
              </Label>
              <Input
                id="stmt-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="stmt-end" className="text-xs">
                To Date
              </Label>
              <Input
                id="stmt-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={downloadingPdf}
              onClick={handleDownloadStatement}
            >
              <Download className="h-4 w-4" />
              {downloadingPdf ? 'Downloading...' : 'Download A4 Statement PDF'}
            </Button>
          </div>

          {statementQuery.isLoading ? (
            <TableSkeleton rows={4} columns={4} />
          ) : statementQuery.data ? (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-4">
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs text-muted-foreground">Opening Balance</CardTitle>
                  </CardHeader>
                  <CardContent className="font-semibold">
                    <MoneyDisplay paisa={statementQuery.data.summary.openingBalancePaisa} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs text-muted-foreground">Total Charges</CardTitle>
                  </CardHeader>
                  <CardContent className="font-semibold text-amber-700">
                    <MoneyDisplay paisa={statementQuery.data.summary.totalChargesPaisa} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs text-muted-foreground">Total Credits</CardTitle>
                  </CardHeader>
                  <CardContent className="font-semibold text-emerald-700">
                    <MoneyDisplay paisa={statementQuery.data.summary.totalCreditsPaisa} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-1">
                    <CardTitle className="text-xs text-muted-foreground">Closing Balance</CardTitle>
                  </CardHeader>
                  <CardContent className="font-bold">
                    <MoneyDisplay paisa={statementQuery.data.summary.closingBalancePaisa} />
                  </CardContent>
                </Card>
              </div>

              <div className="rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Details</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead className="text-right">Balance</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {statementQuery.data.entries.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="h-20 text-center text-muted-foreground">
                          No entries in selected statement period.
                        </TableCell>
                      </TableRow>
                    ) : (
                      statementQuery.data.entries.map((entry) => (
                        <TableRow key={entry.id}>
                          <TableCell className="text-xs text-muted-foreground">
                            {formatDate(entry.createdAt)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">{entry.type}</Badge>
                          </TableCell>
                          <TableCell className="text-sm">{entry.notes || '—'}</TableCell>
                          <TableCell className="text-right">
                            <MoneyDisplay paisa={entry.amountPaisa} />
                          </TableCell>
                          <TableCell className="text-right font-medium">
                            <MoneyDisplay paisa={entry.balanceAfterPaisa} />
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          ) : null}
        </TabsContent>
      </Tabs>

      {/* Manual Ledger Adjustment Dialog */}
      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Customer Ledger Adjustment</DialogTitle>
            <DialogDescription>
              Append a compensating or manual row (positive increases due, negative reduces due).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="adj-amount">Amount (+ adds due, - reduces due)</Label>
              <Input
                id="adj-amount"
                type="number"
                step="0.01"
                placeholder="e.g. -50 or 100"
                value={adjAmount}
                onChange={(e) => setAdjAmount(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="adj-notes">Reason / Notes *</Label>
              <Textarea
                id="adj-notes"
                rows={2}
                placeholder="Explain the adjustment reason..."
                value={adjNotes}
                onChange={(e) => setAdjNotes(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAdjustOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={adjustMutation.isPending}
              onClick={() => adjustMutation.mutate()}
            >
              {adjustMutation.isPending ? 'Saving...' : 'Append Adjustment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CollectPaymentDialog
        customer={customer}
        open={collectOpen}
        onOpenChange={setCollectOpen}
      />

      <Dialog open={portalOpen} onOpenChange={setPortalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Customer E-Statement Link &amp; Reminder</DialogTitle>
            <DialogDescription>
              Share a signed e-statement link where the customer can view dues, submit a Pay My Due
              request, or manage SMS/WhatsApp preferences.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                size="sm"
                disabled={createStatementLinkMutation.isPending}
                onClick={() => createStatementLinkMutation.mutate()}
              >
                <Link2 className="h-3.5 w-3.5" />
                {createStatementLinkMutation.isPending ? 'Generating...' : 'Generate E-Statement Link'}
              </Button>
              {canCollect && customer.phone ? (
                <div className="flex items-center gap-2">
                  <Select
                    value={reminderChannel}
                    onValueChange={(v) => setReminderChannel(v as 'SMS' | 'WHATSAPP')}
                  >
                    <SelectTrigger className="h-8 w-28 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="SMS">SMS</SelectItem>
                      <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={sendReminderMutation.isPending}
                    onClick={() => sendReminderMutation.mutate()}
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send Reminder
                  </Button>
                </div>
              ) : null}
            </div>

            {generatedStatementUrl ? (
              <div className="flex flex-col items-center gap-3 rounded-lg border bg-muted/20 p-4">
                <QrCodeSvg value={generatedStatementUrl} size={150} showDownload={false} />
                <div className="flex w-full items-center gap-2">
                  <Input readOnly value={generatedStatementUrl} className="font-mono text-xs" />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await navigator.clipboard.writeText(generatedStatementUrl);
                      toast.success('E-statement link copied');
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="space-y-2">
              <Label className="text-xs font-semibold uppercase text-muted-foreground">
                Issued E-Statement Links
              </Label>
              {(statementLinksQuery.data ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">No links issued yet.</p>
              ) : (
                <div className="max-h-44 space-y-1.5 overflow-y-auto">
                  {(statementLinksQuery.data ?? []).map((link) => (
                    <div
                      key={link.id}
                      className="flex items-center justify-between rounded border px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-medium">
                          {link.isActive ? 'Active' : link.revokedAt ? 'Revoked' : 'Expired'}
                        </span>
                        <span className="ml-2 text-muted-foreground">
                          Expires {formatDate(link.expiresAt)}
                        </span>
                      </div>
                      {link.isActive && canManage ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-destructive"
                          disabled={revokeStatementLinkMutation.isPending}
                          onClick={() => revokeStatementLinkMutation.mutate(link.id)}
                        >
                          Revoke
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
