import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toPaisa } from '@dokandesk/shared';
import { BellOff, CheckCircle2, FileText, HandCoins } from 'lucide-react';
import { toast } from 'sonner';
import { customerPortalApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate, formatDateTime } from '@/lib/utils';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export function PublicStatementPage() {
  const { token = '' } = useParams<{ token: string }>();
  const queryClient = useQueryClient();

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'MOBILE_MONEY' | 'BANK' | 'CARD'>('MOBILE_MONEY');
  const [providerName, setProviderName] = useState('bKash (Mock)');
  const [payerReference, setPayerReference] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [websiteHoneypot, setWebsiteHoneypot] = useState('');

  const statementQuery = useQuery({
    queryKey: ['public-statement', token, { startDate, endDate }],
    queryFn: () =>
      customerPortalApi.getPublicStatement(token, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      }),
    enabled: Boolean(token),
    retry: false,
  });

  const payDueMutation = useMutation({
    mutationFn: () => {
      const amountPaisa = toPaisa(Number(payAmount) || 0);
      if (amountPaisa <= 0) {
        throw new Error('Enter a valid payment amount greater than zero');
      }
      return customerPortalApi.submitPublicPayDue(token, {
        amountPaisa,
        paymentMethod: payMethod,
        providerName: providerName.trim() || undefined,
        payerReference: payerReference.trim() || undefined,
        notes: payNotes.trim() || undefined,
        website: websiteHoneypot,
      });
    },
    onSuccess: (created) => {
      toast.success(
        `Payment request ${created.referenceCode} recorded! Awaiting shop approval.`,
      );
      setPayAmount('');
      setPayerReference('');
      setPayNotes('');
      queryClient.invalidateQueries({ queryKey: ['public-statement', token] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Could not submit payment request'));
    },
  });

  const optOutMutation = useMutation({
    mutationFn: (payload: { channel: 'SMS' | 'WHATSAPP'; optedOut: boolean }) =>
      customerPortalApi.togglePublicOptOut(token, payload),
    onSuccess: (_res, vars) => {
      toast.success(
        `${vars.channel} notifications ${vars.optedOut ? 'paused (opted out)' : 're-enabled'}`,
      );
      queryClient.invalidateQueries({ queryKey: ['public-statement', token] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to update messaging preference'));
    },
  });

  if (statementQuery.isLoading) {
    return (
      <div className="mx-auto max-w-4xl p-10 text-center text-muted-foreground">
        Loading customer e-statement...
      </div>
    );
  }

  const data = statementQuery.data;
  if (!data) {
    return (
      <div className="mx-auto max-w-xl p-10 text-center">
        <FileText className="mx-auto h-10 w-10 text-muted-foreground" />
        <h1 className="mt-3 text-xl font-bold">E-Statement Unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This e-statement link is invalid, expired, or has been revoked.
        </p>
      </div>
    );
  }

  const { shop, customer, summary, aging, entries, pendingCollections, link } = data;

  return (
    <div className="min-h-screen bg-muted/30 p-4 sm:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <Card>
          <CardHeader className="border-b">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <CardTitle className="text-xl">{shop.name} — Customer E-Statement</CardTitle>
                <CardDescription>
                  Account: {customer.name}
                  {customer.maskedPhone ? ` · ${customer.maskedPhone}` : ''}
                </CardDescription>
              </div>
              <div className="text-right text-xs text-muted-foreground">
                <div>Link valid until {formatDate(link.expiresAt)}</div>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-5 pt-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Current Due</p>
                <p className="mt-1 text-lg font-bold text-amber-700 dark:text-amber-400">
                  <MoneyDisplay paisa={customer.currentDuePaisa} currency={shop.currency} />
                </p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Opening Balance</p>
                <p className="mt-1 text-lg font-semibold">
                  <MoneyDisplay paisa={summary.openingBalancePaisa} currency={shop.currency} />
                </p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Total Billed</p>
                <p className="mt-1 text-lg font-semibold">
                  <MoneyDisplay paisa={summary.totalChargesPaisa} currency={shop.currency} />
                </p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Payments &amp; Credits</p>
                <p className="mt-1 text-lg font-semibold text-emerald-700 dark:text-emerald-400">
                  <MoneyDisplay paisa={summary.totalCreditsPaisa} currency={shop.currency} />
                </p>
              </div>
            </div>

            <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 text-xs sm:grid-cols-4">
              <div>
                <span className="text-muted-foreground">Not Due Yet: </span>
                <span className="font-medium">
                  <MoneyDisplay paisa={aging.notDueYetPaisa} currency={shop.currency} />
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">0-30 Days: </span>
                <span className="font-medium">
                  <MoneyDisplay paisa={aging.days0To30Paisa} currency={shop.currency} />
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">31-60 Days: </span>
                <span className="font-medium">
                  <MoneyDisplay paisa={aging.days31To60Paisa} currency={shop.currency} />
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">61+ Days: </span>
                <span className="font-medium text-destructive">
                  <MoneyDisplay paisa={aging.days61PlusPaisa} currency={shop.currency} />
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Mock Pay My Due */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <HandCoins className="h-4 w-4 text-primary" />
              <span>Pay My Due (Mock Payment Request)</span>
            </CardTitle>
            <CardDescription>
              Submit a payment confirmation below. Your balance updates once the shop approves the
              collection.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {customer.currentDuePaisa <= 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                <span>You have no outstanding due balance right now.</span>
              </div>
            ) : (
              <form
                className="grid gap-4 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  payDueMutation.mutate();
                }}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="pay-amount">Amount ({shop.currency})</Label>
                    <button
                      type="button"
                      className="text-xs font-medium text-primary hover:underline"
                      onClick={() => setPayAmount((customer.currentDuePaisa / 100).toFixed(2))}
                    >
                      Pay Full Due
                    </button>
                  </div>
                  <Input
                    id="pay-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={(customer.currentDuePaisa / 100).toFixed(2)}
                    placeholder="e.g. 500.00"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Method</Label>
                  <Select
                    value={payMethod}
                    onValueChange={(v) => {
                      const next = v as 'MOBILE_MONEY' | 'BANK' | 'CARD';
                      setPayMethod(next);
                      setProviderName(
                        next === 'MOBILE_MONEY'
                          ? 'bKash (Mock)'
                          : next === 'BANK'
                            ? 'Bank Transfer (Mock)'
                            : 'Card (Mock)',
                      );
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="MOBILE_MONEY">Mobile Money (bKash / Nagad)</SelectItem>
                      <SelectItem value="BANK">Bank Transfer</SelectItem>
                      <SelectItem value="CARD">Card</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pay-provider">Provider / Channel</Label>
                  <Input
                    id="pay-provider"
                    value={providerName}
                    onChange={(e) => setProviderName(e.target.value)}
                    placeholder="bKash (Mock)"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pay-ref">Transaction / Reference ID</Label>
                  <Input
                    id="pay-ref"
                    value={payerReference}
                    onChange={(e) => setPayerReference(e.target.value)}
                    placeholder="e.g. TRX9A8B7C"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="pay-notes">Note (optional)</Label>
                  <Textarea
                    id="pay-notes"
                    rows={2}
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Any note for the shop..."
                  />
                </div>

                <input
                  type="text"
                  name="website"
                  value={websiteHoneypot}
                  onChange={(e) => setWebsiteHoneypot(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  className="hidden"
                  aria-hidden="true"
                />

                <div className="sm:col-span-2">
                  <Button type="submit" disabled={payDueMutation.isPending}>
                    {payDueMutation.isPending ? 'Submitting Request...' : 'Submit Payment for Approval'}
                  </Button>
                </div>
              </form>
            )}

            {pendingCollections.length > 0 ? (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Recent Online Payment Submissions
                </h3>
                <div className="space-y-2">
                  {pendingCollections.map((req) => (
                    <div
                      key={req.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"
                    >
                      <div>
                        <span className="font-mono font-medium">{req.referenceCode}</span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {req.providerName || req.paymentMethod}
                          {req.payerReference ? ` · Ref: ${req.payerReference}` : ''}
                        </span>
                        <div className="text-xs text-muted-foreground">
                          {formatDateTime(req.createdAt)}
                          {req.reviewNotes ? ` · Note: ${req.reviewNotes}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-semibold">
                          <MoneyDisplay paisa={req.amountPaisa} currency={shop.currency} />
                        </span>
                        <Badge
                          variant={
                            req.status === 'APPROVED'
                              ? 'default'
                              : req.status === 'REJECTED'
                                ? 'destructive'
                                : 'secondary'
                          }
                        >
                          {req.status}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Ledger Table */}
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Statement Ledger</CardTitle>
                <CardDescription>Complete history of charges, payments, and returns.</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-8 w-36 text-xs"
                  aria-label="Statement start date"
                />
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-8 w-36 text-xs"
                  aria-label="Statement end date"
                />
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Notes</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-muted-foreground">
                        No ledger entries in this period.
                      </TableCell>
                    </TableRow>
                  ) : (
                    entries.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="text-xs">{formatDate(entry.createdAt)}</TableCell>
                        <TableCell>
                          <Badge variant="outline">{entry.type}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {entry.notes || entry.referenceType || '-'}
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          <MoneyDisplay paisa={entry.amountPaisa} currency={shop.currency} />
                        </TableCell>
                        <TableCell className="text-right">
                          <MoneyDisplay paisa={entry.balanceAfterPaisa} currency={shop.currency} />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        {/* Messaging Opt-out Preferences */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BellOff className="h-4 w-4 text-muted-foreground" />
              <span>Notification Preferences</span>
            </CardTitle>
            <CardDescription>
              Control whether {shop.name} sends you automated receipts and due reminders.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant={customer.smsOptOut ? 'default' : 'outline'}
              size="sm"
              disabled={optOutMutation.isPending}
              onClick={() =>
                optOutMutation.mutate({ channel: 'SMS', optedOut: !customer.smsOptOut })
              }
            >
              {customer.smsOptOut ? 'Resume SMS Notifications' : 'Opt Out of SMS'}
            </Button>
            <Button
              type="button"
              variant={customer.whatsappOptOut ? 'default' : 'outline'}
              size="sm"
              disabled={optOutMutation.isPending}
              onClick={() =>
                optOutMutation.mutate({
                  channel: 'WHATSAPP',
                  optedOut: !customer.whatsappOptOut,
                })
              }
            >
              {customer.whatsappOptOut
                ? 'Resume WhatsApp Notifications'
                : 'Opt Out of WhatsApp'}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
