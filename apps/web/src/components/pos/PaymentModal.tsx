import { useEffect, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  Permission,
  SalePaymentMethod,
  fromPaisa,
  type SaleCalculationResult,
} from '@dokandesk/shared';
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  CreditCard,
  Plus,
  ShieldAlert,
  Smartphone,
  Trash2,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { ApiError, formatApiError } from '@/lib/api-client';
import { salesApi } from '@/lib/endpoints';
import type { Customer, SaleDetail } from '@/lib/types';
import {
  discountConfigToDtoFields,
  evaluatePosPayments,
  toCheckoutItems,
  type PosCartItem,
  type PosDiscountConfig,
  type PosPaymentRow,
} from '@/features/pos/pos-cart';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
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

interface PaymentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: string;
  shiftId: string | null;
  customer: Customer | null;
  onOpenCustomerPicker: () => void;
  onOpenShiftModal: () => void;
  items: PosCartItem[];
  orderDiscount: PosDiscountConfig;
  totals: SaleCalculationResult | null;
  cashierMaxDiscountPercent?: number;
  idempotencyKey: string;
  onSaleSuccess: (sale: SaleDetail) => void;
}

const PAYMENT_METHOD_OPTIONS: Array<{
  value: SalePaymentMethod;
  label: string;
  icon: typeof Banknote;
}> = [
  { value: SalePaymentMethod.CASH, label: 'Cash', icon: Banknote },
  { value: SalePaymentMethod.CARD, label: 'Card', icon: CreditCard },
  { value: SalePaymentMethod.MOBILE_MONEY, label: 'bKash / Mobile', icon: Smartphone },
  { value: SalePaymentMethod.BANK_TRANSFER, label: 'Bank', icon: Building2 },
  { value: SalePaymentMethod.DUE, label: 'Due (Baki)', icon: Wallet },
];

function createRowId(): string {
  return `pay-${Math.random().toString(36).slice(2, 9)}`;
}

function formatPaisaForInput(paisa: number): string {
  return fromPaisa(Math.max(0, paisa)).toFixed(2);
}

export function PaymentModal({
  open,
  onOpenChange,
  branchId,
  shiftId,
  customer,
  onOpenCustomerPicker,
  onOpenShiftModal,
  items,
  orderDiscount,
  totals,
  cashierMaxDiscountPercent,
  idempotencyKey,
  onSaleSuccess,
}: PaymentModalProps) {
  const { hasPermission } = useAuth();
  const canOverrideDiscount = hasPermission(Permission.SALES_DISCOUNT_OVERRIDE);
  const totalPaisa = totals?.totalPaisa ?? 0;

  const [paymentRows, setPaymentRows] = useState<PosPaymentRow[]>([]);
  const [tenderedCashInput, setTenderedCashInput] = useState('');
  const [notes, setNotes] = useState('');
  const [managerPin, setManagerPin] = useState('');
  const [pinRequiredByServer, setPinRequiredByServer] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [needsShiftOpen, setNeedsShiftOpen] = useState(false);

  // Initialize single full-cash payment row whenever modal opens for a checkout attempt
  useEffect(() => {
    if (open) {
      const formattedTotal = formatPaisaForInput(totalPaisa);
      setPaymentRows([
        {
          id: createRowId(),
          method: SalePaymentMethod.CASH,
          amountInput: formattedTotal,
          referenceNumber: '',
        },
      ]);
      setTenderedCashInput(formattedTotal);
      setNotes('');
      setManagerPin('');
      setPinRequiredByServer(false);
      setCheckoutError(null);
      setNeedsShiftOpen(false);
    }
  }, [open, totalPaisa]);

  const evaluation = useMemo(
    () =>
      evaluatePosPayments({
        totalPaisa,
        rows: paymentRows,
        tenderedCashInput,
        customerCurrentDuePaisa: customer?.current_due_paisa,
        customerCreditLimitPaisa: customer?.credit_limit_paisa,
      }),
    [totalPaisa, paymentRows, tenderedCashInput, customer],
  );

  const needsManagerPin =
    !canOverrideDiscount &&
    (pinRequiredByServer ||
      (cashierMaxDiscountPercent !== undefined &&
        (totals?.effectiveManualDiscountPercent ?? totals?.effectiveDiscountPercent ?? 0) >
          cashierMaxDiscountPercent));

  const missingCustomerForDue = evaluation.dueTotalPaisa > 0 && !customer;
  const creditLimitExceeded =
    evaluation.dueTotalPaisa > 0 &&
    evaluation.creditLimitCheck !== null &&
    !evaluation.creditLimitCheck.allowed;

  const checkoutMutation = useMutation({
    mutationFn: () => {
      const orderDisc = discountConfigToDtoFields(orderDiscount);
      return salesApi.checkout(
        {
          branchId,
          customerId: customer?.id ?? null,
          shiftId: shiftId ?? null,
          idempotencyKey,
          items: toCheckoutItems(items),
          ...(orderDisc.discountPaisa !== undefined
            ? { orderDiscountPaisa: orderDisc.discountPaisa }
            : {}),
          ...(orderDisc.discountPercent !== undefined
            ? { orderDiscountPercent: orderDisc.discountPercent }
            : {}),
          payments: evaluation.payments,
          ...(evaluation.tenderedCashPaisa !== undefined
            ? { tenderedCashPaisa: evaluation.tenderedCashPaisa }
            : {}),
          ...(managerPin.trim() ? { managerPin: managerPin.trim() } : {}),
          notes: notes.trim() || null,
        },
        idempotencyKey,
      );
    },
    onSuccess: (sale) => {
      toast.success(`Sale ${sale.invoice_number} completed`);
      onSaleSuccess(sale);
    },
    onError: (err) => {
      const message = formatApiError(err, 'Checkout failed');
      setCheckoutError(message);

      if (err instanceof ApiError) {
        if (err.status === 403 && message.toLowerCase().includes('manager pin')) {
          setPinRequiredByServer(true);
        }
        if (err.code === 'SHIFT_NOT_OPEN') {
          setNeedsShiftOpen(true);
        }
      }
      toast.error(message);
    },
  });

  const applySingleMethod = (method: SalePaymentMethod) => {
    const formattedTotal = formatPaisaForInput(totalPaisa);
    setPaymentRows([
      {
        id: createRowId(),
        method,
        amountInput: formattedTotal,
        referenceNumber: '',
      },
    ]);
    if (method === SalePaymentMethod.CASH) {
      setTenderedCashInput(formattedTotal);
    } else {
      setTenderedCashInput('');
    }
    setCheckoutError(null);
  };

  const addSplitRow = () => {
    const defaultMethod = paymentRows.some((r) => r.method === SalePaymentMethod.CASH)
      ? SalePaymentMethod.MOBILE_MONEY
      : SalePaymentMethod.CASH;
    setPaymentRows((prev) => [
      ...prev,
      {
        id: createRowId(),
        method: defaultMethod,
        amountInput: evaluation.remainingPaisa > 0 ? formatPaisaForInput(evaluation.remainingPaisa) : '0.00',
        referenceNumber: '',
      },
    ]);
  };

  const updateRow = (id: string, patch: Partial<PosPaymentRow>) => {
    setPaymentRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    setCheckoutError(null);
  };

  const removeRow = (id: string) => {
    setPaymentRows((prev) => (prev.length > 1 ? prev.filter((row) => row.id !== id) : prev));
  };

  const fillRemainingOnRow = (id: string) => {
    setPaymentRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const currentRowPaisa = evaluatePosPayments({
          totalPaisa,
          rows: [row],
          tenderedCashInput: '',
        }).sumPaisa;
        const target = Math.max(0, currentRowPaisa + evaluation.remainingPaisa - evaluation.excessPaisa);
        return { ...row, amountInput: formatPaisaForInput(target) };
      }),
    );
  };

  const canSubmit =
    !checkoutMutation.isPending &&
    items.length > 0 &&
    evaluation.isExactMatch &&
    !missingCustomerForDue &&
    !creditLimitExceeded &&
    !(evaluation.tenderedCashPaisa !== undefined && evaluation.tenderedCashPaisa < evaluation.cashTotalPaisa) &&
    !(needsManagerPin && managerPin.trim().length < 4);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setCheckoutError(null);
    checkoutMutation.mutate();
  };

  const cashMismatch =
    evaluation.cashTotalPaisa > 0 &&
    evaluation.tenderedCashPaisa !== undefined &&
    evaluation.tenderedCashPaisa < evaluation.cashTotalPaisa;

  return (
    <Dialog open={open} onOpenChange={(next) => !checkoutMutation.isPending && onOpenChange(next)}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between pr-6">
            <span>Checkout & Split Payment</span>
            <Badge variant="outline" className="font-mono text-[11px]">
              Key: {idempotencyKey.slice(0, 14)}…
            </Badge>
          </DialogTitle>
          <DialogDescription>
            Split across Cash, Card, Mobile Money, Bank Transfer, or Customer Due (Baki).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Totals Banner */}
          <div className="grid grid-cols-3 gap-3 rounded-lg border bg-muted/40 p-3 text-center">
            <div>
              <p className="text-xs text-muted-foreground">Payable Total</p>
              <p className="text-lg font-bold">
                <MoneyDisplay paisa={totalPaisa} />
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Allocated</p>
              <p className="text-lg font-bold">
                <MoneyDisplay paisa={evaluation.sumPaisa} />
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {evaluation.excessPaisa > 0 ? 'Overallocated' : 'Remaining'}
              </p>
              <p
                className={`text-lg font-bold ${
                  evaluation.isExactMatch
                    ? 'text-emerald-600'
                    : evaluation.excessPaisa > 0
                      ? 'text-destructive'
                      : 'text-amber-600'
                }`}
              >
                {evaluation.isExactMatch ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-4 w-4" /> Balanced
                  </span>
                ) : (
                  <MoneyDisplay
                    paisa={
                      evaluation.excessPaisa > 0
                        ? evaluation.excessPaisa
                        : evaluation.remainingPaisa
                    }
                  />
                )}
              </p>
            </div>
          </div>

          {/* Quick Single-Method Presets */}
          <div className="flex flex-wrap gap-2">
            {PAYMENT_METHOD_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              return (
                <Button
                  key={opt.value}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => applySingleMethod(opt.value)}
                  disabled={checkoutMutation.isPending}
                >
                  <Icon className="h-3.5 w-3.5" />
                  Full {opt.label}
                </Button>
              );
            })}
          </div>

          {/* Split Payment Rows */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Payment Breakdown
              </Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={addSplitRow}
                disabled={checkoutMutation.isPending}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Split Line
              </Button>
            </div>

            <div className="space-y-2">
              {paymentRows.map((row, index) => (
                <div
                  key={row.id}
                  className="grid grid-cols-1 gap-2 rounded-md border p-2.5 sm:grid-cols-12 sm:items-center"
                >
                  <div className="sm:col-span-4">
                    <Select
                      value={row.method}
                      onValueChange={(val) =>
                        updateRow(row.id, { method: val as SalePaymentMethod })
                      }
                      disabled={checkoutMutation.isPending}
                    >
                      <SelectTrigger aria-label={`Payment method ${index + 1}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PAYMENT_METHOD_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex gap-1.5 sm:col-span-4">
                    <Input
                      aria-label={`Payment amount ${index + 1}`}
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.amountInput}
                      onChange={(e) => updateRow(row.id, { amountInput: e.target.value })}
                      disabled={checkoutMutation.isPending}
                    />
                    {!evaluation.isExactMatch ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="shrink-0 px-2 text-xs"
                        onClick={() => fillRemainingOnRow(row.id)}
                        disabled={checkoutMutation.isPending}
                      >
                        Fill
                      </Button>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1.5 sm:col-span-4">
                    {row.method !== SalePaymentMethod.CASH &&
                    row.method !== SalePaymentMethod.DUE ? (
                      <Input
                        placeholder="Ref / Trx ID"
                        value={row.referenceNumber}
                        onChange={(e) => updateRow(row.id, { referenceNumber: e.target.value })}
                        disabled={checkoutMutation.isPending}
                      />
                    ) : (
                      <span className="flex-1 text-xs text-muted-foreground">
                        {row.method === SalePaymentMethod.DUE ? 'Added to due ledger' : 'Cash drawer'}
                      </span>
                    )}
                    {paymentRows.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Remove payment line"
                        onClick={() => removeRow(row.id)}
                        disabled={checkoutMutation.isPending}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Cash Tendered & Change Calculator */}
          {evaluation.cashTotalPaisa > 0 ? (
            <div className="grid gap-3 rounded-md border bg-muted/20 p-3 sm:grid-cols-2 sm:items-center">
              <div className="space-y-1">
                <Label htmlFor="pos-tendered-cash">Cash Tendered by Customer</Label>
                <Input
                  id="pos-tendered-cash"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={formatPaisaForInput(evaluation.cashTotalPaisa)}
                  value={tenderedCashInput}
                  onChange={(e) => setTenderedCashInput(e.target.value)}
                  disabled={checkoutMutation.isPending}
                />
                {cashMismatch ? (
                  <p className="text-xs text-destructive">
                    Tendered cash must be at least <MoneyDisplay paisa={evaluation.cashTotalPaisa} />
                  </p>
                ) : null}
              </div>
              <div className="flex items-center justify-between rounded-md border bg-background px-3 py-2">
                <span className="text-sm text-muted-foreground">Change Due</span>
                <span className="text-lg font-bold text-primary">
                  <MoneyDisplay paisa={evaluation.changePaisa} />
                </span>
              </div>
            </div>
          ) : null}

          {/* Due / Credit Limit Warnings */}
          {missingCustomerForDue ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>A customer must be selected to put an amount on Due (Baki).</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenCustomerPicker}
                disabled={checkoutMutation.isPending}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Select Customer
              </Button>
            </div>
          ) : null}

          {evaluation.dueTotalPaisa > 0 && customer && evaluation.creditLimitCheck ? (
            <div
              role={creditLimitExceeded ? 'alert' : undefined}
              className={`rounded-md border p-3 text-xs ${
                creditLimitExceeded
                  ? 'border-destructive/50 bg-destructive/10 text-destructive'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {creditLimitExceeded
                    ? 'Credit Limit Exceeded!'
                    : `Credit Sale Summary for ${customer.name}`}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  Current Due: <MoneyDisplay paisa={customer.current_due_paisa} />
                </span>
                <span>
                  New Due: <MoneyDisplay paisa={evaluation.dueTotalPaisa} />
                </span>
                <span>
                  Projected Due: <MoneyDisplay paisa={evaluation.creditLimitCheck.projectedDuePaisa} />
                </span>
                {evaluation.creditLimitCheck.creditLimitPaisa !== null ? (
                  <span>
                    Credit Limit:{' '}
                    <MoneyDisplay paisa={evaluation.creditLimitCheck.creditLimitPaisa} />
                  </span>
                ) : (
                  <span>Credit Limit: Unlimited</span>
                )}
              </div>
              {creditLimitExceeded ? (
                <p className="mt-1 font-medium">
                  Exceeds limit by{' '}
                  <MoneyDisplay paisa={evaluation.creditLimitCheck.exceededByPaisa} />. Reduce due
                  amount or collect another payment method.
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Manager PIN Override */}
          {needsManagerPin ? (
            <div className="space-y-1.5 rounded-md border border-amber-300 bg-amber-50 p-3">
              <Label
                htmlFor="pos-manager-pin"
                className="flex items-center gap-1.5 text-xs font-semibold text-amber-900"
              >
                <ShieldAlert className="h-4 w-4" />
                Manager PIN Required (Discount {totals?.effectiveDiscountPercent.toFixed(1)}%
                exceeds cashier limit)
              </Label>
              <Input
                id="pos-manager-pin"
                type="password"
                inputMode="numeric"
                placeholder="Enter 4-16 digit Manager PIN"
                value={managerPin}
                onChange={(e) => setManagerPin(e.target.value)}
                disabled={checkoutMutation.isPending}
                autoFocus
              />
            </div>
          ) : null}

          {/* Optional Sale Notes */}
          <div className="space-y-1">
            <Label htmlFor="pos-sale-notes" className="text-xs text-muted-foreground">
              Invoice Notes (optional)
            </Label>
            <Input
              id="pos-sale-notes"
              placeholder="Optional delivery or counter note"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={checkoutMutation.isPending}
            />
          </div>

          {checkoutError ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <span>{checkoutError}</span>
              {needsShiftOpen ? (
                <Button type="button" variant="outline" size="sm" onClick={onOpenShiftModal}>
                  Open Shift
                </Button>
              ) : null}
            </div>
          ) : null}

          <Separator />

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={checkoutMutation.isPending}
            >
              Cancel (Esc)
            </Button>
            <Button type="submit" disabled={!canSubmit} className="min-w-[170px]">
              {checkoutMutation.isPending ? 'Processing Sale...' : 'Complete Sale (Enter)'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
