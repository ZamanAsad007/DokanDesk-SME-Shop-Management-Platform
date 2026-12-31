import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { ArrowLeft, Ban, Copy, Download, Link2, Printer, RotateCcw, Send } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { salesApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate, formatDateTime, triggerBlobDownload } from '@/lib/utils';
import { QrCodeSvg } from '@/components/shared/QrCodeSvg';
import { PageHeader } from '@/components/shared/page-header';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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

type RefundMethod = 'AUTO' | 'CASH' | 'CARD' | 'MOBILE_MONEY' | 'DUE_REVERSAL';

export function SaleDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canReturn = hasPermission(Permission.SALES_RETURN);
  const canVoid = hasPermission(Permission.SALES_VOID);

  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const [returnOpen, setReturnOpen] = useState(false);
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [returnSerials, setReturnSerials] = useState<Record<string, string[]>>({});
  const [returnReason, setReturnReason] = useState('');
  const [refundMethod, setRefundMethod] = useState<RefundMethod>('AUTO');

  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [managerPin, setManagerPin] = useState('');

  const [shareOpen, setShareOpen] = useState(false);
  const [generatedReceiptUrl, setGeneratedReceiptUrl] = useState('');
  const [sendChannel, setSendChannel] = useState<'SMS' | 'WHATSAPP'>('WHATSAPP');
  const [sendPhone, setSendPhone] = useState('');

  const saleQuery = useQuery({
    queryKey: ['sales', 'detail', id],
    queryFn: () => salesApi.getSale(id),
    enabled: Boolean(id),
  });

  const receiptLinksQuery = useQuery({
    queryKey: ['sales', 'receipt-links', id],
    queryFn: () => salesApi.listDigitalReceiptLinks(id),
    enabled: shareOpen && Boolean(id),
  });

  const createLinkMutation = useMutation({
    mutationFn: () => salesApi.createDigitalReceiptLink(id, 30),
    onSuccess: (created) => {
      if (created.url) setGeneratedReceiptUrl(created.url);
      toast.success('Signed digital receipt link generated');
      queryClient.invalidateQueries({ queryKey: ['sales', 'receipt-links', id] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create digital receipt link')),
  });

  const revokeLinkMutation = useMutation({
    mutationFn: (linkId: string) => salesApi.revokeDigitalReceiptLink(id, linkId),
    onSuccess: () => {
      setGeneratedReceiptUrl('');
      toast.success('Digital receipt link revoked');
      queryClient.invalidateQueries({ queryKey: ['sales', 'receipt-links', id] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to revoke link')),
  });

  const sendReceiptMutation = useMutation({
    mutationFn: () =>
      salesApi.sendDigitalReceipt(id, {
        channel: sendChannel,
        recipientPhone: sendPhone.trim() || undefined,
      }),
    onSuccess: (res) => {
      if (res.receiptUrl) setGeneratedReceiptUrl(res.receiptUrl);
      if (res.skipped) {
        toast.warning(`Skipped (${res.reason}): customer opted out of ${sendChannel}`);
      } else {
        toast.success(`Digital receipt sent via ${sendChannel}`);
      }
      queryClient.invalidateQueries({ queryKey: ['sales', 'receipt-links', id] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to send digital receipt')),
  });

  const receiptQuery = useQuery({
    queryKey: ['sales', 'receipt-html', id],
    queryFn: () => salesApi.getReceiptHtml(id),
    enabled: receiptOpen && Boolean(id),
  });

  const returnMutation = useMutation({
    mutationFn: () => {
      if (!saleQuery.data) throw new Error('Sale not loaded');
      const items = saleQuery.data.items
        .map((item) => {
          const selectedSerials = returnSerials[item.id] ?? [];
          const hasSerials = Array.isArray(item.serial_numbers) && item.serial_numbers.length > 0;
          const quantity = hasSerials
            ? selectedSerials.length
            : Number(returnQuantities[item.id] || 0);
          return {
            saleItemId: item.id,
            quantity,
            ...(hasSerials && selectedSerials.length > 0
              ? { serialNumbers: selectedSerials }
              : {}),
          };
        })
        .filter((i) => i.quantity > 0);

      if (items.length === 0) {
        throw new Error('Select at least one item quantity to return');
      }
      if (!returnReason.trim()) {
        throw new Error('Return reason is required');
      }

      return salesApi.createReturn(id, {
        items,
        reason: returnReason.trim(),
        refundMethod,
      });
    },
    onSuccess: (ret) => {
      toast.success(`Sale return ${ret.return_number} processed`);
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      setReturnOpen(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to process return'));
    },
  });

  const voidMutation = useMutation({
    mutationFn: () => {
      if (!voidReason.trim()) throw new Error('Void reason is required');
      if (managerPin.trim().length < 4) throw new Error('Manager PIN (4+ characters) is required');
      return salesApi.voidSale(id, {
        reason: voidReason.trim(),
        managerPin: managerPin.trim(),
      });
    },
    onSuccess: () => {
      toast.success('Sale invoice voided');
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      setVoidOpen(false);
      setVoidReason('');
      setManagerPin('');
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to void sale'));
    },
  });

  const handleDownloadPdf = async () => {
    if (!saleQuery.data) return;
    setDownloadingPdf(true);
    try {
      const { blob, filename } = await salesApi.downloadInvoicePdf(id);
      const resolved = filename || `invoice-${saleQuery.data.invoice_number}.pdf`;
      triggerBlobDownload(blob, resolved);
      toast.success(`Downloaded ${resolved}`);
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to download A4 invoice PDF'));
    } finally {
      setDownloadingPdf(false);
    }
  };

  const openReturnDialog = () => {
    if (!saleQuery.data) return;
    const init: Record<string, number> = {};
    const initSerials: Record<string, string[]> = {};
    saleQuery.data.items.forEach((item) => {
      init[item.id] = 0;
      initSerials[item.id] = [];
    });
    setReturnQuantities(init);
    setReturnSerials(initSerials);
    setReturnReason('');
    setRefundMethod('AUTO');
    setReturnOpen(true);
  };

  if (saleQuery.isLoading) {
    return <TableSkeleton rows={5} columns={5} />;
  }

  const sale = saleQuery.data;
  if (!sale) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/sales">
            <ArrowLeft className="h-4 w-4" />
            Back to Sales History
          </Link>
        </Button>
        <div className="rounded-lg border bg-card p-8 text-center text-muted-foreground">
          Sale invoice not found.
        </div>
      </div>
    );
  }

  const hasReturnableItems = sale.items.some((i) => i.quantity - i.returned_quantity > 1e-6);
  const canProcessReturn = canReturn && sale.status !== 'VOIDED' && hasReturnableItems;
  const canProcessVoid =
    canVoid && sale.status === 'COMPLETED' && (sale.returns?.length ?? 0) === 0;

  const estimatedReturnTotal = sale.items.reduce((sum, item) => {
    const qty = Number(returnQuantities[item.id] || 0);
    if (qty <= 0 || item.quantity <= 0) return sum;
    return sum + Math.round((item.total_paisa * qty) / item.quantity);
  }, 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link to="/sales">
            <ArrowLeft className="h-4 w-4" />
            Sales History
          </Link>
        </Button>
      </div>

      <PageHeader
        title={`Invoice ${sale.invoice_number}`}
        description={`${sale.branch.name} · Cashier: ${sale.cashier.name} · ${formatDateTime(sale.created_at)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSendPhone(sale.customer?.phone ?? '');
                setShareOpen(true);
              }}
            >
              <Link2 className="h-4 w-4" />
              Digital Receipt &amp; Send
            </Button>
            <Button variant="outline" size="sm" onClick={() => setReceiptOpen(true)}>
              <Printer className="h-4 w-4" />
              80mm Receipt
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={downloadingPdf}
              onClick={handleDownloadPdf}
            >
              <Download className="h-4 w-4" />
              {downloadingPdf ? 'Downloading...' : 'A4 PDF'}
            </Button>
            {canProcessReturn && (
              <Button variant="outline" size="sm" onClick={openReturnDialog}>
                <RotateCcw className="h-4 w-4" />
                Return Items
              </Button>
            )}
            {canProcessVoid && (
              <Button variant="destructive" size="sm" onClick={() => setVoidOpen(true)}>
                <Ban className="h-4 w-4" />
                Void Invoice
              </Button>
            )}
          </div>
        }
      />

      {/* Status & Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Status</CardTitle>
          </CardHeader>
          <CardContent>
            <Badge
              variant={
                sale.status === 'COMPLETED'
                  ? 'success'
                  : sale.status === 'VOIDED'
                    ? 'destructive'
                    : 'warning'
              }
            >
              {sale.status}
            </Badge>
            {sale.void_reason && (
              <p className="mt-1 text-xs text-destructive">Reason: {sale.void_reason}</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Customer</CardTitle>
          </CardHeader>
          <CardContent className="text-sm font-medium">
            {sale.customer ? (
              <Link to={`/customers/${sale.customer.id}`} className="text-primary hover:underline">
                {sale.customer.name}
              </Link>
            ) : (
              'Walk-in Customer'
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Total</CardTitle>
          </CardHeader>
          <CardContent className="text-xl font-bold">
            <MoneyDisplay paisa={sale.total_paisa} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Paid</CardTitle>
          </CardHeader>
          <CardContent className="text-xl font-semibold text-emerald-700">
            <MoneyDisplay paisa={sale.paid_paisa} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Due</CardTitle>
          </CardHeader>
          <CardContent
            className={`text-xl font-semibold ${sale.due_paisa > 0 ? 'text-amber-700' : ''}`}
          >
            <MoneyDisplay paisa={sale.due_paisa} />
          </CardContent>
        </Card>
      </div>

      {/* Line Items */}
      <div className="rounded-lg border bg-card">
        <div className="border-b px-4 py-3 font-medium">Invoice Items</div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Returned</TableHead>
              <TableHead className="text-right">Unit Price</TableHead>
              <TableHead className="text-right">Discount</TableHead>
              <TableHead className="text-right">VAT</TableHead>
              <TableHead className="text-right">Line Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sale.items.map((item) => (
              <TableRow key={item.id}>
                <TableCell>
                  <div className="font-medium">{item.product_name}</div>
                  <div className="text-xs text-muted-foreground">{item.sku}</div>
                  {item.serial_numbers && item.serial_numbers.length > 0 ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {item.serial_numbers.map((sn) => (
                        <Badge key={sn} variant="outline" className="font-mono text-[10px]">
                          S/N: {sn}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </TableCell>
                <TableCell className="text-right tabular-nums">{item.quantity}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {item.returned_quantity > 0 ? (
                    <Badge variant="secondary">{item.returned_quantity}</Badge>
                  ) : (
                    0
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <MoneyDisplay paisa={item.unit_price_paisa} />
                </TableCell>
                <TableCell className="text-right">
                  <MoneyDisplay paisa={item.discount_paisa} />
                </TableCell>
                <TableCell className="text-right">
                  <MoneyDisplay paisa={item.vat_paisa} />
                </TableCell>
                <TableCell className="text-right font-semibold">
                  <MoneyDisplay paisa={item.total_paisa} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Payments & Totals Breakdown */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Payments</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {sale.payments.map((p) => (
              <div key={p.id} className="flex items-center justify-between border-b pb-2 last:border-0">
                <div>
                  <Badge variant="outline">{p.method}</Badge>
                  {p.reference_number && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      Ref: {p.reference_number}
                    </span>
                  )}
                </div>
                <span className="font-semibold">
                  <MoneyDisplay paisa={p.amount_paisa} />
                </span>
              </div>
            ))}
            {sale.change_paisa > 0 && (
              <div className="flex justify-between pt-2 text-muted-foreground">
                <span>Change Given</span>
                <MoneyDisplay paisa={sale.change_paisa} />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Totals</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <MoneyDisplay paisa={sale.subtotal_paisa} />
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total Discount</span>
              <MoneyDisplay paisa={sale.discount_paisa} />
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">VAT</span>
              <MoneyDisplay paisa={sale.vat_paisa} />
            </div>
            <div className="flex justify-between border-t pt-2 font-bold">
              <span>Grand Total</span>
              <MoneyDisplay paisa={sale.total_paisa} />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Returns History */}
      {sale.returns && sale.returns.length > 0 && (
        <div className="rounded-lg border bg-card">
          <div className="border-b px-4 py-3 font-medium">Returns History</div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Return #</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Method</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead className="text-right">Due Reversed</TableHead>
                <TableHead className="text-right">Cash Refund</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sale.returns.map((ret) => (
                <TableRow key={ret.id}>
                  <TableCell className="font-medium">{ret.return_number}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatDateTime(ret.created_at)}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{ret.refund_method}</Badge>
                  </TableCell>
                  <TableCell className="text-sm">{ret.reason}</TableCell>
                  <TableCell className="text-right">
                    <MoneyDisplay paisa={ret.due_reversed_paisa} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyDisplay paisa={ret.cash_refund_paisa} />
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <MoneyDisplay paisa={ret.total_paisa} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* 80mm Receipt Dialog */}
      <Dialog open={receiptOpen} onOpenChange={setReceiptOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>80mm Thermal Receipt · {sale.invoice_number}</DialogTitle>
          </DialogHeader>
          <div className="flex justify-center rounded border bg-muted/40 p-3">
            {receiptQuery.isLoading ? (
              <p className="py-12 text-sm text-muted-foreground">Loading receipt...</p>
            ) : (
              <iframe
                title={`Thermal Receipt ${sale.invoice_number}`}
                srcDoc={receiptQuery.data ?? ''}
                className="h-80 w-[84mm] rounded border bg-white"
              />
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={!receiptQuery.data}
              onClick={() => {
                if (!receiptQuery.data) return;
                const popup = window.open('', '_blank', 'width=380,height=640');
                if (popup) {
                  popup.document.write(receiptQuery.data);
                  popup.document.close();
                  popup.focus();
                  popup.print();
                }
              }}
            >
              <Printer className="h-4 w-4" />
              Print
            </Button>
            <Button type="button" onClick={() => setReceiptOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Process Sale Return Dialog */}
      <Dialog open={returnOpen} onOpenChange={setReturnOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Process Sale Return · {sale.invoice_number}</DialogTitle>
            <DialogDescription>
              Returned stock is restored to inventory and customer due/payment is reversed.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Returnable</TableHead>
                    <TableHead className="w-28 text-right">Return Qty</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sale.items.map((item) => {
                    const remaining = Math.max(0, item.quantity - item.returned_quantity);
                    const hasSerials =
                      Array.isArray(item.serial_numbers) && item.serial_numbers.length > 0;
                    const alreadyReturnedSet = new Set(
                      (sale.returns ?? [])
                        .flatMap((r) => r.items ?? [])
                        .filter((ri) => ri.sale_item_id === item.id)
                        .flatMap((ri) => ri.serial_numbers ?? []),
                    );
                    const returnableSerials = (item.serial_numbers ?? []).filter(
                      (sn) => !alreadyReturnedSet.has(sn),
                    );
                    const checkedSerials = returnSerials[item.id] ?? [];

                    return (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="font-medium">{item.product_name}</div>
                          <div className="text-xs text-muted-foreground">
                            Unit: <MoneyDisplay paisa={item.unit_price_paisa} />
                          </div>
                          {hasSerials ? (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {returnableSerials.map((sn) => {
                                const selected = checkedSerials.includes(sn);
                                return (
                                  <button
                                    key={sn}
                                    type="button"
                                    onClick={() => {
                                      const next = selected
                                        ? checkedSerials.filter((s) => s !== sn)
                                        : [...checkedSerials, sn];
                                      setReturnSerials((prev) => ({ ...prev, [item.id]: next }));
                                      setReturnQuantities((prev) => ({
                                        ...prev,
                                        [item.id]: next.length,
                                      }));
                                    }}
                                    className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${
                                      selected
                                        ? 'border-primary bg-primary text-primary-foreground'
                                        : 'bg-background hover:bg-muted'
                                    }`}
                                  >
                                    {sn}
                                  </button>
                                );
                              })}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{remaining}</TableCell>
                        <TableCell className="text-right">
                          <Input
                            type="number"
                            min={0}
                            max={remaining}
                            step="1"
                            disabled={remaining <= 0 || hasSerials}
                            aria-label={`Return quantity for ${item.product_name}`}
                            value={hasSerials ? checkedSerials.length : (returnQuantities[item.id] ?? 0)}
                            onChange={(e) =>
                              setReturnQuantities((prev) => ({
                                ...prev,
                                [item.id]: Math.max(
                                  0,
                                  Math.min(remaining, Number(e.target.value) || 0),
                                ),
                              }))
                            }
                            className="h-8 text-right"
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Refund Method</Label>
                <Select
                  value={refundMethod}
                  onValueChange={(v: RefundMethod) => setRefundMethod(v)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AUTO">Auto (Due Reversal First, then Cash)</SelectItem>
                    <SelectItem value="CASH">Cash Refund</SelectItem>
                    <SelectItem value="CARD">Card Refund</SelectItem>
                    <SelectItem value="MOBILE_MONEY">Mobile Money Refund</SelectItem>
                    <SelectItem value="DUE_REVERSAL">Due Reversal Only</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col justify-center rounded-md border bg-muted/40 px-3 py-2">
                <span className="text-xs text-muted-foreground">Estimated Refund Total</span>
                <span className="text-base font-bold">
                  <MoneyDisplay paisa={estimatedReturnTotal} />
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="sale-ret-reason">Return Reason *</Label>
              <Textarea
                id="sale-ret-reason"
                rows={2}
                placeholder="Defective item, customer changed mind..."
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setReturnOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={returnMutation.isPending || estimatedReturnTotal <= 0}
              onClick={() => returnMutation.mutate()}
            >
              {returnMutation.isPending ? 'Processing...' : 'Confirm Return'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Void Sale Dialog */}
      <Dialog open={voidOpen} onOpenChange={setVoidOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">
              Void Invoice · {sale.invoice_number}
            </DialogTitle>
            <DialogDescription>
              Voiding restores all sold stock and reverses any customer due. Manager PIN approval is
              required.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="void-reason">Void Reason *</Label>
              <Textarea
                id="void-reason"
                rows={2}
                placeholder="Duplicate entry, wrong customer, cancelled order..."
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="void-pin">Manager PIN *</Label>
              <Input
                id="void-pin"
                type="password"
                autoComplete="off"
                placeholder="Enter Manager / Owner PIN"
                value={managerPin}
                onChange={(e) => setManagerPin(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setVoidOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={voidMutation.isPending}
              onClick={() => voidMutation.mutate()}
            >
              {voidMutation.isPending ? 'Voiding...' : 'Approve & Void'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Digital Receipt Link & Messaging Dialog */}
      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Digital Receipt Link &amp; Messaging</DialogTitle>
            <DialogDescription>
              Generate a signed, expiring, revocable public receipt link or send it via SMS /
              WhatsApp.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                size="sm"
                disabled={createLinkMutation.isPending}
                onClick={() => createLinkMutation.mutate()}
              >
                <Link2 className="h-3.5 w-3.5" />
                {createLinkMutation.isPending ? 'Generating...' : 'Generate New Link (30d)'}
              </Button>
            </div>

            {generatedReceiptUrl ? (
              <div className="flex flex-col items-center gap-3 rounded-lg border bg-muted/20 p-4">
                <QrCodeSvg value={generatedReceiptUrl} size={150} showDownload={false} />
                <div className="flex w-full items-center gap-2">
                  <Input readOnly value={generatedReceiptUrl} className="font-mono text-xs" />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await navigator.clipboard.writeText(generatedReceiptUrl);
                      toast.success('Digital receipt link copied');
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="space-y-2 rounded-lg border p-3">
              <Label className="text-xs font-semibold uppercase text-muted-foreground">
                Send via Mock Messaging Provider
              </Label>
              <div className="grid gap-2 sm:grid-cols-3">
                <Select
                  value={sendChannel}
                  onValueChange={(v) => setSendChannel(v as 'SMS' | 'WHATSAPP')}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                    <SelectItem value="SMS">SMS</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  placeholder="Phone (e.g. +88017...)"
                  value={sendPhone}
                  onChange={(e) => setSendPhone(e.target.value)}
                  className="sm:col-span-2"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={sendReceiptMutation.isPending}
                onClick={() => sendReceiptMutation.mutate()}
              >
                <Send className="h-3.5 w-3.5" />
                {sendReceiptMutation.isPending ? 'Sending...' : `Send via ${sendChannel}`}
              </Button>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold uppercase text-muted-foreground">
                Issued Receipt Links
              </Label>
              {(receiptLinksQuery.data ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">No links issued yet.</p>
              ) : (
                <div className="max-h-44 space-y-1.5 overflow-y-auto">
                  {(receiptLinksQuery.data ?? []).map((link) => (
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
                      {link.isActive ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-destructive"
                          disabled={revokeLinkMutation.isPending}
                          onClick={() => revokeLinkMutation.mutate(link.id)}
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
