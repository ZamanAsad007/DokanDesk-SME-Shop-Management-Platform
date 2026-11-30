import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Permission, Role } from '@dokandesk/shared';
import { KeyRound, Pencil, Plus, UserX, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { branchesApi, usersApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { StaffUser } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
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

const STAFF_ROLES: Array<Exclude<Role, 'OWNER'>> = [
  Role.MANAGER,
  Role.CASHIER,
  Role.ACCOUNTANT,
  Role.STOREKEEPER,
];

const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(128),
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(8, 'Minimum 8 characters'),
  role: z.enum([Role.MANAGER, Role.CASHIER, Role.ACCOUNTANT, Role.STOREKEEPER]),
  phone: z.string().trim().max(32).optional(),
  managerPin: z.string().trim().optional(),
});

export function UsersSettingsPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.USERS_MANAGE);
  const canViewBranches = hasPermission(Permission.BRANCHES_VIEW);

  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);

  const [editingUser, setEditingUser] = useState<StaffUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<Role>(Role.CASHIER);
  const [editStatus, setEditStatus] = useState<'ACTIVE' | 'INACTIVE' | 'SUSPENDED'>('ACTIVE');
  const [editBranchIds, setEditBranchIds] = useState<string[]>([]);

  const [pinUser, setPinUser] = useState<StaffUser | null>(null);
  const [managerPinInput, setManagerPinInput] = useState('');

  const usersQuery = useQuery({
    queryKey: ['users', 'list', page],
    queryFn: () => usersApi.list({ page, limit: 20 }),
  });

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: canViewBranches,
  });

  const createForm = useForm<z.infer<typeof createUserSchema>>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      role: Role.CASHIER,
      phone: '',
      managerPin: '',
    },
  });

  const createMutation = useMutation({
    mutationFn: (values: z.infer<typeof createUserSchema>) =>
      usersApi.create({
        ...values,
        phone: values.phone || undefined,
        managerPin: values.managerPin || undefined,
        branchIds: selectedBranches.length > 0 ? selectedBranches : undefined,
      }),
    onSuccess: () => {
      toast.success('Staff member created');
      setCreateOpen(false);
      createForm.reset();
      setSelectedBranches([]);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create user')),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      usersApi.update(editingUser!.id, {
        name: editName.trim(),
        role: editRole,
        status: editStatus,
        branchIds: editBranchIds,
      }),
    onSuccess: () => {
      toast.success('Staff member updated');
      setEditingUser(null);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update user')),
  });

  const pinMutation = useMutation({
    mutationFn: () => usersApi.setManagerPin(pinUser!.id, managerPinInput),
    onSuccess: () => {
      toast.success('Manager PIN updated');
      setPinUser(null);
      setManagerPinInput('');
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update PIN')),
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => usersApi.deactivate(id),
    onSuccess: () => {
      toast.success('User deactivated');
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to deactivate user')),
  });

  const openEditModal = (u: StaffUser) => {
    setEditingUser(u);
    setEditName(u.name);
    setEditRole(u.role);
    setEditStatus(u.status);
    setEditBranchIds(u.branches.map((b) => b.id));
  };

  const toggleBranch = (list: string[], setList: (next: string[]) => void, branchId: string) => {
    setList(list.includes(branchId) ? list.filter((id) => id !== branchId) : [...list, branchId]);
  };

  const users = usersQuery.data?.users ?? [];
  const branches = branchesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff & Roles"
        description="Manage team accounts, RBAC roles, branch access, and Manager override PINs."
        actions={
          canManage ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Invite Staff Member
            </Button>
          ) : null
        }
      />

      {usersQuery.isLoading ? (
        <TableSkeleton rows={5} columns={5} />
      ) : users.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No staff users found"
          description="Add cashiers, storekeepers, accountants, or managers for your branches."
        />
      ) : (
        <div className="rounded-lg border bg-card p-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Staff Member</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Branches</TableHead>
                <TableHead>Status</TableHead>
                {canManage ? <TableHead>Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell>
                    <p className="font-medium">{u.name}</p>
                    <p className="text-xs text-muted-foreground">{u.email}</p>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{u.role}</Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {u.branches.length > 0
                      ? u.branches.map((b) => b.name).join(', ')
                      : 'No branch assigned'}
                  </TableCell>
                  <TableCell>
                    <Badge variant={u.status === 'ACTIVE' ? 'success' : 'secondary'}>
                      {u.status}
                    </Badge>
                  </TableCell>
                  {canManage ? (
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEditModal(u)}
                          title="Edit role & branches"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        {(u.role === Role.OWNER || u.role === Role.MANAGER) ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              setPinUser(u);
                              setManagerPinInput('');
                            }}
                            title="Set Manager PIN"
                          >
                            <KeyRound className="h-4 w-4" />
                          </Button>
                        ) : null}
                        {u.role !== Role.OWNER && u.status === 'ACTIVE' ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => deactivateMutation.mutate(u.id)}
                            title="Deactivate user"
                            className="text-destructive hover:text-destructive"
                          >
                            <UserX className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="mt-4">
            <PaginationControls meta={usersQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}

      {/* Create Staff Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite Staff Member</DialogTitle>
            <DialogDescription>
              Create a user account with role-based permissions and branch assignments.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={createForm.handleSubmit((values) => createMutation.mutate(values))}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="staff-name">Full Name</Label>
                <Input id="staff-name" {...createForm.register('name')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="staff-email">Email</Label>
                <Input id="staff-email" type="email" {...createForm.register('email')} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="staff-password">Initial Password</Label>
                <Input id="staff-password" type="password" {...createForm.register('password')} />
              </div>
              <div className="space-y-1.5">
                <Label>Role</Label>
                <Select
                  value={createForm.watch('role')}
                  onValueChange={(val) =>
                    createForm.setValue('role', val as Exclude<Role, 'OWNER'>)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STAFF_ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="staff-phone">Phone (optional)</Label>
                <Input id="staff-phone" {...createForm.register('phone')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="staff-pin">Manager PIN (optional)</Label>
                <Input
                  id="staff-pin"
                  type="password"
                  placeholder="4-16 digits"
                  {...createForm.register('managerPin')}
                />
              </div>
            </div>

            {branches.length > 0 ? (
              <div className="space-y-2">
                <Label>Assigned Branches</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {branches.map((b) => (
                    <label
                      key={b.id}
                      className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={selectedBranches.includes(b.id)}
                        onChange={() => toggleBranch(selectedBranches, setSelectedBranches, b.id)}
                      />
                      <span>
                        {b.name} ({b.code})
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Create Staff'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Staff Dialog */}
      <Dialog
        open={Boolean(editingUser)}
        onOpenChange={(open) => {
          if (!open) setEditingUser(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Staff Member</DialogTitle>
            <DialogDescription>{editingUser?.email}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="edit-name">Name</Label>
              <Input
                id="edit-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Role</Label>
                <Select
                  value={editRole}
                  disabled={editingUser?.role === Role.OWNER}
                  onValueChange={(val) => setEditRole(val as Role)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.values(Role).map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Status</Label>
                <Select
                  value={editStatus}
                  disabled={editingUser?.role === Role.OWNER}
                  onValueChange={(val: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED') => setEditStatus(val)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ACTIVE">ACTIVE</SelectItem>
                    <SelectItem value="INACTIVE">INACTIVE</SelectItem>
                    <SelectItem value="SUSPENDED">SUSPENDED</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {branches.length > 0 ? (
              <div className="space-y-2">
                <Label>Assigned Branches</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {branches.map((b) => (
                    <label
                      key={b.id}
                      className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={editBranchIds.includes(b.id)}
                        onChange={() => toggleBranch(editBranchIds, setEditBranchIds, b.id)}
                      />
                      <span>
                        {b.name} ({b.code})
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditingUser(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Set Manager PIN Dialog */}
      <Dialog
        open={Boolean(pinUser)}
        onOpenChange={(open) => {
          if (!open) setPinUser(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Set Manager PIN</DialogTitle>
            <DialogDescription>
              Used by {pinUser?.name} to authorize POS voids and discount overrides.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              pinMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="mgr-pin">New PIN (4-16 characters)</Label>
              <Input
                id="mgr-pin"
                type="password"
                minLength={4}
                maxLength={16}
                value={managerPinInput}
                onChange={(e) => setManagerPinInput(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPinUser(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={managerPinInput.trim().length < 4 || pinMutation.isPending}
              >
                {pinMutation.isPending ? 'Updating...' : 'Save PIN'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
