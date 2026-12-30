import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Package, Truck } from 'lucide-react';
import { commerceApi } from '@/lib/endpoints';
import { formatDate } from '@/lib/utils';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function PublicOrderTrackPage() {
  const { token = '' } = useParams<{ token: string }>();

  const query = useQuery({
    queryKey: ['public-order-status', token],
    queryFn: () => commerceApi.getPublicOrderStatus(token),
    enabled: Boolean(token),
  });

  if (query.isLoading) {
    return (
      <div className="mx-auto max-w-2xl p-10 text-center text-muted-foreground">
        Loading order status...
      </div>
    );
  }

  const order = query.data;
  if (!order) {
    return (
      <div className="mx-auto max-w-xl p-10 text-center">
        <h1 className="text-xl font-bold">Order Not Found</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This order tracking link is invalid or unavailable.
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted/30 p-4 sm:p-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <Card>
          <CardHeader className="border-b">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <CardTitle className="text-xl">{order.shop.name}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Branch: {order.branch.name} · Placed {formatDate(order.createdAt)}
                </p>
              </div>
              <div className="text-right">
                <div className="font-mono text-base font-bold">{order.orderNumber}</div>
                <Badge variant="secondary">{order.status}</Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5 pt-6">
            <div className="grid gap-3 rounded-lg border bg-muted/30 p-4 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">Recipient</p>
                <p className="font-medium">{order.customerName}</p>
                <p className="text-xs text-muted-foreground">{order.maskedPhone}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Payment Mode</p>
                <p className="font-medium">{order.isCod ? 'Cash on Delivery (COD)' : 'Prepaid'}</p>
              </div>
            </div>

            {order.shipment ? (
              <div className="rounded-lg border p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-medium">
                    <Truck className="h-4 w-4 text-primary" />
                    <span>Courier Shipment ({order.shipment.providerCode})</span>
                  </div>
                  <Badge>{order.shipment.status}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Tracking Code: <span className="font-mono">{order.shipment.trackingCode}</span>
                </p>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                <Package className="h-4 w-4" />
                <span>Shipment has not been dispatched yet.</span>
              </div>
            )}

            <div className="space-y-2 border-t pt-4">
              {order.items.map((item, idx) => (
                <div key={idx} className="flex justify-between text-sm">
                  <span>
                    {item.productName} × {item.quantity}
                  </span>
                  <MoneyDisplay paisa={item.totalPaisa} currency={order.shop.currency} />
                </div>
              ))}
              <div className="flex justify-between border-t pt-2 font-bold">
                <span>Total</span>
                <MoneyDisplay paisa={order.totalPaisa} currency={order.shop.currency} />
              </div>
            </div>

            <Button asChild variant="outline" size="sm">
              <Link to={`/shop/${order.shop.slug}`}>Back to Shop Catalog</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
