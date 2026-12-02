import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  PaymentMethod,
  PurchaseInvoiceStatus,
  calculatePurchaseInvoiceTotals,
  fromPaisa,
  toPaisa,
} from '@dokandesk/shared';
import { ArrowLeft, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, catalogApi, purchasingApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { ProductListItem } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface InvoiceLineDraft {
  productId: string;
  name: string;
  sku: string;
  unitCode: string;
  quantity: number;
  unitCost: string;
}

export function NewPurchaseInvoicePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { activeBranchId, branches } = useAuth();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [supplierId, setSupplierId] = useState(searchParams.get('supplierId') ?? '');
  const [branchId, setBranchId] = useState(activeBranchId || branches[0]?.id || '');
  const [invoiceNumber, setInvoiceNumber] = useState(
    `PINV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`,
  );
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState<PurchaseInvoiceStatus>(PurchaseInvoiceStatus.RECEIVED);
  const [discountAmount, setDiscountAmount] = useState('0');
  const [taxAmount, setTaxAmount] = useState('0');
  const [shippingAmount, setShippingAmount] = useState('0');
  const [paidAmount, setPaidAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<string>(PaymentMethod.CASH);
  const [notes, setNotes] = useState('');

  const [productSearch, setProductSearch] = useState('');
  const [lines, setLines] = useState<InvoiceLineDraft[]>([]);

  const suppliersQuery = useQuery({
    queryKey: ['purchasing', 'suppliers-active'],
    queryFn: () => purchasingApi.listSuppliers({ isActive: true, limit: 100 }),
  });

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
  });

  const productsQuery = useQuery({
    queryKey: ['catalog', 'products-purchase-picker', productSearch],
    queryFn: () =>
      catalogApi.listProducts({
        search: productSearch.trim() || undefined,
        isActive: true,
        page: 1,
        limit: 12,
      }),
  });

  useEffect(() => {
    if (!branchId && branchesQuery.data?.[0]?.id) {
      setBranchId(branchesQuery.data[0].id);
    }
  }, [branchId, branchesQuery.data]);

  const addProductLine = (product: ProductListItem) => {
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        return prev.map((l) =>
          l.productId === product.id ? { ...l, quantity: l.quantity + 1 } : l,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          sku: product.sku,
          unitCode: product.unit.code,
          quantity: 1,
          unitCost: String(fromPaisa(product.costPricePaisa)),
        },
      ];
    });
    setProductSearch('');
    searchInputRef.current?.focus();
  };

  const handleQuickAddEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const results = productsQuery.data?.products ?? [];
    if (results.length === 0) return;

    const term = productSearch.trim().toLowerCase();
    const exactMatch = results.find(
      (p) => p.barcode?.toLowerCase() === term || p.sku.toLowerCase() === term,
    );
    if (exactMatch) {
      addProductLine(exactMatch);
    } else if (results.length === 1) {
      addProductLine(results[0]);
    }
  };

  const totals = useMemo(() => {
    const parsedItems = lines.map((l) => ({
      quantity: Math.max(0, Number(l.quantity) || 0),
      unitCostPaisa: Math.max(0, toPaisa(Number(l.unitCost) || 0)),
    }));
    return calculatePurchaseInvoiceTotals({
      items: parsedItems,
      discountPaisa: Math.max(0, toPaisa(Number(discountAmount) || 0)),
      taxPaisa: Math.max(0, toPaisa(Number(taxAmount) || 0)),
      shippingCostPaisa: Math.max(0, toPaisa(Number(shippingAmount) || 0)),
    });
  }, [lines, discountAmount, taxAmount, shippingAmount]);

  const createMutation = useMutation({
    mutationFn: () => {
      if (!supplierId) throw new Error('Please select a supplier');
      if (!branchId) throw new Error('Please select a branch');
      if (!invoiceNumber.trim()) throw new Error('Invoice number is required');
      if (lines.length === 0) throw new Error('Add at least one product line');

      const items = lines.map((l) => ({
        productId: l.productId,
        quantity: Number(l.quantity),
        unitCostPaisa: toPaisa(Number(l.unitCost) || 0),
      }));

      if (items.some((i) => i.quantity <= 0)) {
        throw new Error('All line quantities must be greater than 0');
      }

      const paidPaisa = Math.max(0, toPaisa(Number(paidAmount) || 0));
      if (paidPaisa > totals.totalPaisa) {
        throw new Error('Paid amount cannot exceed invoice total');
      }

      return purchasingApi.createInvoice({
        supplierId,
        branchId,
        invoiceNumber: invoiceNumber.trim(),
        invoiceDate: new Date(invoiceDate),
        discountPaisa: Math.max(0, toPaisa(Number(discountAmount) || 0)),
        taxPaisa: Math.max(0, toPaisa(Number(taxAmount) || 0)),
        shippingCostPaisa: Math.max(0, toPaisa(Number(shippingAmount) || 0)),
        paidAmountPaisa: paidPaisa,
        paymentMethod: paidPaisa > 0 ? paymentMethod : undefined,
        status,
        notes: notes.trim() || undefined,
        items,
      });
    },
    onSuccess: (created) => {
      toast.success(`Purchase invoice ${created.invoice_number} recorded`);
      queryClient.invalidateQueries({ queryKey: ['purchasing'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
      navigate('/purchasing/invoices');
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to create purchase invoice'));
    },
  });

  const branchOptions = branchesQuery.data ?? branches;
  const searchResults = productsQuery.data?.products ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link to="/purchasing/invoices">
            <ArrowLeft className="h-4 w-4" />
            Purchase Invoices
          </Link>
        </Button>
      </div>

      <PageHeader
        title="New Purchase Invoice"
        description="Fast line entry for goods receipt. Updates branch stock, weighted-average cost, and supplier ledger."
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Header Fields */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Invoice Details</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Supplier *</Label>
                <Select value={supplierId} onValueChange={setSupplierId}>
                  <SelectTrigger aria-label="Supplier">
                    <SelectValue placeholder="Select supplier" />
                  </SelectTrigger>
                  <SelectContent>
                    {(suppliersQuery.data?.data ?? []).map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Receiving Branch *</Label>
                <Select value={branchId} onValueChange={setBranchId}>
                  <SelectTrigger aria-label="Receiving Branch">
                    <SelectValue placeholder="Select branch" />
                  </SelectTrigger>
                  <SelectContent>
                    {branchOptions.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name} ({b.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="pinv-num">Supplier Invoice # *</Label>
                <Input
                  id="pinv-num"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="pinv-date">Invoice Date</Label>
                <Input
                  id="pinv-date"
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label>Status</Label>
                <Select
                  value={status}
                  onValueChange={(val: PurchaseInvoiceStatus) => setStatus(val)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={PurchaseInvoiceStatus.RECEIVED}>
                      Received (Update Stock & Ledger)
                    </SelectItem>
                    <SelectItem value={PurchaseInvoiceStatus.PENDING}>
                      Pending (Draft / Not Received Yet)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          {/* Fast Product Line Entry */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Line Items (Fast Entry)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={searchInputRef}
                  placeholder="Scan barcode or search product by name / SKU (Enter to add)..."
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  onKeyDown={handleQuickAddEnter}
                  className="pl-9"
                />
              </div>

              {productSearch.trim().length > 0 && (
                <div className="max-h-56 overflow-y-auto rounded-md border bg-muted/30 divide-y">
                  {searchResults.length === 0 ? (
                    <div className="p-3 text-xs text-muted-foreground">No matching products.</div>
                  ) : (
                    searchResults.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => addProductLine(p)}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-muted"
                      >
                        <div>
                          <span className="font-medium">{p.name}</span>
                          <span className="ml-2 text-xs text-muted-foreground">{p.sku}</span>
                        </div>
                        <span className="flex items-center gap-2 text-xs font-medium">
                          Cost: <MoneyDisplay paisa={p.costPricePaisa} />
                          <Plus className="h-3.5 w-3.5 text-primary" />
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}

              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead className="w-28 text-right">Qty</TableHead>
                      <TableHead className="w-36 text-right">Unit Cost</TableHead>
                      <TableHead className="text-right">Line Total</TableHead>
                      <TableHead className="w-12" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lines.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                          Search or scan products above to add invoice lines.
                        </TableCell>
                      </TableRow>
                    ) : (
                      lines.map((line, index) => (
                        <TableRow key={line.productId}>
                          <TableCell>
                            <div className="font-medium">{line.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {line.sku} · {line.unitCode}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min="0.01"
                              step="1"
                              aria-label={`Quantity for ${line.name}`}
                              value={line.quantity}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l) =>
                                    l.productId === line.productId
                                      ? { ...l, quantity: Number(e.target.value) || 0 }
                                      : l,
                                  ),
                                )
                              }
                              className="h-8 text-right"
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label={`Unit cost for ${line.name}`}
                              value={line.unitCost}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((l) =>
                                    l.productId === line.productId
                                      ? { ...l, unitCost: e.target.value }
                                      : l,
                                  ),
                                )
                              }
                              className="h-8 text-right"
                            />
                          </TableCell>
                          <TableCell className="text-right font-medium">
                            <MoneyDisplay paisa={totals.lineTotals[index] ?? 0} />
                          </TableCell>
                          <TableCell>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() =>
                                setLines((prev) =>
                                  prev.filter((l) => l.productId !== line.productId),
                                )
                              }
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Summary & Settlement */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Summary & Payment</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Items Subtotal</span>
                <span className="font-medium">
                  <MoneyDisplay paisa={totals.itemsSubtotalPaisa} />
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="pinv-disc" className="text-xs">
                    Discount
                  </Label>
                  <Input
                    id="pinv-disc"
                    type="number"
                    min="0"
                    step="0.01"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pinv-tax" className="text-xs">
                    Tax
                  </Label>
                  <Input
                    id="pinv-tax"
                    type="number"
                    min="0"
                    step="0.01"
                    value={taxAmount}
                    onChange={(e) => setTaxAmount(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pinv-ship" className="text-xs">
                    Shipping
                  </Label>
                  <Input
                    id="pinv-ship"
                    type="number"
                    min="0"
                    step="0.01"
                    value={shippingAmount}
                    onChange={(e) => setShippingAmount(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex justify-between border-t pt-3 text-base font-bold">
                <span>Net Total</span>
                <MoneyDisplay paisa={totals.totalPaisa} />
              </div>

              <div className="space-y-2 border-t pt-3">
                <div className="flex items-center justify-between">
                  <Label htmlFor="pinv-paid">Paid Now</Label>
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-xs"
                    onClick={() => setPaidAmount(String(fromPaisa(totals.totalPaisa)))}
                  >
                    Pay Full
                  </Button>
                </div>
                <Input
                  id="pinv-paid"
                  type="number"
                  min="0"
                  step="0.01"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                />
              </div>

              {Number(paidAmount) > 0 && (
                <div className="space-y-2">
                  <Label>Payment Method</Label>
                  <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={PaymentMethod.CASH}>Cash</SelectItem>
                      <SelectItem value={PaymentMethod.BANK_TRANSFER}>Bank Transfer</SelectItem>
                      <SelectItem value={PaymentMethod.MOBILE_MONEY}>Mobile Money</SelectItem>
                      <SelectItem value={PaymentMethod.CHEQUE}>Cheque</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Remaining Payable</span>
                <span className="font-semibold text-amber-700">
                  <MoneyDisplay
                    paisa={Math.max(0, totals.totalPaisa - toPaisa(Number(paidAmount) || 0))}
                  />
                </span>
              </div>

              <div className="space-y-2">
                <Label htmlFor="pinv-notes">Notes</Label>
                <Textarea
                  id="pinv-notes"
                  rows={2}
                  placeholder="Optional delivery or batch notes..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              <Button
                type="button"
                className="w-full"
                disabled={createMutation.isPending || lines.length === 0}
                onClick={() => createMutation.mutate()}
              >
                {createMutation.isPending ? 'Saving Invoice...' : 'Save Purchase Invoice'}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
