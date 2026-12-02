import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { PaymentMethod, fromPaisa, toPaisa } from '@dokandesk/shared';
import { toast } from 'sonner';
import { purchasingApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { Supplier } from '@/lib/types';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

const supplierPaymentFormSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than 0'),
  paymentMethod: z.string().min(1, 'Select a payment method'),
  referenceNumber: z.string().trim().max(128).optional(),
  notes: z.string().trim().max(500).optional(),
});

type SupplierPaymentFormValues = z.infer<typeof supplierPaymentFormSchema>;

interface SupplierPaymentDialogProps {
  supplier: Supplier | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SupplierPaymentDialog({
  supplier,
  open,
  onOpenChange,
}: SupplierPaymentDialogProps) {
  const queryClient = useQueryClient();

  const form = useForm<SupplierPaymentFormValues>({
    resolver: zodResolver(supplierPaymentFormSchema),
    defaultValues: {
      amount: 0,
      paymentMethod: PaymentMethod.CASH,
      referenceNumber: '',
      notes: '',
    },
  });

  useEffect(() => {
    if (open && supplier) {
      const defaultAmount =
        supplier.current_balance_paisa > 0
          ? Number(fromPaisa(supplier.current_balance_paisa))
          : 0;
      form.reset({
        amount: defaultAmount,
        paymentMethod: PaymentMethod.CASH,
        referenceNumber: '',
        notes: '',
      });
    }
  }, [open, supplier, form]);

  const mutation = useMutation({
    mutationFn: (values: SupplierPaymentFormValues) => {
      if (!supplier) throw new Error('No supplier selected');
      return purchasingApi.createPayment({
        supplierId: supplier.id,
        amountPaisa: toPaisa(values.amount),
        paymentMethod: values.paymentMethod,
        referenceNumber: values.referenceNumber || undefined,
        notes: values.notes || undefined,
      });
    },
    onSuccess: (payment) => {
      toast.success(`Recorded payment ${payment.payment_number}`);
      queryClient.invalidateQueries({ queryKey: ['purchasing'] });
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to record supplier payment'));
    },
  });

  if (!supplier) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Pay Supplier · {supplier.name}</DialogTitle>
          <DialogDescription>
            Current payable balance:{' '}
            <span className="font-semibold text-foreground">
              <MoneyDisplay paisa={supplier.current_balance_paisa} />
            </span>
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={form.handleSubmit((vals) => mutation.mutate(vals))} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="supplier-pay-amount">Amount</Label>
            <Input
              id="supplier-pay-amount"
              type="number"
              step="0.01"
              min="0.01"
              {...form.register('amount')}
            />
            {form.formState.errors.amount && (
              <p className="text-xs text-destructive">{form.formState.errors.amount.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label>Payment Method</Label>
            <Select
              value={form.watch('paymentMethod')}
              onValueChange={(val) => form.setValue('paymentMethod', val)}
            >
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

          <div className="space-y-2">
            <Label htmlFor="supplier-pay-ref">Reference Number (optional)</Label>
            <Input
              id="supplier-pay-ref"
              placeholder="e.g. CHQ-1042 or TXN ID"
              {...form.register('referenceNumber')}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="supplier-pay-notes">Notes (optional)</Label>
            <Textarea
              id="supplier-pay-notes"
              rows={2}
              placeholder="Payment note..."
              {...form.register('notes')}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Recording...' : 'Record Payment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
