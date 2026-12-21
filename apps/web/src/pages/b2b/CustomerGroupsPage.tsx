import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { b2bApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { CustomerGroup } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { Badge } from '@/components/ui/badge';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export function CustomerGroupsPage() {
  const { hasAnyPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasAnyPermission([Permission.PRICELISTS_MANAGE, Permission.CUSTOMERS_MANAGE]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerGroup | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [defaultTerms, setDefaultTerms] = useState('0');
  const [isDefault, setIsDefault] = useState(false);
  const [isActive, setIsActive] = useState(true);

  const groupsQuery = useQuery({
    queryKey: ['b2b', 'customer-groups'],
    queryFn: () => b2bApi.listCustomerGroups({ limit: 100 }),
  });

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCode('');
    setDescription('');
    setDefaultTerms('0');
    setIsDefault(false);
    setIsActive(true);
    setDialogOpen(true);
  };

  const openEdit = (group: CustomerGroup) => {
    setEditing(group);
    setName(group.name);
    setCode(group.code);
    setDescription(group.description ?? '');
    setDefaultTerms(String(group.default_credit_terms_days ?? 0));
    setIsDefault(group.is_default);
    setIsActive(group.is_active);
    setDialogOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        code: code.trim().toUpperCase(),
        description: description.trim() || null,
        defaultCreditTermsDays: Math.max(0, Number(defaultTerms) || 0),
        isDefault,
        isActive,
      };
      if (!payload.name || !payload.code) {
        throw new Error('Group name and code are required');
      }
      if (editing) {
        return b2bApi.updateCustomerGroup(editing.id, payload);
      }
      return b2bApi.createCustomerGroup(payload);
    },
    onSuccess: () => {
      toast.success(editing ? 'Customer group updated' : 'Customer group created');
      void queryClient.invalidateQueries({ queryKey: ['b2b', 'customer-groups'] });
      setDialogOpen(false);
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to save customer group')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => b2bApi.deleteCustomerGroup(id),
    onSuccess: () => {
      toast.success('Customer group removed');
      void queryClient.invalidateQueries({ queryKey: ['b2b', 'customer-groups'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to remove customer group')),
  });

  const groups = groupsQuery.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Groups"
        description="Segment buyers into Retail, Wholesale, or Dealer tiers with default Net credit terms."
        actions={
          canManage ? (
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              New Customer Group
            </Button>
          ) : undefined
        }
      />

      {groupsQuery.isLoading ? (
        <TableSkeleton rows={4} columns={6} />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No customer groups yet"
          description="Create groups like Retail, Wholesale, and Dealer to power tiered price lists and default Net 15/30 credit terms."
          action={
            canManage ? (
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Create Group
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Group Name</TableHead>
                <TableHead>Code</TableHead>
                <TableHead>Default Credit Terms</TableHead>
                <TableHead className="text-right">Customers</TableHead>
                <TableHead className="text-right">Price Lists</TableHead>
                <TableHead>Status</TableHead>
                {canManage && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((grp) => (
                <TableRow key={grp.id}>
                  <TableCell>
                    <div className="flex items-center gap-2 font-medium">
                      <span>{grp.name}</span>
                      {grp.is_default ? <Badge variant="secondary">Default</Badge> : null}
                    </div>
                    {grp.description ? (
                      <p className="text-xs text-muted-foreground">{grp.description}</p>
                    ) : null}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{grp.code}</TableCell>
                  <TableCell>
                    {grp.default_credit_terms_days > 0 ? (
                      <Badge variant="outline">Net {grp.default_credit_terms_days} days</Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">Immediate (Net 0)</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">{grp._count?.customers ?? 0}</TableCell>
                  <TableCell className="text-right">{grp._count?.price_lists ?? 0}</TableCell>
                  <TableCell>
                    <Badge variant={grp.is_active ? 'success' : 'secondary'}>
                      {grp.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  </TableCell>
                  {canManage && (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" onClick={() => openEdit(grp)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => deleteMutation.mutate(grp.id)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Customer Group' : 'New Customer Group'}</DialogTitle>
            <DialogDescription>
              Configure group code, credit terms, and default assignment.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="grp-name">Name *</Label>
                <Input
                  id="grp-name"
                  placeholder="Wholesale"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="grp-code">Code *</Label>
                <Input
                  id="grp-code"
                  placeholder="WHOLESALE"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="grp-terms">Default Credit Terms (Days)</Label>
              <Input
                id="grp-terms"
                type="number"
                min="0"
                max="365"
                value={defaultTerms}
                onChange={(e) => setDefaultTerms(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="grp-desc">Description</Label>
              <Textarea
                id="grp-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between">
              <Label htmlFor="grp-default">Default group</Label>
              <Switch id="grp-default" checked={isDefault} onCheckedChange={setIsDefault} />
            </div>

            <div className="flex items-center justify-between">
              <Label htmlFor="grp-active">Active</Label>
              <Switch id="grp-active" checked={isActive} onCheckedChange={setIsActive} />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
              {saveMutation.isPending ? 'Saving...' : 'Save Group'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
