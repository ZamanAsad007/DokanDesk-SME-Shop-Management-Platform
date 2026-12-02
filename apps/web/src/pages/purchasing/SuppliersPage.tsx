import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Permission, toPaisa } from '@dokandesk/shared';
import {
  Banknote,
  Building,
  Eye,
  Pencil,
  Plus,
  Search,
  Truck,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { purchasingApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { Supplier } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { MoneyDisplay } from '@/components/shared/money-display';
import { SupplierPaymentDialog } from '@/components/purchasing/SupplierPaymentDialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const supplierFormSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required').max(128),
  contactPerson: z.string().trim().max(128).optional(),
  phone: z.string().trim().max(32).optional(),
  email: z.string().trim().email('Invalid email address').or(z.literal('')).optional(),
  address: z.string().trim().max(500).optional(),
  openingBalance: z.coerce.number().default(0),
  isActive: z.boolean().default(true),
});

type SupplierFormValues = z.infer<typeof supplierFormSchema>;

export function SuppliersPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.PURCHASING_MANAGE);
  const canPay = hasPermission(Permission.PURCHASING_PAY);
  const canReceive = hasPermission(Permission.PURCHASING_RECEIVE);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [payingSupplier, setPayingSupplier] = useState<Supplier | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const payablesQuery = useQuery({
    queryKey: ['purchasing', 'payables'],
    queryFn: () => purchasingApi.getPayables(),
  });

  const suppliersQuery = useQuery({
    queryKey: ['purchasing', 'suppliers', { debouncedSearch, statusFilter, page }],
    queryFn: () =>
      purchasingApi.listSuppliers({
        search: debouncedSearch || undefined,
        isActive: statusFilter === 'all' ? undefined : statusFilter === 'active',
        page,
        limit: 20,
      }),
  });

  const form = useForm<SupplierFormValues>({
    resolver: zodResolver(supplierFormSchema),
    defaultValues: {
      name: '',
      contactPerson: '',
      phone: '',
      email: '',
      address: '',
      openingBalance: 0,
      isActive: true,
    },
  });

  const openCreateDialog = () => {
    setEditingSupplier(null);
    form.reset({
      name: '',
      contactPerson: '',
      phone: '',
      email: '',
      address: '',
      openingBalance: 0,
      isActive: true,
    });
    setFormOpen(true);
  };

  const openEditDialog = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    form.reset({
      name: supplier.name,
      contactPerson: supplier.contact_person ?? '',
      phone: supplier.phone ?? '',
      email: supplier.email ?? '',
      address: supplier.address ?? '',
      openingBalance: 0,
      isActive: supplier.is_active,
    });
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: (values: SupplierFormValues) => {
      const payload = {
        name: values.name,
        contactPerson: values.contactPerson || null,
        phone: values.phone || null,
        email: values.email || null,
        address: values.address || null,
      };
      if (editingSupplier) {
        return purchasingApi.updateSupplier(editingSupplier.id, {
          ...payload,
          isActive: values.isActive,
        });
      }
      return purchasingApi.createSupplier({
        ...payload,
        openingBalancePaisa: toPaisa(values.openingBalance || 0),
      });
    },
    onSuccess: () => {
      toast.success(editingSupplier ? 'Supplier updated' : 'Supplier created');
      queryClient.invalidateQueries({ queryKey: ['purchasing'] });
      setFormOpen(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to save supplier'));
    },
  });

  const suppliers = suppliersQuery.data?.data ?? [];
  const payables = payablesQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Suppliers & Payables"
        description="Manage vendors, track outstanding payables, and record supplier payments."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canReceive && (
              <Button asChild variant="outline" size="sm">
                <Link to="/purchasing/invoices/new">New Purchase Invoice</Link>
              </Button>
            )}
            {canManage && (
              <Button size="sm" onClick={openCreateDialog}>
                <Plus className="h-4 w-4" />
                Add Supplier
              </Button>
            )}
          </div>
        }
      />

      {/* Payables Summary */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Total Payables
            </CardTitle>
            <Wallet className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-700">
              <MoneyDisplay paisa={payables?.totalPayablesPaisa ?? 0} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Total amount owed to active suppliers
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Suppliers with Balance
            </CardTitle>
            <Banknote className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{payables?.payableSuppliersCount ?? 0}</div>
            <p className="mt-1 text-xs text-muted-foreground">Vendors awaiting settlement</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Active Suppliers
            </CardTitle>
            <Building className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{payables?.totalSuppliersCount ?? 0}</div>
            <p className="mt-1 text-xs text-muted-foreground">Registered vendor accounts</p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by supplier name, contact, or phone..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="w-40">
          <Select
            value={statusFilter}
            onValueChange={(val: 'all' | 'active' | 'inactive') => {
              setStatusFilter(val);
              setPage(1);
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {suppliersQuery.isLoading ? (
        <TableSkeleton rows={6} columns={6} />
      ) : suppliers.length === 0 ? (
        <EmptyState
          icon={Truck}
          title="No suppliers found"
          description="Add your first supplier to start recording purchase invoices and tracking payables."
          action={
            canManage ? (
              <Button size="sm" onClick={openCreateDialog}>
                <Plus className="h-4 w-4" />
                Add Supplier
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Supplier</TableHead>
                <TableHead>Contact Person</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead className="text-right">Payable Balance</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {suppliers.map((supplier) => (
                <TableRow key={supplier.id}>
                  <TableCell>
                    <Link
                      to={`/purchasing/suppliers/${supplier.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {supplier.name}
                    </Link>
                    {supplier.email && (
                      <div className="text-xs text-muted-foreground">{supplier.email}</div>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{supplier.contact_person || '—'}</TableCell>
                  <TableCell className="text-sm">{supplier.phone || '—'}</TableCell>
                  <TableCell className="text-right font-semibold">
                    <span
                      className={
                        supplier.current_balance_paisa > 0 ? 'text-amber-700' : 'text-foreground'
                      }
                    >
                      <MoneyDisplay paisa={supplier.current_balance_paisa} />
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={supplier.is_active ? 'success' : 'secondary'}>
                      {supplier.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1.5">
                      {canPay && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setPayingSupplier(supplier)}
                        >
                          Pay
                        </Button>
                      )}
                      <Button asChild variant="ghost" size="icon" title="View Ledger & Profile">
                        <Link to={`/purchasing/suppliers/${supplier.id}`}>
                          <Eye className="h-4 w-4" />
                        </Link>
                      </Button>
                      {canManage && (
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Edit Supplier"
                          onClick={() => openEditDialog(supplier)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="p-4">
            <PaginationControls meta={suppliersQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}

      {/* Create / Edit Supplier Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingSupplier ? 'Edit Supplier' : 'Add Supplier'}</DialogTitle>
            <DialogDescription>
              {editingSupplier
                ? 'Update vendor contact information and account status.'
                : 'Register a new supplier with an optional opening payable balance.'}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="sup-name">Supplier Name *</Label>
                <Input id="sup-name" {...form.register('name')} />
                {form.formState.errors.name && (
                  <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="sup-contact">Contact Person</Label>
                <Input id="sup-contact" {...form.register('contactPerson')} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="sup-phone">Phone</Label>
                <Input id="sup-phone" {...form.register('phone')} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="sup-email">Email</Label>
                <Input id="sup-email" type="email" {...form.register('email')} />
                {form.formState.errors.email && (
                  <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
                )}
              </div>

              {!editingSupplier && (
                <div className="space-y-2">
                  <Label htmlFor="sup-opening">Opening Payable Balance</Label>
                  <Input
                    id="sup-opening"
                    type="number"
                    step="0.01"
                    {...form.register('openingBalance')}
                  />
                </div>
              )}

              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="sup-address">Address</Label>
                <Textarea id="sup-address" rows={2} {...form.register('address')} />
              </div>

              {editingSupplier && (
                <div className="flex items-center gap-2.5 sm:col-span-2">
                  <Switch
                    id="sup-active"
                    checked={form.watch('isActive')}
                    onCheckedChange={(checked) => form.setValue('isActive', checked)}
                  />
                  <Label htmlFor="sup-active">Active Supplier</Label>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? 'Saving...' : editingSupplier ? 'Save Changes' : 'Create'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <SupplierPaymentDialog
        supplier={payingSupplier}
        open={Boolean(payingSupplier)}
        onOpenChange={(open) => !open && setPayingSupplier(null)}
      />
    </div>
  );
}
