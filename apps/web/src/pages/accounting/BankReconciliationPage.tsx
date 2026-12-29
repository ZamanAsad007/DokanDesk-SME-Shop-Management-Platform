import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toPaisa } from '@dokandesk/shared';
import { ArrowLeftRight, CheckCircle2, Sparkles, Upload, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { accountingApi, accountsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate } from '@/lib/utils';
import type { BankStatementLineRecord } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { MoneyDisplay } from '@/components/shared/money-display';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

export function BankReconciliationPage() {
  const { tenant } = useAuth();
  const queryClient = useQueryClient();
  const currency = tenant?.currency ?? 'BDT';

  const [selectedStatementId, setSelectedStatementId] = useState<string | null>(null);

  // Import CSV Dialog
  const [importOpen, setImportOpen] = useState(false);
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [statementName, setStatementName] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [csvContent, setCsvContent] = useState(
    'Date,Description,Reference,Debit,Credit\n2026-12-01,Deposit,DEP-01,0,1000.00',
  );

  // Manual Match Dialog
  const [matchTargetLine, setMatchTargetLine] = useState<BankStatementLineRecord | null>(null);
  const [selectedTxId, setSelectedTxId] = useState('');

  // Adjustment Dialog
  const [adjustLine, setAdjustLine] = useState<BankStatementLineRecord | null>(null);
  const [adjustChartId, setAdjustChartId] = useState('');
  const [adjustDesc, setAdjustDesc] = useState('');

  const accountsQuery = useQuery({
    queryKey: ['accounts', 'money-accounts'],
    queryFn: () => accountsApi.listMoneyAccounts({}),
  });

  const coaQuery = useQuery({
    queryKey: ['accounting', 'coa', 'active'],
    queryFn: () => accountingApi.listChartOfAccounts({ isActive: true }),
  });

  const statementsQuery = useQuery({
    queryKey: ['accounting', 'bank-statements'],
    queryFn: () => accountingApi.listBankStatements(),
  });

  const detailQuery = useQuery({
    queryKey: ['accounting', 'bank-statements', selectedStatementId],
    queryFn: () => accountingApi.getBankStatementDetail(selectedStatementId!),
    enabled: Boolean(selectedStatementId),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['accounting', 'bank-statements'] });
  };

  const importMutation = useMutation({
    mutationFn: () =>
      accountingApi.importBankStatement({
        moneyAccountId,
        statementName: statementName.trim(),
        fileName: 'bank-statement.csv',
        openingBalancePaisa: toPaisa(openingBalance || '0'),
        csvContent,
      }),
    onSuccess: (res) => {
      toast.success('Bank statement imported');
      setImportOpen(false);
      setSelectedStatementId(res.statement.id);
      invalidate();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const autoMatchMutation = useMutation({
    mutationFn: (id: string) => accountingApi.autoMatchBankStatement(id),
    onSuccess: () => {
      toast.success('Auto-matching complete');
      invalidate();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const manualMatchMutation = useMutation({
    mutationFn: () => {
      if (!selectedStatementId || !matchTargetLine) throw new Error('Missing selection');
      return accountingApi.matchBankStatementLine(selectedStatementId, matchTargetLine.id, {
        action: 'MATCH',
        accountTransactionId: selectedTxId,
      });
    },
    onSuccess: () => {
      toast.success('Line matched');
      setMatchTargetLine(null);
      setSelectedTxId('');
      invalidate();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const unmatchMutation = useMutation({
    mutationFn: (lineId: string) =>
      accountingApi.unmatchBankStatementLine(selectedStatementId!, lineId),
    onSuccess: () => {
      toast.success('Line unmatched');
      invalidate();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const adjustmentMutation = useMutation({
    mutationFn: () => {
      if (!selectedStatementId || !adjustLine) throw new Error('Missing selection');
      return accountingApi.recordBankAdjustment(selectedStatementId, adjustLine.id, {
        chartAccountId: adjustChartId,
        description: adjustDesc.trim(),
      });
    },
    onSuccess: () => {
      toast.success('Bank adjustment recorded in books and journal');
      setAdjustLine(null);
      setAdjustDesc('');
      invalidate();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const completeMutation = useMutation({
    mutationFn: () => accountingApi.completeBankReconciliation(selectedStatementId!),
    onSuccess: () => {
      toast.success('Bank reconciliation completed');
      invalidate();
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const moneyAccounts = accountsQuery.data?.accounts ?? [];
  const statements = statementsQuery.data ?? [];
  const detail = detailQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bank Statement Import & Reconciliation"
        description="Import CSV bank statements, auto-match against book transactions, record bank charges, and reconcile balances."
        actions={
          <Button
            onClick={() => {
              if (!moneyAccountId && moneyAccounts.length > 0) {
                const bank = moneyAccounts.find((a) => a.type === 'BANK') ?? moneyAccounts[0];
                setMoneyAccountId(bank.id);
              }
              setImportOpen(true);
            }}
          >
            <Upload className="mr-2 h-4 w-4" />
            Import CSV Statement
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Imported Statements</CardTitle>
        </CardHeader>
        <CardContent>
          {statementsQuery.isLoading ? (
            <TableSkeleton rows={4} columns={6} />
          ) : statements.length === 0 ? (
            <EmptyState
              icon={ArrowLeftRight}
              title="No bank statements imported"
              description="Import a CSV bank statement to start matching and reconciling."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Statement</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Closing Balance</TableHead>
                  <TableHead>Matched</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {statements.map((st) => (
                  <TableRow key={st.id}>
                    <TableCell className="font-medium">{st.statement_name}</TableCell>
                    <TableCell className="text-xs">{st.money_account?.name}</TableCell>
                    <TableCell className="text-xs">
                      {formatDate(st.period_start)} — {formatDate(st.period_end)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      <MoneyDisplay paisa={Number(st.closing_balance_paisa)} currency={currency} />
                    </TableCell>
                    <TableCell className="text-xs">
                      {st.matched_lines} / {st.total_lines}
                    </TableCell>
                    <TableCell>
                      <Badge variant={st.status === 'RECONCILED' ? 'default' : 'secondary'}>
                        {st.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant={selectedStatementId === st.id ? 'default' : 'outline'}
                        onClick={() => setSelectedStatementId(st.id)}
                      >
                        Reconcile
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {detail && (
        <Card>
          <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>{detail.statement.statement_name}</CardTitle>
              <CardDescription>
                Statement Closing:{' '}
                <MoneyDisplay
                  paisa={Number(detail.statement.closing_balance_paisa)}
                  currency={currency}
                />{' '}
                · Book Balance:{' '}
                <MoneyDisplay
                  paisa={Number(detail.statement.money_account?.current_balance_paisa ?? 0)}
                  currency={currency}
                />
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={autoMatchMutation.isPending}
                onClick={() => autoMatchMutation.mutate(detail.statement.id)}
              >
                <Sparkles className="mr-1.5 h-4 w-4" />
                Auto-Match
              </Button>
              <Button
                disabled={completeMutation.isPending}
                onClick={() => completeMutation.mutate()}
              >
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                Complete Reconciliation
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detail.statement.lines.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell className="text-xs">{line.line_number}</TableCell>
                    <TableCell className="text-xs">{formatDate(line.tx_date)}</TableCell>
                    <TableCell className="text-sm">{line.description}</TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {Number(line.debit_paisa) > 0 ? (
                        <MoneyDisplay paisa={Number(line.debit_paisa)} currency={currency} />
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {Number(line.credit_paisa) > 0 ? (
                        <MoneyDisplay paisa={Number(line.credit_paisa)} currency={currency} />
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={line.status === 'MATCHED' ? 'default' : 'secondary'}>
                        {line.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {line.status === 'UNMATCHED' ? (
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setMatchTargetLine(line);
                              setSelectedTxId('');
                            }}
                          >
                            Match
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setAdjustLine(line);
                              setAdjustDesc(line.description);
                              const feeAcc = (coaQuery.data ?? []).find((c) => c.code === '5400');
                              if (feeAcc) setAdjustChartId(feeAcc.id);
                            }}
                          >
                            <Wrench className="mr-1 h-3.5 w-3.5" /> Adjust
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => unmatchMutation.mutate(line.id)}
                        >
                          Unmatch
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Import CSV Modal */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Import Bank Statement (CSV)</DialogTitle>
            <DialogDescription>
              Paste or upload CSV rows with Date, Description, Reference, Debit, Credit columns.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Money Account</Label>
                <Select value={moneyAccountId} onValueChange={setMoneyAccountId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select account..." />
                  </SelectTrigger>
                  <SelectContent>
                    {moneyAccounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.name} ({acc.type})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Opening Balance</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Statement Name</Label>
              <Input
                placeholder="e.g. December 2026 Bank Statement"
                value={statementName}
                onChange={(e) => setStatementName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>CSV Content</Label>
              <Textarea
                rows={6}
                className="font-mono text-xs"
                value={csvContent}
                onChange={(e) => setCsvContent(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                importMutation.isPending ||
                !moneyAccountId ||
                !statementName.trim() ||
                !csvContent.trim()
              }
              onClick={() => importMutation.mutate()}
            >
              Import Statement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual Match Modal */}
      <Dialog open={Boolean(matchTargetLine)} onOpenChange={(o) => !o && setMatchTargetLine(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Match Statement Line #{matchTargetLine?.line_number}</DialogTitle>
            <DialogDescription>{matchTargetLine?.description}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label>Select Book Transaction</Label>
            <Select value={selectedTxId} onValueChange={setSelectedTxId}>
              <SelectTrigger>
                <SelectValue placeholder="Choose matching transaction..." />
              </SelectTrigger>
              <SelectContent>
                {(detail?.bookTransactions ?? [])
                  .filter((tx) => !tx.isMatchedToThisStatement)
                  .map((tx) => (
                    <SelectItem key={tx.id} value={tx.id}>
                      {formatDate(tx.occurred_at)} · {tx.direction} {(Number(tx.amount_paisa) / 100).toFixed(2)} — {tx.notes ?? tx.type}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMatchTargetLine(null)}>
              Cancel
            </Button>
            <Button
              disabled={manualMatchMutation.isPending || !selectedTxId}
              onClick={() => manualMatchMutation.mutate()}
            >
              Match Transaction
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Record Bank Adjustment Modal */}
      <Dialog open={Boolean(adjustLine)} onOpenChange={(o) => !o && setAdjustLine(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Bank Adjustment</DialogTitle>
            <DialogDescription>
              Posts an AccountTransaction and balanced JournalEntry for this statement line.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Offset Chart Account</Label>
              <Select value={adjustChartId} onValueChange={setAdjustChartId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select offset account..." />
                </SelectTrigger>
                <SelectContent>
                  {(coaQuery.data ?? []).map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.code} — {acc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input value={adjustDesc} onChange={(e) => setAdjustDesc(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjustLine(null)}>
              Cancel
            </Button>
            <Button
              disabled={adjustmentMutation.isPending || !adjustChartId || adjustDesc.trim().length < 3}
              onClick={() => adjustmentMutation.mutate()}
            >
              Post Adjustment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
