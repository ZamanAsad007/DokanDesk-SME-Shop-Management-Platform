import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fromPaisa } from '@dokandesk/shared';
import { PauseCircle, Play, Trash2, User } from 'lucide-react';
import { toast } from 'sonner';
import { catalogApi, customersApi, salesApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';
import type { Customer, HeldCart, ProductListItem } from '@/lib/types';
import {
  discountConfigToDtoFields,
  productToCartItem,
  toCheckoutItems,
  type PosCartItem,
  type PosDiscountConfig,
} from '@/features/pos/pos-cart';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface HoldCartDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: string;
  customerId: string | null;
  items: PosCartItem[];
  orderDiscount: PosDiscountConfig;
  onHeldSuccess: () => void;
}

export function HoldCartDialog({
  open,
  onOpenChange,
  branchId,
  customerId,
  items,
  orderDiscount,
  onHeldSuccess,
}: HoldCartDialogProps) {
  const queryClient = useQueryClient();
  const [referenceNote, setReferenceNote] = useState('');

  const holdMutation = useMutation({
    mutationFn: () => {
      const orderDisc = discountConfigToDtoFields(orderDiscount);
      return salesApi.createHeldCart({
        branchId,
        customerId,
        referenceNote: referenceNote.trim() || null,
        items: toCheckoutItems(items),
        ...(orderDisc.discountPaisa !== undefined
          ? { orderDiscountPaisa: orderDisc.discountPaisa }
          : {}),
        ...(orderDisc.discountPercent !== undefined
          ? { orderDiscountPercent: orderDisc.discountPercent }
          : {}),
      });
    },
    onSuccess: () => {
      toast.success('Cart parked in held carts');
      void queryClient.invalidateQueries({ queryKey: ['pos', 'held-carts'] });
      setReferenceNote('');
      onHeldSuccess();
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to hold cart'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) return;
    holdMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PauseCircle className="h-5 w-5 text-primary" />
            Hold Current Cart
          </DialogTitle>
          <DialogDescription>
            Park this cart ({items.length} line{items.length === 1 ? '' : 's'}) and start a new
            customer sale.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="held-cart-note">Reference Note (optional)</Label>
            <Input
              id="held-cart-note"
              placeholder="e.g. Blue shirt customer, Counter 2"
              value={referenceNote}
              onChange={(e) => setReferenceNote(e.target.value)}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={holdMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={holdMutation.isPending || items.length === 0}>
              {holdMutation.isPending ? 'Parking...' : 'Hold Cart'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface HeldCartsListDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: string;
  knownProducts: readonly ProductListItem[];
  hasActiveItems: boolean;
  onResumeCart: (restored: {
    items: PosCartItem[];
    orderDiscount: PosDiscountConfig;
    customer: Customer | null;
  }) => void;
}

export function HeldCartsListDialog({
  open,
  onOpenChange,
  branchId,
  knownProducts,
  hasActiveItems,
  onResumeCart,
}: HeldCartsListDialogProps) {
  const queryClient = useQueryClient();
  const [confirmReplaceCart, setConfirmReplaceCart] = useState<HeldCart | null>(null);

  const heldCartsQuery = useQuery({
    queryKey: ['pos', 'held-carts', branchId],
    queryFn: () => salesApi.listHeldCarts({ branchId, limit: 50 }),
    enabled: open && Boolean(branchId),
  });

  const resumeMutation = useMutation({
    mutationFn: async (cart: HeldCart) => {
      const resumed = await salesApi.resumeHeldCart(cart.id);
      const productMap = new Map(knownProducts.map((p) => [p.id, p]));
      const missingIds = [
        ...new Set(
          resumed.cart_data.items
            .map((i) => i.productId)
            .filter((pid) => !productMap.has(pid)),
        ),
      ];

      if (missingIds.length > 0) {
        const fetched = await Promise.all(missingIds.map((id) => catalogApi.getProduct(id)));
        for (const p of fetched) {
          productMap.set(p.id, p);
        }
      }

      const restoredItems: PosCartItem[] = resumed.cart_data.items.map((raw) => {
        const product = productMap.get(raw.productId);
        if (!product) {
          throw new Error(`Product ${raw.productId} is no longer available`);
        }
        const base = productToCartItem(product, raw.quantity);
        let discount: PosDiscountConfig = { mode: 'NONE', value: 0 };
        if (raw.discountPaisa !== undefined && raw.discountPaisa > 0) {
          discount = { mode: 'AMOUNT', value: fromPaisa(raw.discountPaisa) };
        } else if (raw.discountPercent !== undefined && raw.discountPercent > 0) {
          discount = { mode: 'PERCENT', value: raw.discountPercent };
        }
        return {
          ...base,
          variantId: raw.variantId ?? null,
          discount,
        };
      });

      let orderDiscount: PosDiscountConfig = { mode: 'NONE', value: 0 };
      if (
        resumed.cart_data.orderDiscountPaisa !== undefined &&
        resumed.cart_data.orderDiscountPaisa > 0
      ) {
        orderDiscount = {
          mode: 'AMOUNT',
          value: fromPaisa(resumed.cart_data.orderDiscountPaisa),
        };
      } else if (
        resumed.cart_data.orderDiscountPercent !== undefined &&
        resumed.cart_data.orderDiscountPercent > 0
      ) {
        orderDiscount = {
          mode: 'PERCENT',
          value: resumed.cart_data.orderDiscountPercent,
        };
      }

      let customer: Customer | null = null;
      if (resumed.customer_id) {
        try {
          customer = await customersApi.getById(resumed.customer_id);
        } catch {
          customer = null;
        }
      }

      return { items: restoredItems, orderDiscount, customer };
    },
    onSuccess: (restored) => {
      toast.success('Held cart resumed');
      void queryClient.invalidateQueries({ queryKey: ['pos', 'held-carts'] });
      setConfirmReplaceCart(null);
      onResumeCart(restored);
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to resume held cart'));
    },
  });

  const discardMutation = useMutation({
    mutationFn: (id: string) => salesApi.deleteHeldCart(id),
    onSuccess: () => {
      toast.success('Held cart discarded');
      void queryClient.invalidateQueries({ queryKey: ['pos', 'held-carts'] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to discard held cart'));
    },
  });

  const carts = heldCartsQuery.data?.data ?? [];

  const handleResumeClick = (cart: HeldCart) => {
    if (hasActiveItems && confirmReplaceCart?.id !== cart.id) {
      setConfirmReplaceCart(cart);
      return;
    }
    resumeMutation.mutate(cart);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setConfirmReplaceCart(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Held Carts</DialogTitle>
          <DialogDescription>
            Resume a parked sale or discard carts that are no longer needed.
          </DialogDescription>
        </DialogHeader>

        {confirmReplaceCart ? (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <p className="font-semibold">Your active cart currently has items.</p>
            <p className="mt-1">
              Resuming "{confirmReplaceCart.reference_note || 'Parked cart'}" will replace the
              current active cart.
            </p>
            <div className="mt-2.5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmReplaceCart(null)}
              >
                Keep Current
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => resumeMutation.mutate(confirmReplaceCart)}
                disabled={resumeMutation.isPending}
              >
                {resumeMutation.isPending ? 'Resuming...' : 'Replace & Resume'}
              </Button>
            </div>
          </div>
        ) : null}

        <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
          {heldCartsQuery.isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading held carts...</p>
          ) : carts.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No parked carts in this branch.
            </p>
          ) : (
            carts.map((cart) => (
              <div
                key={cart.id}
                className="flex items-center justify-between gap-3 rounded-lg border p-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold">
                      {cart.reference_note || 'Parked Cart'}
                    </span>
                    <Badge variant="secondary">
                      {cart.cart_data.items.length} item
                      {cart.cart_data.items.length === 1 ? '' : 's'}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3 w-3" />
                      {cart.customer?.name || 'Walk-in'}
                    </span>
                    <span>·</span>
                    <span>{formatDateTime(cart.created_at)}</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleResumeClick(cart)}
                    disabled={resumeMutation.isPending || discardMutation.isPending}
                  >
                    <Play className="h-3.5 w-3.5" />
                    Resume
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Discard held cart"
                    onClick={() => discardMutation.mutate(cart.id)}
                    disabled={resumeMutation.isPending || discardMutation.isPending}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
