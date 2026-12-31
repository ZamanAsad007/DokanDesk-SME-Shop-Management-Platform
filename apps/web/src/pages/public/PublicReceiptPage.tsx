import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Printer, Receipt, Star } from 'lucide-react';
import { toast } from 'sonner';
import { customerPortalApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate, formatDateTime } from '@/lib/utils';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export function PublicReceiptPage() {
  const { token = '' } = useParams<{ token: string }>();
  const queryClient = useQueryClient();

  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState('');

  const receiptQuery = useQuery({
    queryKey: ['public-receipt', token],
    queryFn: () => customerPortalApi.getPublicReceipt(token),
    enabled: Boolean(token),
    retry: false,
  });

  const feedbackMutation = useMutation({
    mutationFn: () =>
      customerPortalApi.submitReceiptFeedback(token, {
        rating,
        comment: comment.trim() || null,
      }),
    onSuccess: () => {
      toast.success('Thank you for your feedback!');
      queryClient.invalidateQueries({ queryKey: ['public-receipt', token] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Could not submit feedback'));
    },
  });

  if (receiptQuery.isLoading) {
    return (
      <div className="mx-auto max-w-2xl p-10 text-center text-muted-foreground">
        Loading digital receipt...
      </div>
    );
  }

  const data = receiptQuery.data;
  if (!data) {
    return (
      <div className="mx-auto max-w-xl p-10 text-center">
        <Receipt className="mx-auto h-10 w-10 text-muted-foreground" />
        <h1 className="mt-3 text-xl font-bold">Digital Receipt Unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This receipt link is invalid, expired, or has been revoked by the shop.
        </p>
      </div>
    );
  }

  const { shop, branch, invoice, link, feedback } = data;

  return (
    <div className="min-h-screen bg-muted/30 p-4 sm:p-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <Card>
          <CardHeader className="border-b">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <CardTitle className="text-xl">{shop.name}</CardTitle>
                <CardDescription>
                  {branch.name} ({branch.code})
                  {branch.address ? ` · ${branch.address}` : ''}
                  {branch.phone ? ` · Tel: ${branch.phone}` : ''}
                </CardDescription>
              </div>
              <div className="text-right">
                <div className="font-mono text-base font-bold">{invoice.invoiceNumber}</div>
                <div className="mt-1 flex items-center justify-end gap-2">
                  <Badge variant={invoice.status === 'VOIDED' ? 'destructive' : 'secondary'}>
                    {invoice.status}
                  </Badge>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="print:hidden"
                    onClick={() => window.print()}
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print
                  </Button>
                </div>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-5 pt-5">
            <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">Billed To</p>
                <p className="font-medium">{invoice.customerName}</p>
                {invoice.maskedCustomerPhone ? (
                  <p className="text-xs text-muted-foreground">{invoice.maskedCustomerPhone}</p>
                ) : null}
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Invoice Details</p>
                <p className="text-xs">Date: {formatDateTime(invoice.createdAt)}</p>
                <p className="text-xs text-muted-foreground">Cashier: {invoice.cashierName}</p>
              </div>
            </div>

            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoice.items.map((item, idx) => (
                    <TableRow key={idx}>
                      <TableCell>
                        <div className="font-medium">{item.productName}</div>
                        <div className="text-xs text-muted-foreground">SKU: {item.sku}</div>
                        {item.serialNumbers.length > 0 ? (
                          <div className="text-xs text-muted-foreground">
                            S/N: {item.serialNumbers.join(', ')}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right">{item.quantity}</TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={item.unitPricePaisa} currency={shop.currency} />
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        <MoneyDisplay paisa={item.totalPaisa} currency={shop.currency} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="space-y-1.5 rounded-lg border bg-muted/20 p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <MoneyDisplay paisa={invoice.subtotalPaisa} currency={shop.currency} />
              </div>
              {invoice.discountPaisa > 0 ? (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Discount</span>
                  <span>
                    -<MoneyDisplay paisa={invoice.discountPaisa} currency={shop.currency} />
                  </span>
                </div>
              ) : null}
              {invoice.vatPaisa > 0 ? (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">VAT</span>
                  <MoneyDisplay paisa={invoice.vatPaisa} currency={shop.currency} />
                </div>
              ) : null}
              {invoice.deliveryChargePaisa > 0 ? (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Delivery</span>
                  <MoneyDisplay paisa={invoice.deliveryChargePaisa} currency={shop.currency} />
                </div>
              ) : null}
              <div className="flex justify-between border-t pt-2 text-base font-bold">
                <span>Total</span>
                <MoneyDisplay paisa={invoice.totalPaisa} currency={shop.currency} />
              </div>

              <div className="border-t pt-2 space-y-1">
                {invoice.payments.map((p, idx) => (
                  <div key={idx} className="flex justify-between text-xs text-muted-foreground">
                    <span>
                      Paid ({p.method}
                      {p.referenceNumber ? ` · ${p.referenceNumber}` : ''})
                    </span>
                    <MoneyDisplay paisa={p.amountPaisa} currency={shop.currency} />
                  </div>
                ))}
                {invoice.changePaisa > 0 ? (
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Change</span>
                    <MoneyDisplay paisa={invoice.changePaisa} currency={shop.currency} />
                  </div>
                ) : null}
                {invoice.duePaisa > 0 ? (
                  <div className="flex justify-between text-xs font-semibold text-amber-700 dark:text-amber-400">
                    <span>Remaining Due</span>
                    <MoneyDisplay paisa={invoice.duePaisa} currency={shop.currency} />
                  </div>
                ) : null}
              </div>
            </div>

            <p className="text-center text-xs text-muted-foreground">
              Digital receipt valid until {formatDate(link.expiresAt)}
            </p>
          </CardContent>
        </Card>

        {invoice.status !== 'VOIDED' ? (
          <Card className="print:hidden">
            <CardHeader>
              <CardTitle className="text-base">Rate Your Experience</CardTitle>
              <CardDescription>
                Share your feedback with {shop.name} to help us improve our service.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {feedback ? (
                <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
                  <div className="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Feedback submitted ({feedback.rating}/5 stars)</span>
                  </div>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`h-4 w-4 ${
                          star <= feedback.rating
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-muted-foreground'
                        }`}
                      />
                    ))}
                  </div>
                  {feedback.comment ? (
                    <p className="text-sm text-muted-foreground">&ldquo;{feedback.comment}&rdquo;</p>
                  ) : null}
                </div>
              ) : (
                <form
                  className="space-y-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    feedbackMutation.mutate();
                  }}
                >
                  <div className="space-y-1.5">
                    <Label>Rating</Label>
                    <div className="flex items-center gap-2">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          aria-label={`Rate ${star} stars`}
                          onClick={() => setRating(star)}
                          className="rounded-md p-1 transition hover:scale-110"
                        >
                          <Star
                            className={`h-7 w-7 ${
                              star <= rating
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-muted-foreground'
                            }`}
                          />
                        </button>
                      ))}
                      <span className="ml-2 text-sm font-medium">{rating} / 5</span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="feedback-comment">Comment (optional)</Label>
                    <Textarea
                      id="feedback-comment"
                      rows={3}
                      maxLength={1000}
                      placeholder="How was the product quality and checkout speed?"
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                    />
                  </div>

                  <Button type="submit" disabled={feedbackMutation.isPending}>
                    {feedbackMutation.isPending ? 'Submitting...' : 'Submit Feedback'}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
