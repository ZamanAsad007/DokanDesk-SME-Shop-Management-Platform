import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CustomerPaymentMethod,
  fromPaisa,
  toPaisa,
  validateCustomerPaymentCollection,
} from '@dokandesk/shared';
import { AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { customersApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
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

export interface CollectPaymentTarget {
  id: string;
  name: string;
  current_due_paisa: number;
}

interface CollectPaymentDialogProps {
  customer: CollectPaymentTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CollectPaymentDialog({
  customer,
  open,
  onOpenChange,
}: CollectPaymentDialogProps) {
  const { activeBranchId } = useAuth();
  const queryClient = useQueryClient();

  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<string>(CustomerPaymentMethod.CASH);
  const [isAdvance, setIsAdvance] = useState(false);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (open && customer) {
      const due = Math.max(0, customer.current_due_paisa);
      setAmount(due > 0 ? String(fromPaisa(due)) : '');
      setPaymentMethod(CustomerPaymentMethod.CASH);
      setIsAdvance(due === 0);
      setReferenceNumber('');
      setNotes('');
    }
  }, [open, customer]);

  const amountPaisa = toPaisa(Number(amount) || 0);
  const validation = customer
    ? validateCustomerPaymentCollection({
        currentDuePaisa: customer.current_due_paisa,
        paymentAmountPaisa: amountPaisa > 0 ? amountPaisa : 0,
        isAdvance,
      })
    : null;

  const collectMutation = useMutation({
    mutationFn: () => {
      if (!customer) throw new Error('No customer selected');
      return customersApi.collectPayment(customer.id, {
        branchId: activeBranchId || undefined,
        amountPaisa,
        paymentMethod,
        isAdvance,
        referenceNumber: referenceNumber.trim() || undefined,
        notes: notes.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(`Collected payment (${res.payment.receipt_number})`);
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to collect payment'));
    },
  });

  if (!customer) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Collect Payment · {customer.name}</DialogTitle>
          <DialogDescription>
            Current due balance:{' '}
            <span className="font-semibold text-foreground">
              <MoneyDisplay paisa={customer.current_due_paisa} />
            </span>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cust-collect-amount">Amount</Label>
            <Input
              id="cust-collect-amount"
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label>Payment Method</Label>
            <Select value={paymentMethod} onValueChange={setPaymentMethod}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={CustomerPaymentMethod.CASH}>Cash</SelectItem>
                <SelectItem value={CustomerPaymentMethod.MOBILE_MONEY}>Mobile Money</SelectItem>
                <SelectItem value={CustomerPaymentMethod.CARD}>Card</SelectItem>
                <SelectItem value={CustomerPaymentMethod.BANK_TRANSFER}>Bank Transfer</SelectItem>
                <SelectItem value={CustomerPaymentMethod.CHEQUE}>Cheque</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2">
            <div>
              <Label htmlFor="cust-is-advance" className="text-sm font-medium">
                Allow Advance Credit
              </Label>
              <p className="text-xs text-muted-foreground">
                Enable if payment exceeds current due
              </p>
            </div>
            <Switch
              id="cust-is-advance"
              checked={isAdvance}
              onCheckedChange={setIsAdvance}
            />
          </div>

          {validation && !validation.allowed && amountPaisa > 0 && (
            <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{validation.reason}</span>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="cust-collect-ref">Reference Number (optional)</Label>
            <Input
              id="cust-collect-ref"
              placeholder="e.g. bKash TXN ID"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="cust-collect-notes">Notes (optional)</Label>
            <Textarea
              id="cust-collect-notes"
              rows={2}
              placeholder="Collection note..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={
              collectMutation.isPending ||
              amountPaisa <= 0 ||
              (validation ? !validation.allowed : true)
            }
            onClick={() => collectMutation.mutate()}
          >
            {collectMutation.isPending ? 'Collecting...' : 'Collect Payment'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
