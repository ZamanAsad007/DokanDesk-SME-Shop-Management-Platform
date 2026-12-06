import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  MoneyAccountType,
  Permission,
  toPaisa,
} from '@dokandesk/shared';
import {
  ArrowLeftRight,
  Building,
  History,
  Landmark,
  Plus,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { accountsApi, branchesApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';
import type { MoneyAccount } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { MoneyDisplay } from '@/components/shared/money-display';
import { PaginationControls } from '@/components/shared/pagination-controls';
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

function accountIcon(type: MoneyAccountType) {
  switch (type) {
    case MoneyAccountType.CASH:
      return Wallet;
    case MoneyAccountType.BANK:
      return Landmark;
    case MoneyAccountType.MOBILE_MONEY:
      return Smartphone;
  }
}

export function AccountsPage() {
  const { tenant, activeBranchId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = tenant?.currency ?? 'BDT';
  const canManage = hasPermission(Permission.ACCOUNTS_MANAGE);

  const [typeFilter, setTypeFilter] = useState<'ALL' | MoneyAccountType>('ALL');

  // Create Account Dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<MoneyAccountType>(MoneyAccountType.CASH);
  const [accBranchId, setAccBranchId] = useState<string>(activeBranchId ?? 'NONE');
  const [accProvider, setAccProvider] = useState('');
  const [accNumber, setAccNumber] = useState('');
  const [accOpeningBalance, setAccOpeningBalance] = useState('0');
  const [accDefault, setAccDefault] = useState(false);

  // Transfer Dialog
  const [transferOpen, setTransferOpen] = useState(false);
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNotes, setTransferNotes] = useState('');

  // Manual Transaction Dialog
  const [txTarget, setTxTarget] = useState<MoneyAccount | null>(null);
  const [txType, setTxType] = useState<'DEPOSIT' | 'WITHDRAWAL' | 'ADJUSTMENT'>(
    AccountTransactionType.DEPOSIT,
  );
  const [txDirection, setTxDirection] = useState<AccountTransactionDirection>(
    AccountTransactionDirection.INFLOW,
  );
  const [txAmount, setTxAmount] = useState('');
  const [txNotes, setTxNotes] = useState('');

  // Ledger Drawer/Dialog
  const [ledgerAccount, setLedgerAccount] = useState<MoneyAccount | null>(null);
  const [ledgerPage, setLedgerPage] = useState(1);

  const accountsQuery = useQuery({
    queryKey: ['accounts', 'money-accounts', { typeFilter }],
    queryFn: () =>
      accountsApi.listMoneyAccounts({
        type: typeFilter === 'ALL' ? undefined : typeFilter,
      }),
  });

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: hasPermission(Permission.BRANCHES_VIEW),
  });

  const ledgerQuery = useQuery({
    queryKey: ['accounts', 'transactions', ledgerAccount?.id, ledgerPage],
    queryFn: () =>
      accountsApi.listAccountTransactions(ledgerAccount!.id, {
        page: ledgerPage,
        limit: 15,
      }),
    enabled: Boolean(ledgerAccount),
  });

  const accounts = accountsQuery.data?.accounts ?? [];
  const summary = accountsQuery.data?.summary;
  const activeAccounts = accounts.filter((a) => a.is_active);

  const createMutation = useMutation({
    mutationFn: () =>
      accountsApi.createMoneyAccount({
        name: accName.trim(),
        type: accType,
        branchId: accBranchId === 'NONE' ? null : accBranchId,
        provider: accProvider.trim() || null,
        accountNumber: accNumber.trim() || null,
        openingBalancePaisa: toPaisa(Number(accOpeningBalance) || 0),
        isDefault: accDefault,
      }),
    onSuccess: (created) => {
      toast.success(`Account "${created.name}" created`);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      setCreateOpen(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to create money account'));
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (acc: MoneyAccount) =>
      accountsApi.updateMoneyAccount(acc.id, { isActive: !acc.is_active }),
    onSuccess: (updated) => {
      toast.success(
        `Account "${updated.name}" ${updated.is_active ? 'activated' : 'deactivated'}`,
      );
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to update account'));
    },
  });

  const transferMutation = useMutation({
    mutationFn: () =>
      accountsApi.transferBetweenAccounts({
        fromAccountId,
        toAccountId,
        amountPaisa: toPaisa(Number(transferAmount) || 0),
        branchId: activeBranchId ?? null,
        notes: transferNotes.trim() || null,
      }),
    onSuccess: () => {
      toast.success('Funds transferred atomically');
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      setTransferOpen(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to transfer funds'));
    },
  });

  const manualTxMutation = useMutation({
    mutationFn: () => {
      if (!txTarget) throw new Error('No account selected');
      return accountsApi.recordManualTransaction(txTarget.id, {
        type: txType,
        direction: txType === AccountTransactionType.ADJUSTMENT ? txDirection : undefined,
        amountPaisa: toPaisa(Number(txAmount) || 0),
        notes: txNotes.trim() || null,
      });
    },
    onSuccess: () => {
      toast.success('Account transaction posted');
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      setTxTarget(null);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to post transaction'));
    },
  });

  const openTransferDialog = () => {
    setFromAccountId(activeAccounts[0]?.id ?? '');
    setToAccountId(activeAccounts[1]?.id ?? activeAccounts[0]?.id ?? '');
    setTransferAmount('');
    setTransferNotes('');
    setTransferOpen(true);
  };

  const openCreateDialog = () => {
    setAccName('');
    setAccType(MoneyAccountType.CASH);
    setAccBranchId(activeBranchId ?? 'NONE');
    setAccProvider('');
    setAccNumber('');
    setAccOpeningBalance('0');
    setAccDefault(false);
    setCreateOpen(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Money Accounts"
        description="Manage Cash, Bank, and Mobile Money accounts with append-only ledgers and atomic transfers."
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={activeAccounts.length < 2}
                onClick={openTransferDialog}
              >
                <ArrowLeftRight className="h-4 w-4" />
                Transfer Funds
              </Button>
              <Button size="sm" onClick={openCreateDialog}>
                <Plus className="h-4 w-4" />
                Add Account
              </Button>
            </div>
          ) : null
        }
      />

      {/* Balance Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Balance</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-primary">
              <MoneyDisplay paisa={summary?.totalBalancePaisa ?? 0} currency={currency} />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Cash in Hand</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              <MoneyDisplay paisa={summary?.cashTotalPaisa ?? 0} currency={currency} />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Bank Accounts</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              <MoneyDisplay paisa={summary?.bankTotalPaisa ?? 0} currency={currency} />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Mobile Money</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              <MoneyDisplay paisa={summary?.mobileMoneyTotalPaisa ?? 0} currency={currency} />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Type Filter */}
      <div className="flex flex-wrap items-center gap-2">
        {(['ALL', MoneyAccountType.CASH, MoneyAccountType.BANK, MoneyAccountType.MOBILE_MONEY] as const).map(
          (t) => (
            <Button
              key={t}
              size="sm"
              variant={typeFilter === t ? 'default' : 'outline'}
              onClick={() => setTypeFilter(t)}
            >
              {t === 'ALL' ? 'All Types' : t.replace('_', ' ')}
            </Button>
          ),
        )}
      </div>

      {/* Accounts Table */}
      {accountsQuery.isLoading ? (
        <TableSkeleton rows={4} columns={6} />
      ) : accounts.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No money accounts found"
          description="Add a Cash, Bank, or Mobile Money account to track balances."
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Current Balance</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((acc) => {
                const Icon = accountIcon(acc.type);
                return (
                  <TableRow key={acc.id}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 text-muted-foreground" />
                        <div>
                          <div className="flex items-center gap-1.5 font-medium text-foreground">
                            <span>{acc.name}</span>
                            {acc.is_default ? (
                              <Badge variant="secondary" className="text-[10px]">
                                Default
                              </Badge>
                            ) : null}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {acc.provider || acc.type}
                            {acc.account_number ? ` · ${acc.account_number}` : ''}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{acc.type.replace('_', ' ')}</Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {acc.branch ? (
                        <span className="inline-flex items-center gap-1">
                          <Building className="h-3.5 w-3.5" />
                          {acc.branch.name}
                        </span>
                      ) : (
                        'Shop-wide'
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={acc.is_active ? 'success' : 'secondary'}>
                        {acc.is_active ? 'Active' : 'Inactive'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      <MoneyDisplay
                        paisa={acc.current_balance_paisa}
                        currency={currency}
                        className={acc.current_balance_paisa < 0 ? 'text-destructive' : ''}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setLedgerPage(1);
                            setLedgerAccount(acc);
                          }}
                        >
                          <History className="h-3.5 w-3.5" />
                          Ledger
                        </Button>
                        {canManage && acc.is_active ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setTxType(AccountTransactionType.DEPOSIT);
                              setTxDirection(AccountTransactionDirection.INFLOW);
                              setTxAmount('');
                              setTxNotes('');
                              setTxTarget(acc);
                            }}
                          >
                            Deposit / Withdraw
                          </Button>
                        ) : null}
                        {canManage ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => toggleActiveMutation.mutate(acc)}
                          >
                            {acc.is_active ? 'Disable' : 'Enable'}
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Create Money Account Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add Money Account</DialogTitle>
            <DialogDescription>Create a new cash drawer, bank, or mobile money wallet.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="acc-name">Account Name *</Label>
              <Input
                id="acc-name"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="e.g. Dutch-Bangla Bank"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="acc-type">Type *</Label>
                <Select value={accType} onValueChange={(v) => setAccType(v as MoneyAccountType)}>
                  <SelectTrigger id="acc-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={MoneyAccountType.CASH}>Cash</SelectItem>
                    <SelectItem value={MoneyAccountType.BANK}>Bank</SelectItem>
                    <SelectItem value={MoneyAccountType.MOBILE_MONEY}>Mobile Money</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="acc-open">Opening Balance ({currency})</Label>
                <Input
                  id="acc-open"
                  type="number"
                  step="0.01"
                  min="0"
                  value={accOpeningBalance}
                  onChange={(e) => setAccOpeningBalance(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="acc-provider">Provider</Label>
                <Input
                  id="acc-provider"
                  value={accProvider}
                  onChange={(e) => setAccProvider(e.target.value)}
                  placeholder="e.g. bKash, DBBL"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="acc-num">Account Number</Label>
                <Input
                  id="acc-num"
                  value={accNumber}
                  onChange={(e) => setAccNumber(e.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="acc-branch">Branch Scope</Label>
              <Select value={accBranchId} onValueChange={setAccBranchId}>
                <SelectTrigger id="acc-branch">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Shop-wide</SelectItem>
                  {(branchesQuery.data ?? []).map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <Switch id="acc-default" checked={accDefault} onCheckedChange={setAccDefault} />
              <Label htmlFor="acc-default" className="text-sm">
                Set as default account for this type
              </Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!accName.trim() || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? 'Creating...' : 'Create Account'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Transfer Funds Dialog */}
      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Transfer Between Accounts</DialogTitle>
            <DialogDescription>
              Atomically moves funds with paired TRANSFER_OUT and TRANSFER_IN ledger rows.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="tx-from">From Account *</Label>
              <Select value={fromAccountId} onValueChange={setFromAccountId}>
                <SelectTrigger id="tx-from">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {activeAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tx-to">To Account *</Label>
              <Select value={toAccountId} onValueChange={setToAccountId}>
                <SelectTrigger id="tx-to">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {activeAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tx-transfer-amt">Amount ({currency}) *</Label>
              <Input
                id="tx-transfer-amt"
                type="number"
                step="0.01"
                min="0.01"
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tx-transfer-notes">Notes</Label>
              <Textarea
                id="tx-transfer-notes"
                rows={2}
                value={transferNotes}
                onChange={(e) => setTransferNotes(e.target.value)}
                placeholder="e.g. End of day cash deposit to bank"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTransferOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                !fromAccountId ||
                !toAccountId ||
                fromAccountId === toAccountId ||
                (Number(transferAmount) || 0) <= 0 ||
                transferMutation.isPending
              }
              onClick={() => transferMutation.mutate()}
            >
              {transferMutation.isPending ? 'Transferring...' : 'Confirm Transfer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual Deposit / Withdrawal / Adjustment Dialog */}
      <Dialog open={Boolean(txTarget)} onOpenChange={(o) => !o && setTxTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record Transaction · {txTarget?.name}</DialogTitle>
            <DialogDescription>
              Current balance:{' '}
              <MoneyDisplay paisa={txTarget?.current_balance_paisa ?? 0} currency={currency} />
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="manual-tx-type">Transaction Type</Label>
              <Select
                value={txType}
                onValueChange={(v) => setTxType(v as 'DEPOSIT' | 'WITHDRAWAL' | 'ADJUSTMENT')}
              >
                <SelectTrigger id="manual-tx-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AccountTransactionType.DEPOSIT}>Deposit (Inflow)</SelectItem>
                  <SelectItem value={AccountTransactionType.WITHDRAWAL}>
                    Withdrawal (Outflow)
                  </SelectItem>
                  <SelectItem value={AccountTransactionType.ADJUSTMENT}>Adjustment</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {txType === AccountTransactionType.ADJUSTMENT ? (
              <div className="space-y-1.5">
                <Label htmlFor="manual-tx-dir">Adjustment Direction</Label>
                <Select
                  value={txDirection}
                  onValueChange={(v) => setTxDirection(v as AccountTransactionDirection)}
                >
                  <SelectTrigger id="manual-tx-dir">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AccountTransactionDirection.INFLOW}>Inflow (+)</SelectItem>
                    <SelectItem value={AccountTransactionDirection.OUTFLOW}>Outflow (-)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="manual-tx-amount">Amount ({currency}) *</Label>
              <Input
                id="manual-tx-amount"
                type="number"
                step="0.01"
                min="0.01"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="manual-tx-notes">Notes</Label>
              <Textarea
                id="manual-tx-notes"
                rows={2}
                value={txNotes}
                onChange={(e) => setTxNotes(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTxTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={(Number(txAmount) || 0) <= 0 || manualTxMutation.isPending}
              onClick={() => manualTxMutation.mutate()}
            >
              {manualTxMutation.isPending ? 'Posting...' : 'Post Entry'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Account Ledger Dialog */}
      <Dialog open={Boolean(ledgerAccount)} onOpenChange={(o) => !o && setLedgerAccount(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Account Ledger · {ledgerAccount?.name}</DialogTitle>
            <DialogDescription>
              Append-only transaction history. Current balance:{' '}
              <MoneyDisplay paisa={ledgerAccount?.current_balance_paisa ?? 0} currency={currency} />
            </DialogDescription>
          </DialogHeader>
          {ledgerQuery.isLoading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : (ledgerQuery.data?.data ?? []).length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No ledger transactions posted yet.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="max-h-[380px] overflow-y-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Notes</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead className="text-right">Balance After</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ledgerQuery.data?.data.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTime(entry.occurred_at)}
                        </TableCell>
                        <TableCell>
                          <Badge variant={entry.direction === 'INFLOW' ? 'success' : 'secondary'}>
                            {entry.type}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">{entry.notes || entry.reference_type || '—'}</TableCell>
                        <TableCell
                          className={`text-right font-medium ${
                            entry.direction === 'INFLOW' ? 'text-emerald-600' : 'text-destructive'
                          }`}
                        >
                          {entry.direction === 'INFLOW' ? '+' : '-'}
                          <MoneyDisplay paisa={entry.amount_paisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right font-semibold">
                          <MoneyDisplay paisa={entry.balance_after_paisa} currency={currency} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <PaginationControls meta={ledgerQuery.data?.meta} onPageChange={setLedgerPage} />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
