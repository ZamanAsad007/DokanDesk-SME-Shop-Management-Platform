import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExpenseStatus, Permission, toPaisa } from '@dokandesk/shared';
import {
  Ban,
  Download,
  FolderPlus,
  Paperclip,
  Plus,
  Receipt,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { accountsApi, branchesApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate, formatDateTime, triggerBlobDownload } from '@/lib/utils';
import type { Expense, ExpenseCategory } from '@/lib/types';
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

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read attachment file'));
    reader.readAsDataURL(file);
  });
}

export function ExpensesPage() {
  const { tenant, activeBranchId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = tenant?.currency ?? 'BDT';
  const canManage = hasPermission(Permission.EXPENSES_MANAGE);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ExpenseStatus>('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [voidTarget, setVoidTarget] = useState<Expense | null>(null);
  const [detailTarget, setDetailTarget] = useState<Expense | null>(null);

  // Create expense form state
  const [formTitle, setFormTitle] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formAccountId, setFormAccountId] = useState('');
  const [formBranchId, setFormBranchId] = useState(activeBranchId ?? 'NONE');
  const [formAmount, setFormAmount] = useState('');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formVendor, setFormVendor] = useState('');
  const [formRef, setFormRef] = useState('');
  const [formNotes, setFormNotes] = useState('');

  // Category form state
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  // Void form state
  const [voidReason, setVoidReason] = useState('');

  const categoriesQuery = useQuery({
    queryKey: ['accounts', 'expense-categories'],
    queryFn: () => accountsApi.listExpenseCategories({}),
  });

  const accountsQuery = useQuery({
    queryKey: ['accounts', 'money-accounts'],
    queryFn: () => accountsApi.listMoneyAccounts({ isActive: true }),
    enabled: hasPermission(Permission.ACCOUNTS_VIEW),
  });

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: hasPermission(Permission.BRANCHES_VIEW),
  });

  const expensesQuery = useQuery({
    queryKey: [
      'accounts',
      'expenses',
      { search, categoryFilter, accountFilter, statusFilter, startDate, endDate, page },
    ],
    queryFn: () =>
      accountsApi.listExpenses({
        search: search.trim() || undefined,
        categoryId: categoryFilter === 'ALL' ? undefined : categoryFilter,
        moneyAccountId: accountFilter === 'ALL' ? undefined : accountFilter,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        startDate: startDate ? `${startDate}T00:00:00.000Z` : undefined,
        endDate: endDate ? `${endDate}T23:59:59.999Z` : undefined,
        page,
        limit: 20,
      }),
  });

  const activeCategories = (categoriesQuery.data ?? []).filter((c) => c.is_active);
  const activeAccounts = accountsQuery.data?.accounts ?? [];

  const openCreateDialog = () => {
    setFormTitle('');
    setFormCategoryId(activeCategories[0]?.id ?? '');
    setFormAccountId(activeAccounts[0]?.id ?? '');
    setFormBranchId(activeBranchId ?? 'NONE');
    setFormAmount('');
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormVendor('');
    setFormRef('');
    setFormNotes('');
    setCreateOpen(true);
  };

  const createExpenseMutation = useMutation({
    mutationFn: () => {
      const amountPaisa = toPaisa(Number(formAmount) || 0);
      return accountsApi.createExpense({
        categoryId: formCategoryId,
        moneyAccountId: formAccountId,
        branchId: formBranchId === 'NONE' ? null : formBranchId,
        title: formTitle.trim(),
        amountPaisa,
        expenseDate: formDate ? new Date(`${formDate}T12:00:00.000Z`) : undefined,
        vendorName: formVendor.trim() || null,
        referenceNumber: formRef.trim() || null,
        notes: formNotes.trim() || null,
      });
    },
    onSuccess: (created) => {
      toast.success(`Expense ${created.expense_number} recorded`);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      setCreateOpen(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to record expense'));
    },
  });

  const createCategoryMutation = useMutation({
    mutationFn: () =>
      accountsApi.createExpenseCategory({
        name: catName.trim(),
        description: catDesc.trim() || null,
      }),
    onSuccess: (cat) => {
      toast.success(`Category "${cat.name}" added`);
      setCatName('');
      setCatDesc('');
      queryClient.invalidateQueries({ queryKey: ['accounts', 'expense-categories'] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to create category'));
    },
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: (cat: ExpenseCategory) => accountsApi.deleteExpenseCategory(cat.id),
    onSuccess: () => {
      toast.success('Category updated');
      queryClient.invalidateQueries({ queryKey: ['accounts', 'expense-categories'] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to remove category'));
    },
  });

  const voidMutation = useMutation({
    mutationFn: () => {
      if (!voidTarget) throw new Error('No expense selected');
      return accountsApi.voidExpense(voidTarget.id, { reason: voidReason.trim() });
    },
    onSuccess: (updated) => {
      toast.success(`Expense ${updated.expense_number} voided with reversal entry`);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['reports', 'dashboard'] });
      setVoidTarget(null);
      setVoidReason('');
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to void expense'));
    },
  });

  const uploadAttachmentMutation = useMutation({
    mutationFn: async ({ expenseId, file }: { expenseId: string; file: File }) => {
      const base64Data = await readFileAsBase64(file);
      return accountsApi.addExpenseAttachment(expenseId, {
        filename: file.name,
        mimetype: file.type || 'application/octet-stream',
        base64Data,
      });
    },
    onSuccess: async () => {
      toast.success('Receipt attachment uploaded');
      await queryClient.invalidateQueries({ queryKey: ['accounts', 'expenses'] });
      if (detailTarget) {
        const refreshed = await accountsApi.getExpense(detailTarget.id);
        setDetailTarget(refreshed);
      }
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to upload attachment'));
    },
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: ({ expenseId, attachmentId }: { expenseId: string; attachmentId: string }) =>
      accountsApi.deleteExpenseAttachment(expenseId, attachmentId),
    onSuccess: async () => {
      toast.success('Attachment removed');
      await queryClient.invalidateQueries({ queryKey: ['accounts', 'expenses'] });
      if (detailTarget) {
        const refreshed = await accountsApi.getExpense(detailTarget.id);
        setDetailTarget(refreshed);
      }
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to delete attachment'));
    },
  });

  const handleDownloadAttachment = async (expenseId: string, attachmentId: string, name: string) => {
    try {
      const { blob, filename } = await accountsApi.downloadExpenseAttachment(expenseId, attachmentId);
      triggerBlobDownload(blob, filename || name);
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to download attachment'));
    }
  };

  const expenses = expensesQuery.data?.data ?? [];
  const meta = expensesQuery.data?.meta;
  const parsedAmountPaisa = Number(formAmount) > 0 ? toPaisa(Number(formAmount)) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shop Expenses"
        description="Track rent, salaries, utilities, and operating expenses with money account outflows and receipt attachments."
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setCategoriesOpen(true)}>
                <FolderPlus className="h-4 w-4" />
                Categories ({activeCategories.length})
              </Button>
              <Button size="sm" onClick={openCreateDialog}>
                <Plus className="h-4 w-4" />
                Record Expense
              </Button>
            </div>
          ) : null
        }
      />

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Posted Expenses (Filtered)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-destructive">
              <MoneyDisplay paisa={meta?.postedTotalPaisa ?? 0} currency={currency} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{meta?.total ?? 0} matching records</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Active Categories
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tabular-nums">{activeCategories.length}</div>
            <p className="mt-1 text-xs text-muted-foreground">
              {(categoriesQuery.data ?? []).length} total categories
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Cash &amp; Liquid Accounts
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              <MoneyDisplay
                paisa={accountsQuery.data?.summary.totalBalancePaisa ?? 0}
                currency={currency}
              />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {activeAccounts.length} active accounts
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
        <div className="min-w-[200px] flex-1 space-y-1">
          <Label htmlFor="exp-search" className="text-xs">
            Search
          </Label>
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              id="exp-search"
              placeholder="Title, expense #, or vendor..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>
        </div>

        <div className="space-y-1">
          <Label htmlFor="exp-cat" className="text-xs">
            Category
          </Label>
          <Select
            value={categoryFilter}
            onValueChange={(v) => {
              setCategoryFilter(v);
              setPage(1);
            }}
          >
            <SelectTrigger id="exp-cat" className="w-[160px]">
              <SelectValue placeholder="All Categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Categories</SelectItem>
              {(categoriesQuery.data ?? []).map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="exp-acc" className="text-xs">
            Account
          </Label>
          <Select
            value={accountFilter}
            onValueChange={(v) => {
              setAccountFilter(v);
              setPage(1);
            }}
          >
            <SelectTrigger id="exp-acc" className="w-[160px]">
              <SelectValue placeholder="All Accounts" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Accounts</SelectItem>
              {activeAccounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="exp-status" className="text-xs">
            Status
          </Label>
          <Select
            value={statusFilter}
            onValueChange={(v) => {
              setStatusFilter(v as 'ALL' | ExpenseStatus);
              setPage(1);
            }}
          >
            <SelectTrigger id="exp-status" className="w-[130px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All</SelectItem>
              <SelectItem value={ExpenseStatus.POSTED}>Posted</SelectItem>
              <SelectItem value={ExpenseStatus.VOIDED}>Voided</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="exp-from" className="text-xs">
            From
          </Label>
          <Input
            id="exp-from"
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            className="w-[145px]"
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="exp-to" className="text-xs">
            To
          </Label>
          <Input
            id="exp-to"
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
            className="w-[145px]"
          />
        </div>
      </div>

      {/* Table */}
      {expensesQuery.isLoading ? (
        <TableSkeleton rows={6} columns={7} />
      ) : expenses.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No expenses recorded"
          description="Record operating expenses like rent, electricity, or salaries to track net profit."
          action={
            canManage ? (
              <Button size="sm" onClick={openCreateDialog}>
                <Plus className="h-4 w-4" />
                Record Expense
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Expense # / Title</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Paid From</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {expenses.map((exp) => (
                <TableRow key={exp.id}>
                  <TableCell>
                    <p className="font-medium text-foreground">{exp.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {exp.expense_number}
                      {exp.vendor_name ? ` · ${exp.vendor_name}` : ''}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{exp.category?.name ?? '—'}</Badge>
                  </TableCell>
                  <TableCell className="text-sm">{exp.money_account?.name ?? '—'}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatDate(exp.expense_date)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={exp.status === ExpenseStatus.VOIDED ? 'destructive' : 'success'}>
                      {exp.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <MoneyDisplay
                      paisa={exp.amount_paisa}
                      currency={currency}
                      className={exp.status === ExpenseStatus.VOIDED ? 'line-through text-muted-foreground' : ''}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDetailTarget(exp)}
                        aria-label={`Attachments for ${exp.title}`}
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                        {exp.attachments?.length ? exp.attachments.length : ''}
                      </Button>
                      {canManage && exp.status === ExpenseStatus.POSTED ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setVoidReason('');
                            setVoidTarget(exp);
                          }}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Void
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="p-4 pt-2">
            <PaginationControls meta={meta} onPageChange={setPage} />
          </div>
        </div>
      )}

      {/* Record Expense Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Record Shop Expense</DialogTitle>
            <DialogDescription>
              Posts an expense entry and appends an outflow to the selected money account.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="new-exp-title">Expense Title *</Label>
              <Input
                id="new-exp-title"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="e.g. Monthly Shop Rent"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-exp-cat">Category *</Label>
              <Select value={formCategoryId} onValueChange={setFormCategoryId}>
                <SelectTrigger id="new-exp-cat">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {activeCategories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-exp-acc">Paid From Account *</Label>
              <Select value={formAccountId} onValueChange={setFormAccountId}>
                <SelectTrigger id="new-exp-acc">
                  <SelectValue placeholder="Select account" />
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
              <Label htmlFor="new-exp-amount">Amount ({currency}) *</Label>
              <Input
                id="new-exp-amount"
                type="number"
                step="0.01"
                min="0.01"
                value={formAmount}
                onChange={(e) => setFormAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-exp-date">Expense Date</Label>
              <Input
                id="new-exp-date"
                type="date"
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-exp-vendor">Vendor / Payee</Label>
              <Input
                id="new-exp-vendor"
                value={formVendor}
                onChange={(e) => setFormVendor(e.target.value)}
                placeholder="Optional"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-exp-branch">Branch</Label>
              <Select value={formBranchId} onValueChange={setFormBranchId}>
                <SelectTrigger id="new-exp-branch">
                  <SelectValue placeholder="Shop-wide" />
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

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="new-exp-ref">Reference / Voucher #</Label>
              <Input
                id="new-exp-ref"
                value={formRef}
                onChange={(e) => setFormRef(e.target.value)}
                placeholder="Optional receipt or invoice reference"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="new-exp-notes">Notes</Label>
              <Textarea
                id="new-exp-notes"
                rows={2}
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                !formTitle.trim() ||
                !formCategoryId ||
                !formAccountId ||
                parsedAmountPaisa <= 0 ||
                createExpenseMutation.isPending
              }
              onClick={() => createExpenseMutation.mutate()}
            >
              {createExpenseMutation.isPending ? 'Saving...' : 'Save Expense'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manage Categories Dialog */}
      <Dialog open={categoriesOpen} onOpenChange={setCategoriesOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Expense Categories</DialogTitle>
            <DialogDescription>Organize operating costs like Rent, Utilities, and Payroll.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2 rounded-md border p-3">
              <Label htmlFor="cat-name">New Category Name</Label>
              <div className="flex gap-2">
                <Input
                  id="cat-name"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="e.g. Shop Rent"
                />
                <Button
                  size="sm"
                  disabled={!catName.trim() || createCategoryMutation.isPending}
                  onClick={() => createCategoryMutation.mutate()}
                >
                  Add
                </Button>
              </div>
              <Input
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Optional description"
              />
            </div>

            <div className="max-h-60 divide-y overflow-y-auto rounded-md border">
              {(categoriesQuery.data ?? []).map((cat) => (
                <div key={cat.id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <div>
                    <div className="flex items-center gap-1.5 font-medium">
                      <span>{cat.name}</span>
                      {!cat.is_active ? (
                        <Badge variant="secondary" className="text-[10px]">
                          Inactive
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {cat._count?.expenses ?? 0} expenses
                    </p>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${cat.name}`}
                    onClick={() => deleteCategoryMutation.mutate(cat)}
                  >
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Void Expense Dialog */}
      <Dialog open={Boolean(voidTarget)} onOpenChange={(o) => !o && setVoidTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Void Expense · {voidTarget?.expense_number}</DialogTitle>
            <DialogDescription>
              Voiding posts a compensating inflow reversal back to{' '}
              <strong>{voidTarget?.money_account?.name}</strong>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="void-exp-reason">Void Reason *</Label>
            <Textarea
              id="void-exp-reason"
              rows={3}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Minimum 3 characters..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoidTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={voidReason.trim().length < 3 || voidMutation.isPending}
              onClick={() => voidMutation.mutate()}
            >
              {voidMutation.isPending ? 'Voiding...' : 'Confirm Void'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Expense Details & Receipt Attachments Dialog */}
      <Dialog open={Boolean(detailTarget)} onOpenChange={(o) => !o && setDetailTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{detailTarget?.title}</DialogTitle>
            <DialogDescription>
              {detailTarget?.expense_number} ·{' '}
              {detailTarget ? formatDateTime(detailTarget.expense_date) : ''}
            </DialogDescription>
          </DialogHeader>
          {detailTarget ? (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-2 rounded-md border bg-muted/30 p-3">
                <div>
                  <span className="text-xs text-muted-foreground">Amount</span>
                  <p className="font-semibold">
                    <MoneyDisplay paisa={detailTarget.amount_paisa} currency={currency} />
                  </p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">Account</span>
                  <p className="font-medium">{detailTarget.money_account?.name ?? '—'}</p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">Category</span>
                  <p className="font-medium">{detailTarget.category?.name ?? '—'}</p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">Vendor</span>
                  <p className="font-medium">{detailTarget.vendor_name || '—'}</p>
                </div>
              </div>
              {detailTarget.notes ? (
                <p className="text-xs text-muted-foreground">Notes: {detailTarget.notes}</p>
              ) : null}
              {detailTarget.void_reason ? (
                <p className="text-xs text-destructive">Void reason: {detailTarget.void_reason}</p>
              ) : null}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Receipt Attachments
                  </Label>
                  {canManage ? (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted">
                      <Upload className="h-3.5 w-3.5" />
                      Upload File
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            uploadAttachmentMutation.mutate({ expenseId: detailTarget.id, file });
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>
                  ) : null}
                </div>

                {(detailTarget.attachments ?? []).length === 0 ? (
                  <p className="rounded-md border border-dashed py-4 text-center text-xs text-muted-foreground">
                    No receipts attached.
                  </p>
                ) : (
                  <div className="divide-y rounded-md border">
                    {detailTarget.attachments?.map((att) => (
                      <div key={att.id} className="flex items-center justify-between px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{att.original_name}</p>
                          <p className="text-xs text-muted-foreground">
                            {att.mime_type} · {(att.size_bytes / 1024).toFixed(1)} KB
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              handleDownloadAttachment(detailTarget.id, att.id, att.original_name)
                            }
                          >
                            <Download className="h-3.5 w-3.5" />
                          </Button>
                          {canManage ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                deleteAttachmentMutation.mutate({
                                  expenseId: detailTarget.id,
                                  attachmentId: att.id,
                                })
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
