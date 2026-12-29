import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChartAccountType, Permission } from '@dokandesk/shared';
import { Layers, Pencil, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { accountingApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { ChartOfAccountRecord } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { MoneyDisplay } from '@/components/shared/money-display';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const TYPE_BADGE_MAP: Record<ChartAccountType, 'default' | 'secondary' | 'outline'> = {
  ASSET: 'default',
  LIABILITY: 'secondary',
  EQUITY: 'outline',
  REVENUE: 'default',
  EXPENSE: 'secondary',
};

export function ChartOfAccountsPage() {
  const { tenant, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = tenant?.currency ?? 'BDT';
  const canManage = hasPermission(Permission.ACCOUNTING_JOURNAL);

  const [typeFilter, setTypeFilter] = useState<'ALL' | ChartAccountType>('ALL');
  const [search, setSearch] = useState('');

  // Create Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<ChartAccountType>(ChartAccountType.EXPENSE);
  const [description, setDescription] = useState('');

  // Edit Dialog
  const [editTarget, setEditTarget] = useState<ChartOfAccountRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editActive, setEditActive] = useState(true);

  const coaQuery = useQuery({
    queryKey: ['accounting', 'coa', { typeFilter, search }],
    queryFn: () =>
      accountingApi.listChartOfAccounts({
        type: typeFilter === 'ALL' ? undefined : typeFilter,
        search: search.trim() || undefined,
      }),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      accountingApi.createChartAccount({
        code: code.trim(),
        name: name.trim(),
        type,
        description: description.trim() || null,
      }),
    onSuccess: () => {
      toast.success('Chart account created');
      setCreateOpen(false);
      setCode('');
      setName('');
      setDescription('');
      queryClient.invalidateQueries({ queryKey: ['accounting', 'coa'] });
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editTarget) throw new Error('No account selected');
      return accountingApi.updateChartAccount(editTarget.id, {
        name: editName.trim(),
        description: editDesc.trim() || null,
        isActive: editTarget.is_system ? undefined : editActive,
      });
    },
    onSuccess: () => {
      toast.success('Chart account updated');
      setEditTarget(null);
      queryClient.invalidateQueries({ queryKey: ['accounting', 'coa'] });
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const accounts = coaQuery.data ?? [];

  const totalsByType = accounts.reduce(
    (acc, item) => {
      acc[item.type] = (acc[item.type] ?? 0) + item.netBalancePaisa;
      return acc;
    },
    {} as Record<string, number>,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Chart of Accounts"
        description="Standardized double-entry general ledger accounts with live net balances."
        actions={
          canManage ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              New Account
            </Button>
          ) : null
        }
      />

      <div className="grid gap-4 md:grid-cols-5">
        {(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'] as const).map((t) => (
          <Card key={t}>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium uppercase text-muted-foreground">{t}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-xl font-bold">
                <MoneyDisplay paisa={totalsByType[t] ?? 0} currency={currency} />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by code or account name..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select
              value={typeFilter}
              onValueChange={(v) => setTypeFilter(v as 'ALL' | ChartAccountType)}
            >
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Account Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Types</SelectItem>
                <SelectItem value={ChartAccountType.ASSET}>Assets</SelectItem>
                <SelectItem value={ChartAccountType.LIABILITY}>Liabilities</SelectItem>
                <SelectItem value={ChartAccountType.EQUITY}>Equity</SelectItem>
                <SelectItem value={ChartAccountType.REVENUE}>Revenue</SelectItem>
                <SelectItem value={ChartAccountType.EXPENSE}>Expenses</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {coaQuery.isLoading ? (
            <TableSkeleton rows={8} columns={7} />
          ) : accounts.length === 0 ? (
            <EmptyState
              icon={Layers}
              title="No accounts match filter"
              description="Try clearing your search or type filter."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Account Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Normal</TableHead>
                  <TableHead className="text-right">Debits</TableHead>
                  <TableHead className="text-right">Credits</TableHead>
                  <TableHead className="text-right">Net Balance</TableHead>
                  <TableHead>Status</TableHead>
                  {canManage && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {accounts.map((acc) => (
                  <TableRow key={acc.id}>
                    <TableCell className="font-mono text-xs font-semibold">{acc.code}</TableCell>
                    <TableCell>
                      <div className="font-medium">{acc.name}</div>
                      {acc.description && (
                        <div className="text-xs text-muted-foreground">{acc.description}</div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={TYPE_BADGE_MAP[acc.type as ChartAccountType] ?? 'outline'}>
                        {acc.type}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">{acc.normal_balance}</TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      <MoneyDisplay paisa={acc.debitPaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      <MoneyDisplay paisa={acc.creditPaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      <MoneyDisplay paisa={acc.netBalancePaisa} currency={currency} />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Badge variant={acc.is_active ? 'default' : 'secondary'}>
                          {acc.is_active ? 'Active' : 'Inactive'}
                        </Badge>
                        {acc.is_system && <Badge variant="outline">System</Badge>}
                      </div>
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditTarget(acc);
                            setEditName(acc.name);
                            setEditDesc(acc.description ?? '');
                            setEditActive(acc.is_active);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Chart Account</DialogTitle>
            <DialogDescription>Add a custom general ledger account for your shop.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="coa-code">Account Code</Label>
                <Input
                  id="coa-code"
                  placeholder="e.g. 5150"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Account Type</Label>
                <Select value={type} onValueChange={(v) => setType(v as ChartAccountType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ChartAccountType.ASSET}>ASSET</SelectItem>
                    <SelectItem value={ChartAccountType.LIABILITY}>LIABILITY</SelectItem>
                    <SelectItem value={ChartAccountType.EQUITY}>EQUITY</SelectItem>
                    <SelectItem value={ChartAccountType.REVENUE}>REVENUE</SelectItem>
                    <SelectItem value={ChartAccountType.EXPENSE}>EXPENSE</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="coa-name">Account Name</Label>
              <Input
                id="coa-name"
                placeholder="e.g. Marketing & Digital Ads"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="coa-desc">Description</Label>
              <Textarea
                id="coa-desc"
                placeholder="Optional description..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={createMutation.isPending || !code.trim() || !name.trim()}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? 'Creating...' : 'Create Account'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editTarget)} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Account {editTarget?.code}</DialogTitle>
            <DialogDescription>Update account name, description, or active status.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Account Name</Label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
            </div>
            {editTarget && !editTarget.is_system && (
              <div className="flex items-center justify-between">
                <Label>Active</Label>
                <Switch checked={editActive} onCheckedChange={setEditActive} />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={updateMutation.isPending || !editName.trim()}
              onClick={() => updateMutation.mutate()}
            >
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
