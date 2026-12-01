import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toPaisa, Permission } from '@dokandesk/shared';
import { Check, Plus, Search, UserCheck, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { customersApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { Customer } from '@/lib/types';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface CustomerPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedCustomer: Customer | null;
  onSelectCustomer: (customer: Customer | null) => void;
}

export function CustomerPickerDialog({
  open,
  onOpenChange,
  selectedCustomer,
  onSelectCustomer,
}: CustomerPickerDialogProps) {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManageCustomers = hasPermission(Permission.CUSTOMERS_MANAGE);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [showQuickAdd, setShowQuickAdd] = useState(false);

  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCreditLimit, setNewCreditLimit] = useState('');
  const [newAddress, setNewAddress] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!open) {
      setShowQuickAdd(false);
    }
  }, [open]);

  const customersQuery = useQuery({
    queryKey: ['pos', 'customers', debouncedSearch],
    queryFn: () =>
      customersApi.list({
        search: debouncedSearch || undefined,
        isActive: true,
        limit: 25,
      }),
    enabled: open,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      customersApi.create({
        name: newName.trim(),
        phone: newPhone.trim() || null,
        address: newAddress.trim() || null,
        creditLimitPaisa: newCreditLimit.trim() ? toPaisa(Number(newCreditLimit)) : null,
      }),
    onSuccess: (created) => {
      toast.success(`Customer "${created.name}" created and selected`);
      void queryClient.invalidateQueries({ queryKey: ['pos', 'customers'] });
      setNewName('');
      setNewPhone('');
      setNewCreditLimit('');
      setNewAddress('');
      setShowQuickAdd(false);
      onSelectCustomer(created);
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to create customer'));
    },
  });

  const handleQuickAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      toast.error('Customer name is required');
      return;
    }
    createMutation.mutate();
  };

  const customers = customersQuery.data?.data ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Select Customer</DialogTitle>
          <DialogDescription>
            Choose an existing customer for credit (baki) or loyalty tracking, or quick-add a new
            one.
          </DialogDescription>
        </DialogHeader>

        {showQuickAdd ? (
          <form onSubmit={handleQuickAddSubmit} className="space-y-4 rounded-lg border bg-muted/30 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Quick Add Customer</h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowQuickAdd(false)}
              >
                <X className="h-4 w-4" />
                Back to list
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="quick-cust-name">Name *</Label>
                <Input
                  id="quick-cust-name"
                  placeholder="e.g. Rahim Uddin"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  autoFocus
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="quick-cust-phone">Phone</Label>
                <Input
                  id="quick-cust-phone"
                  placeholder="017XXXXXXXX"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="quick-cust-limit">Credit Limit (optional)</Label>
                <Input
                  id="quick-cust-limit"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Unlimited if blank"
                  value={newCreditLimit}
                  onChange={(e) => setNewCreditLimit(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="quick-cust-address">Address</Label>
                <Input
                  id="quick-cust-address"
                  placeholder="Optional address"
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowQuickAdd(false)}
                disabled={createMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                <UserPlus className="h-4 w-4" />
                {createMutation.isPending ? 'Saving...' : 'Create & Select'}
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search customer by name or phone..."
                  className="pl-9"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  autoFocus
                />
              </div>
              {canManageCustomers ? (
                <Button type="button" variant="secondary" onClick={() => setShowQuickAdd(true)}>
                  <Plus className="h-4 w-4" />
                  Quick Add
                </Button>
              ) : null}
            </div>

            <div className="flex items-center justify-between rounded-md border bg-muted/40 px-3 py-2">
              <div className="flex items-center gap-2 text-sm">
                <UserCheck className="h-4 w-4 text-muted-foreground" />
                <span className="font-medium">Walk-in Customer</span>
                <span className="text-xs text-muted-foreground">(No due allowed)</span>
              </div>
              <Button
                type="button"
                variant={selectedCustomer === null ? 'default' : 'outline'}
                size="sm"
                onClick={() => {
                  onSelectCustomer(null);
                  onOpenChange(false);
                }}
              >
                {selectedCustomer === null ? (
                  <>
                    <Check className="h-3.5 w-3.5" /> Selected
                  </>
                ) : (
                  'Use Walk-in'
                )}
              </Button>
            </div>

            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {customersQuery.isLoading ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Loading customers...
                </p>
              ) : customers.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No matching customers found.
                </p>
              ) : (
                customers.map((customer) => {
                  const isSelected = selectedCustomer?.id === customer.id;
                  return (
                    <button
                      key={customer.id}
                      type="button"
                      onClick={() => {
                        onSelectCustomer(customer);
                        onOpenChange(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-md border px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted/60 ${
                        isSelected ? 'border-primary bg-primary/5' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium">{customer.name}</span>
                          {isSelected ? <Badge variant="default">Selected</Badge> : null}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {customer.phone || 'No phone'}
                          {customer.address ? ` · ${customer.address}` : ''}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-xs text-muted-foreground">Current Due</div>
                        <div
                          className={`text-sm font-semibold ${
                            customer.current_due_paisa > 0 ? 'text-amber-700' : 'text-foreground'
                          }`}
                        >
                          <MoneyDisplay paisa={customer.current_due_paisa} />
                        </div>
                        {customer.credit_limit_paisa !== null ? (
                          <div className="text-[11px] text-muted-foreground">
                            Limit: <MoneyDisplay paisa={customer.credit_limit_paisa} />
                          </div>
                        ) : null}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
