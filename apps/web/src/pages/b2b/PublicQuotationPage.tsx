import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { b2bApi } from '@/lib/endpoints';
import { formatDate } from '@/lib/utils';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export function PublicQuotationPage() {
  const { token = '' } = useParams<{ token: string }>();

  const quoteQuery = useQuery({
    queryKey: ['b2b', 'public-quote', token],
    queryFn: () => b2bApi.getPublicQuotation(token),
    enabled: Boolean(token),
  });

  if (quoteQuery.isLoading) {
    return (
      <div className="mx-auto max-w-4xl p-6 text-center text-muted-foreground">
        Loading quotation...
      </div>
    );
  }

  const quote = quoteQuery.data;
  if (!quote) {
    return (
      <div className="mx-auto max-w-xl p-10 text-center">
        <h1 className="text-xl font-bold">Quotation Not Found</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This quotation link may have been revoked or is invalid.
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted/30 p-4 sm:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between print:hidden">
          <div className="text-sm text-muted-foreground">Shared Quotation Document</div>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print
          </Button>
        </div>

        <Card>
          <CardHeader className="border-b">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <CardTitle className="text-2xl">{quote.tenant.name}</CardTitle>
                <p className="text-sm text-muted-foreground">
                  {quote.branch.name} ({quote.branch.code})
                </p>
                {quote.branch.address ? (
                  <p className="text-xs text-muted-foreground">{quote.branch.address}</p>
                ) : null}
              </div>
              <div className="text-right">
                <p className="text-lg font-bold">QUOTATION {quote.quoteNumber}</p>
                <Badge variant={quote.status === 'EXPIRED' ? 'destructive' : 'secondary'}>
                  {quote.status}
                </Badge>
                <p className="mt-1 text-xs text-muted-foreground">
                  Date: {formatDate(quote.createdAt)}
                </p>
                {quote.validUntil ? (
                  <p className="text-xs text-muted-foreground">
                    Valid Until: {formatDate(quote.validUntil)}
                  </p>
                ) : null}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-6 pt-6">
            <div className="flex flex-wrap justify-between gap-4 text-sm">
              <div>
                <p className="text-xs font-semibold uppercase text-muted-foreground">Prepared For</p>
                <p className="font-semibold">{quote.customerName}</p>
              </div>
              {quote.creditTermsDays && quote.creditTermsDays > 0 ? (
                <div className="text-right">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Payment Terms
                  </p>
                  <p className="font-medium">Net {quote.creditTermsDays} days</p>
                </div>
              ) : null}
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Unit Price</TableHead>
                  <TableHead className="text-right">VAT</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {quote.items.map((item, idx) => (
                  <TableRow key={idx}>
                    <TableCell>
                      <div className="font-medium">{item.productName}</div>
                      <div className="text-xs text-muted-foreground">{item.sku}</div>
                    </TableCell>
                    <TableCell className="text-right">{item.quantity}</TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={item.unitPricePaisa} />
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={item.vatPaisa} />
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      <MoneyDisplay paisa={item.totalPaisa} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <div className="ml-auto max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Subtotal</span>
                <MoneyDisplay paisa={quote.subtotalPaisa} />
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Discount</span>
                <span>
                  -<MoneyDisplay paisa={quote.discountPaisa} />
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">VAT</span>
                <MoneyDisplay paisa={quote.vatPaisa} />
              </div>
              <div className="flex justify-between border-t pt-2 text-base font-bold">
                <span>Grand Total</span>
                <MoneyDisplay paisa={quote.totalPaisa} />
              </div>
            </div>

            {quote.notes || quote.termsAndConditions ? (
              <div className="space-y-2 border-t pt-4 text-xs text-muted-foreground">
                {quote.notes ? <p>Notes: {quote.notes}</p> : null}
                {quote.termsAndConditions ? <p>Terms: {quote.termsAndConditions}</p> : null}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
