import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Permission } from '@dokandesk/shared';
import { Building2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { Branch } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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

const branchSchema = z.object({
  name: z.string().trim().min(2, 'Branch name must be at least 2 characters').max(128),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, 'Code is required')
    .max(32)
    .regex(/^[A-Z0-9_-]+$/, 'Uppercase alphanumeric, - or _ only'),
  address: z.string().trim().max(500).optional(),
  phone: z.string().trim().max(32).optional(),
  isMain: z.boolean().default(false),
});

type BranchFormValues = z.infer<typeof branchSchema>;

export function BranchesSettingsPage() {
  const { hasPermission, refreshProfile } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.BRANCHES_MANAGE);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
  });

  const form = useForm<BranchFormValues>({
    resolver: zodResolver(branchSchema),
    defaultValues: {
      name: '',
      code: '',
      address: '',
      phone: '',
      isMain: false,
    },
  });

  const openCreate = () => {
    setEditingBranch(null);
    form.reset({ name: '', code: '', address: '', phone: '', isMain: false });
    setDialogOpen(true);
  };

  const openEdit = (b: Branch) => {
    setEditingBranch(b);
    form.reset({
      name: b.name,
      code: b.code,
      address: b.address ?? '',
      phone: b.phone ?? '',
      isMain: b.is_main,
    });
    setDialogOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: (values: BranchFormValues) => {
      if (editingBranch) {
        return branchesApi.update(editingBranch.id, {
          name: values.name,
          code: values.code,
          address: values.address || undefined,
          phone: values.phone || undefined,
        });
      }
      return branchesApi.create({
        name: values.name,
        code: values.code,
        isMain: values.isMain,
        address: values.address || undefined,
        phone: values.phone || undefined,
      });
    },
    onSuccess: async () => {
      toast.success(editingBranch ? 'Branch updated' : 'Branch created');
      setDialogOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['branches'] });
      await refreshProfile();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to save branch')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => branchesApi.delete(id),
    onSuccess: async () => {
      toast.success('Branch deleted');
      await queryClient.invalidateQueries({ queryKey: ['branches'] });
      await refreshProfile();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to delete branch')),
  });

  const branches = branchesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Branches & Outlets"
        description="Manage physical shop locations, invoice code prefixes, and contact details."
        actions={
          canManage ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add Branch
            </Button>
          ) : null
        }
      />

      {branchesQuery.isLoading ? (
        <TableSkeleton rows={3} columns={5} />
      ) : branches.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No branches found"
          description="Create your shop outlets to separate stock levels and POS invoices."
        />
      ) : (
        <div className="rounded-lg border bg-card p-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Branch Name</TableHead>
                <TableHead>Code</TableHead>
                <TableHead>Address</TableHead>
                <TableHead>Phone</TableHead>
                {canManage ? <TableHead>Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {branches.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{b.name}</span>
                      {b.is_main ? <Badge variant="success">Main</Badge> : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{b.code}</Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {b.address || '—'}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{b.phone || '—'}</TableCell>
                  {canManage ? (
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEdit(b)}
                          title="Edit branch"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        {!b.is_main ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => deleteMutation.mutate(b.id)}
                            title="Delete branch"
                            className="text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingBranch ? 'Edit Branch' : 'Add Branch'}</DialogTitle>
            <DialogDescription>
              Branch code is used on invoice numbers and stock transfer routes.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="branch-name">Branch Name</Label>
                <Input id="branch-name" placeholder="Uttara Outlet" {...form.register('name')} />
                {form.formState.errors.name ? (
                  <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="branch-code">Branch Code</Label>
                <Input id="branch-code" placeholder="UTT" {...form.register('code')} />
                {form.formState.errors.code ? (
                  <p className="text-xs text-destructive">{form.formState.errors.code.message}</p>
                ) : null}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="branch-phone">Phone (optional)</Label>
                <Input id="branch-phone" {...form.register('phone')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="branch-address">Address (optional)</Label>
                <Input id="branch-address" {...form.register('address')} />
              </div>
            </div>

            {!editingBranch ? (
              <div className="flex items-center justify-between rounded-md border p-3">
                <div>
                  <Label htmlFor="branch-isMain">Set as Main Branch</Label>
                  <p className="text-xs text-muted-foreground">
                    Promotes this outlet to be the primary shop branch.
                  </p>
                </div>
                <Switch
                  id="branch-isMain"
                  checked={form.watch('isMain')}
                  onCheckedChange={(checked) => form.setValue('isMain', checked)}
                />
              </div>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending
                  ? 'Saving...'
                  : editingBranch
                    ? 'Save Changes'
                    : 'Create Branch'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
