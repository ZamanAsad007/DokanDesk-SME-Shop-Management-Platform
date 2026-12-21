import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Permission, fromPaisa, toPaisa } from '@dokandesk/shared';
import {
  Clock,
  Eye,
  HandCoins,
  Pencil,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { b2bApi, customersApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { Customer } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { MoneyDisplay } from '@/components/shared/money-display';
import {
  CollectPaymentDialog,
  type CollectPaymentTarget,
} from '@/components/customers/CollectPaymentDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const customerFormSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(128),
  phone: z.string().trim().max(32).optional(),
  email: z.string().trim().email('Invalid email address').or(z.literal('')).optional(),
  address: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(500).optional(),
  creditLimit: z.union([z.coerce.number().min(0, 'Credit limit cannot be negative'), z.literal('')]).optional(),
  openingDue: z.coerce.number().default(0),
  customerGroupId: z.string().optional(),
  creditTermsDays: z.union([z.coerce.number().int().min(0).max(365), z.literal('')]).optional(),
  isActive: z.boolean().default(true),
});

type CustomerFormValues = z.infer<typeof customerFormSchema>;

export function CustomersPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.CUSTOMERS_MANAGE);
  const canCollect = hasPermission(Permission.DUES_COLLECT);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [hasDueOnly, setHasDueOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [collectTarget, setCollectTarget] = useState<CollectPaymentTarget | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const customersQuery = useQuery({
    queryKey: ['customers', 'list', { debouncedSearch, hasDueOnly, page }],
    queryFn: () =>
      customersApi.list({
        search: debouncedSearch || undefined,
        hasDue: hasDueOnly ? true : undefined,
        page,
        limit: 20,
      }),
  });

  const groupsQuery = useQuery({
    queryKey: ['b2b', 'customer-groups', 'select'],
    queryFn: () => b2bApi.listCustomerGroups({ isActive: true, limit: 100 }),
    enabled: formOpen,
    retry: false,
  });

  const form = useForm<CustomerFormValues>({
    resolver: zodResolver(customerFormSchema),
    defaultValues: {
      name: '',
      phone: '',
      email: '',
      address: '',
      notes: '',
      creditLimit: '',
      openingDue: 0,
      customerGroupId: 'none',
      creditTermsDays: '',
      isActive: true,
    },
  });

  const openCreateDialog = () => {
    setEditingCustomer(null);
    form.reset({
      name: '',
      phone: '',
      email: '',
      address: '',
      notes: '',
      creditLimit: '',
      openingDue: 0,
      customerGroupId: 'none',
      creditTermsDays: '',
      isActive: true,
    });
    setFormOpen(true);
  };

  const openEditDialog = (customer: Customer) => {
    setEditingCustomer(customer);
    form.reset({
      name: customer.name,
      phone: customer.phone ?? '',
      email: customer.email ?? '',
      address: customer.address ?? '',
      notes: customer.notes ?? '',
      creditLimit:
        customer.credit_limit_paisa !== null ? Number(fromPaisa(customer.credit_limit_paisa)) : '',
      openingDue: 0,
      customerGroupId: customer.customer_group_id ?? 'none',
      creditTermsDays:
        customer.credit_terms_days !== null && customer.credit_terms_days !== undefined
          ? customer.credit_terms_days
          : '',
      isActive: customer.is_active,
    });
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: (values: CustomerFormValues) => {
      const creditLimitPaisa =
        values.creditLimit === '' || values.creditLimit === undefined
          ? null
          : toPaisa(Number(values.creditLimit));
      const customerGroupId =
        values.customerGroupId && values.customerGroupId !== 'none' ? values.customerGroupId : null;
      const creditTermsDays =
        values.creditTermsDays === '' || values.creditTermsDays === undefined
          ? null
          : Number(values.creditTermsDays);

      const base = {
        name: values.name,
        phone: values.phone || null,
        email: values.email || null,
        address: values.address || null,
        notes: values.notes || null,
        creditLimitPaisa,
        customerGroupId,
        creditTermsDays,
      };

      if (editingCustomer) {
        return customersApi.update(editingCustomer.id, {
          ...base,
          isActive: values.isActive,
        });
      }
      return customersApi.create({
        ...base,
        openingDuePaisa: toPaisa(values.openingDue || 0),
      });
    },
    onSuccess: () => {
      toast.success(editingCustomer ? 'Customer updated' : 'Customer created');
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      setFormOpen(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to save customer'));
    },
  });

  const customers = customersQuery.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers & Dues (Baki)"
        description="Manage credit customers, view due ledgers, and collect outstanding baki payments."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/customers/aging">
                <Clock className="h-4 w-4" />
                Due Aging Report
              </Link>
            </Button>
            {canManage && (
              <Button size="sm" onClick={openCreateDialog}>
                <Plus className="h-4 w-4" />
                Add Customer
              </Button>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by customer name, phone, or email..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-9"
          />
        </div>

        <div className="flex items-center gap-2.5">
          <Switch
            id="hasDueOnly"
            checked={hasDueOnly}
            onCheckedChange={(checked) => {
              setHasDueOnly(checked);
              setPage(1);
            }}
          />
          <Label htmlFor="hasDueOnly" className="text-sm">
            With Outstanding Due Only
          </Label>
        </div>
      </div>

      {customersQuery.isLoading ? (
        <TableSkeleton rows={6} columns={6} />
      ) : customers.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No customers found"
          description="Add credit customers to track their baki ledger, credit limits, and statements."
          action={
            canManage ? (
              <Button size="sm" onClick={openCreateDialog}>
                <Plus className="h-4 w-4" />
                Add Customer
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead>Group &amp; Terms</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead className="text-right">Credit Limit</TableHead>
                <TableHead className="text-right">Current Due</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {customers.map((customer) => {
                const effectiveTerms =
                  customer.credit_terms_days ??
                  customer.customer_group?.default_credit_terms_days ??
                  0;
                return (
                <TableRow key={customer.id}>
                  <TableCell>
                    <Link
                      to={`/customers/${customer.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {customer.name}
                    </Link>
                    {customer.address && (
                      <div className="text-xs text-muted-foreground">{customer.address}</div>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {customer.customer_group ? (
                        <Badge variant="outline" className="text-[11px]">
                          {customer.customer_group.name}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">Default</span>
                      )}
                      {effectiveTerms > 0 ? (
                        <Badge variant="secondary" className="text-[11px]">
                          Net {effectiveTerms}
                        </Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">{customer.phone || '—'}</TableCell>
                  <TableCell className="text-right">
                    {customer.credit_limit_paisa !== null ? (
                      <MoneyDisplay paisa={customer.credit_limit_paisa} />
                    ) : (
                      <span className="text-xs text-muted-foreground">No limit</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {customer.current_due_paisa > 0 ? (
                      <span className="text-amber-700">
                        <MoneyDisplay paisa={customer.current_due_paisa} />
                      </span>
                    ) : customer.current_due_paisa < 0 ? (
                      <span className="text-emerald-700">
                        Adv <MoneyDisplay paisa={Math.abs(customer.current_due_paisa)} />
                      </span>
                    ) : (
                      <MoneyDisplay paisa={0} />
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={customer.is_active ? 'success' : 'secondary'}>
                      {customer.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1.5">
                      {canCollect && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCollectTarget(customer)}
                        >
                          <HandCoins className="h-3.5 w-3.5" />
                          Collect
                        </Button>
                      )}
                      <Button asChild variant="ghost" size="icon" title="View Customer Profile">
                        <Link to={`/customers/${customer.id}`}>
                          <Eye className="h-4 w-4" />
                        </Link>
                      </Button>
                      {canManage && (
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Edit Customer"
                          onClick={() => openEditDialog(customer)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="p-4">
            <PaginationControls meta={customersQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}

      {/* Create / Edit Customer Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingCustomer ? 'Edit Customer' : 'Add Customer'}</DialogTitle>
            <DialogDescription>
              {editingCustomer
                ? 'Update customer contact details, credit limit, or active status.'
                : 'Create a customer profile with an optional credit limit and opening due.'}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="cust-name">Customer Name *</Label>
                <Input id="cust-name" {...form.register('name')} />
                {form.formState.errors.name && (
                  <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="cust-phone">Phone</Label>
                <Input id="cust-phone" {...form.register('phone')} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="cust-email">Email</Label>
                <Input id="cust-email" type="email" {...form.register('email')} />
                {form.formState.errors.email && (
                  <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="cust-group">Customer Group</Label>
                <Select
                  value={form.watch('customerGroupId') || 'none'}
                  onValueChange={(val) => form.setValue('customerGroupId', val)}
                >
                  <SelectTrigger id="cust-group">
                    <SelectValue placeholder="None (Standard)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None (Standard)</SelectItem>
                    {(groupsQuery.data?.data ?? []).map((grp) => (
                      <SelectItem key={grp.id} value={grp.id}>
                        {grp.name} ({grp.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="cust-terms">Credit Terms (Days, e.g. 15 or 30)</Label>
                <Input
                  id="cust-terms"
                  type="number"
                  min="0"
                  max="365"
                  placeholder="Inherit from group"
                  {...form.register('creditTermsDays')}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="cust-limit">Credit Limit (blank = unlimited)</Label>
                <Input
                  id="cust-limit"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Unlimited"
                  {...form.register('creditLimit')}
                />
              </div>

              {!editingCustomer && (
                <div className="space-y-2">
                  <Label htmlFor="cust-opening">Opening Due</Label>
                  <Input
                    id="cust-opening"
                    type="number"
                    step="0.01"
                    {...form.register('openingDue')}
                  />
                </div>
              )}

              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="cust-address">Address</Label>
                <Textarea id="cust-address" rows={2} {...form.register('address')} />
              </div>

              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="cust-notes">Notes</Label>
                <Textarea id="cust-notes" rows={2} {...form.register('notes')} />
              </div>

              {editingCustomer && (
                <div className="flex items-center gap-2.5 sm:col-span-2">
                  <Switch
                    id="cust-active"
                    checked={form.watch('isActive')}
                    onCheckedChange={(checked) => form.setValue('isActive', checked)}
                  />
                  <Label htmlFor="cust-active">Active Customer</Label>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? 'Saving...' : editingCustomer ? 'Save Changes' : 'Create'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <CollectPaymentDialog
        customer={collectTarget}
        open={Boolean(collectTarget)}
        onOpenChange={(open) => !open && setCollectTarget(null)}
      />
    </div>
  );
}
