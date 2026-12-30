import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Minus, Plus, Search, ShoppingBag, Store, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { commerceApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { PublicCatalogProduct, PublicOrderSubmitted } from '@/lib/types';

interface CartLine {
  productId: string;
  variantId: string | null;
  name: string;
  sku: string;
  unitPricePaisa: number;
  vatRatePercent: number;
  quantity: number;
}

export function PublicCatalogPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [cart, setCart] = useState<CartLine[]>([]);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryArea, setDeliveryArea] = useState('');
  const [notes, setNotes] = useState('');
  const [websiteHoneypot, setWebsiteHoneypot] = useState('');
  const [submittedOrder, setSubmittedOrder] = useState<PublicOrderSubmitted | null>(null);

  const catalogQuery = useQuery({
    queryKey: ['public-catalog', slug, search, categoryId],
    queryFn: () =>
      commerceApi.getPublicCatalog(slug, {
        search: search.trim() || undefined,
        categoryId: categoryId || undefined,
        limit: 50,
      }),
    enabled: Boolean(slug),
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      commerceApi.submitPublicOrder(slug, {
        branchId: selectedBranchId || catalogQuery.data?.shop.branches[0]?.id || undefined,
        customerName,
        customerPhone,
        customerEmail: customerEmail.trim() || null,
        deliveryAddress,
        deliveryArea: deliveryArea.trim() || null,
        notes: notes.trim() || null,
        items: cart.map((c) => ({
          productId: c.productId,
          variantId: c.variantId,
          quantity: c.quantity,
        })),
        website: websiteHoneypot,
      }),
    onSuccess: (order) => {
      setSubmittedOrder(order);
      setCart([]);
      toast.success(`Order request ${order.orderNumber} submitted!`);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Could not submit order request'));
    },
  });

  const addToCart = (
    product: PublicCatalogProduct,
    variant?: PublicCatalogProduct['variants'][number],
  ) => {
    const keyVariantId = variant?.id ?? null;
    const unitPricePaisa = variant ? variant.sellingPricePaisa : product.sellingPricePaisa;
    const displayName = variant ? `${product.name} (${variant.name})` : product.name;
    const sku = variant ? variant.sku : product.sku;

    setCart((prev) => {
      const idx = prev.findIndex(
        (l) => l.productId === product.id && l.variantId === keyVariantId,
      );
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [
        ...prev,
        {
          productId: product.id,
          variantId: keyVariantId,
          name: displayName,
          sku,
          unitPricePaisa,
          vatRatePercent: product.vatRatePercent,
          quantity: 1,
        },
      ];
    });
  };

  const updateCartQty = (idx: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((item, i) => (i === idx ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0),
    );
  };

  const cartTotals = useMemo(() => {
    let subtotalPaisa = 0;
    let vatPaisa = 0;
    for (const line of cart) {
      const gross = Math.round(line.unitPricePaisa * line.quantity);
      const vat = Math.round((gross * line.vatRatePercent) / 100);
      subtotalPaisa += gross;
      vatPaisa += vat;
    }
    return { subtotalPaisa, vatPaisa, totalPaisa: subtotalPaisa + vatPaisa };
  }, [cart]);

  if (catalogQuery.isLoading) {
    return (
      <div className="mx-auto max-w-5xl p-10 text-center text-muted-foreground">
        Loading shop catalog...
      </div>
    );
  }

  const catalog = catalogQuery.data;
  if (!catalog) {
    return (
      <div className="mx-auto max-w-xl p-10 text-center">
        <h1 className="text-2xl font-bold">Shop Catalog Not Found</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Please check the catalog link or contact the shop directly.
        </p>
      </div>
    );
  }

  if (submittedOrder) {
    return (
      <div className="min-h-screen bg-muted/30 p-4 sm:p-8">
        <div className="mx-auto max-w-xl space-y-6">
          <Card>
            <CardHeader className="text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
              <CardTitle className="mt-2 text-2xl">Order Request Received!</CardTitle>
              <p className="text-sm text-muted-foreground">
                Thank you for ordering from <span className="font-medium">{submittedOrder.shopName}</span>.
                Our team will confirm your Cash-on-Delivery order shortly.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border bg-muted/40 p-4 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Order Number</span>
                  <span className="font-mono font-semibold">{submittedOrder.orderNumber}</span>
                </div>
                <div className="mt-1 flex justify-between">
                  <span className="text-muted-foreground">Status</span>
                  <Badge variant="secondary">{submittedOrder.status}</Badge>
                </div>
                <div className="mt-1 flex justify-between">
                  <span className="text-muted-foreground">Estimated Total (COD)</span>
                  <span className="font-semibold">
                    <MoneyDisplay paisa={submittedOrder.totalPaisa} currency={submittedOrder.currency} />
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                {submittedOrder.items.map((item, idx) => (
                  <div key={idx} className="flex justify-between text-sm">
                    <span>
                      {item.productName} × {item.quantity}
                    </span>
                    <MoneyDisplay paisa={item.totalPaisa} currency={submittedOrder.currency} />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-3 pt-2">
                <Button asChild className="flex-1">
                  <Link to={`/shop/track/${submittedOrder.publicToken}`}>Track Order Status</Link>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSubmittedOrder(null)}
                >
                  Continue Shopping
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted/30">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Store className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold">{catalog.shop.name}</h1>
              <p className="text-xs text-muted-foreground">
                Online Catalog · Cash on Delivery Order Request
              </p>
            </div>
          </div>
          <Badge variant="outline">
            <ShoppingBag className="mr-1 h-3.5 w-3.5" />
            {cart.reduce((s, c) => s + c.quantity, 0)} items selected
          </Badge>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-3">
        <section className="space-y-4 lg:col-span-2">
          <div className="flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search products by name or SKU..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>

          {catalog.categories.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={categoryId === '' ? 'default' : 'outline'}
                onClick={() => setCategoryId('')}
              >
                All Categories
              </Button>
              {catalog.categories.map((cat) => (
                <Button
                  key={cat.id}
                  type="button"
                  size="sm"
                  variant={categoryId === cat.id ? 'default' : 'outline'}
                  onClick={() => setCategoryId(cat.id)}
                >
                  {cat.name}
                </Button>
              ))}
            </div>
          ) : null}

          {catalog.items.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                No products matched your search.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {catalog.items.map((product) => (
                <Card key={product.id} className="flex flex-col justify-between">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <CardTitle className="text-base">{product.name}</CardTitle>
                        <p className="text-xs text-muted-foreground">
                          SKU: {product.sku}
                          {product.category ? ` · ${product.category.name}` : ''}
                        </p>
                      </div>
                      <Badge variant={product.inStock ? 'secondary' : 'outline'}>
                        {product.inStock ? `In Stock (${product.availableQty})` : 'Order on Request'}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {product.description ? (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {product.description}
                      </p>
                    ) : null}

                    {product.variants.length > 0 ? (
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-muted-foreground">Variants</p>
                        <div className="space-y-1.5">
                          {product.variants.map((variant) => (
                            <div
                              key={variant.id}
                              className="flex items-center justify-between rounded border px-2.5 py-1.5 text-xs"
                            >
                              <div>
                                <span className="font-medium">{variant.name}</span>
                                <span className="ml-2 text-muted-foreground">
                                  <MoneyDisplay
                                    paisa={variant.sellingPricePaisa}
                                    currency={catalog.shop.currency}
                                  />
                                </span>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => addToCart(product, variant)}
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Add
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between pt-1">
                        <div>
                          <div className="text-lg font-bold">
                            <MoneyDisplay
                              paisa={product.sellingPricePaisa}
                              currency={catalog.shop.currency}
                            />
                          </div>
                          {product.mrpPaisa && product.mrpPaisa > product.sellingPricePaisa ? (
                            <div className="text-xs text-muted-foreground line-through">
                              <MoneyDisplay
                                paisa={product.mrpPaisa}
                                currency={catalog.shop.currency}
                              />
                            </div>
                          ) : null}
                        </div>
                        <Button type="button" size="sm" onClick={() => addToCart(product)}>
                          <Plus className="h-4 w-4" />
                          Add to Order
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </section>

        <aside className="space-y-4">
          <Card className="sticky top-4">
            <CardHeader>
              <CardTitle className="text-lg">Order Request Form</CardTitle>
              <p className="text-xs text-muted-foreground">
                No online payment required — pay Cash on Delivery upon confirmation.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {cart.length === 0 ? (
                <div className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
                  Add products from the catalog to place an order request.
                </div>
              ) : (
                <div className="space-y-2 border-b pb-3">
                  {cart.map((line, idx) => (
                    <div
                      key={`${line.productId}-${line.variantId ?? 'base'}`}
                      className="flex items-center justify-between gap-2 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{line.name}</p>
                        <p className="text-xs text-muted-foreground">
                          <MoneyDisplay
                            paisa={line.unitPricePaisa}
                            currency={catalog.shop.currency}
                          />{' '}
                          × {line.quantity}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => updateCartQty(idx, -1)}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => updateCartQty(idx, 1)}
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive"
                          onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  ))}
                  <div className="space-y-1 pt-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Subtotal</span>
                      <MoneyDisplay
                        paisa={cartTotals.subtotalPaisa}
                        currency={catalog.shop.currency}
                      />
                    </div>
                    {cartTotals.vatPaisa > 0 ? (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Est. VAT</span>
                        <MoneyDisplay
                          paisa={cartTotals.vatPaisa}
                          currency={catalog.shop.currency}
                        />
                      </div>
                    ) : null}
                    <div className="flex justify-between text-sm font-bold">
                      <span>Estimated Total</span>
                      <MoneyDisplay
                        paisa={cartTotals.totalPaisa}
                        currency={catalog.shop.currency}
                      />
                    </div>
                  </div>
                </div>
              )}

              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitMutation.mutate();
                }}
              >
                {/* Honeypot anti-bot trap: hidden from real shoppers */}
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="order-website">Website</label>
                  <input
                    id="order-website"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={websiteHoneypot}
                    onChange={(e) => setWebsiteHoneypot(e.target.value)}
                  />
                </div>

                {catalog.shop.branches.length > 1 ? (
                  <div className="space-y-1">
                    <Label htmlFor="public-branch">Branch</Label>
                    <select
                      id="public-branch"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                      value={selectedBranchId || catalog.shop.branches[0]?.id || ''}
                      onChange={(e) => setSelectedBranchId(e.target.value)}
                    >
                      {catalog.shop.branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div className="space-y-1">
                  <Label htmlFor="pub-name">Your Name</Label>
                  <Input
                    id="pub-name"
                    required
                    placeholder="Full name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="pub-phone">Phone Number</Label>
                  <Input
                    id="pub-phone"
                    required
                    placeholder="01XXXXXXXXX"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="pub-email">Email (Optional)</Label>
                  <Input
                    id="pub-email"
                    type="email"
                    placeholder="you@example.com"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="pub-address">Delivery Address</Label>
                  <Textarea
                    id="pub-address"
                    required
                    rows={2}
                    placeholder="House, road, block, city..."
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="pub-area">Delivery Area / Thana (Optional)</Label>
                  <Input
                    id="pub-area"
                    placeholder="e.g. Mirpur, Dhaka"
                    value={deliveryArea}
                    onChange={(e) => setDeliveryArea(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="pub-notes">Order Notes (Optional)</Label>
                  <Input
                    id="pub-notes"
                    placeholder="Preferred delivery time..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={cart.length === 0 || submitMutation.isPending}
                >
                  {submitMutation.isPending ? 'Submitting...' : 'Submit Order Request (COD)'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </aside>
      </main>
    </div>
  );
}
