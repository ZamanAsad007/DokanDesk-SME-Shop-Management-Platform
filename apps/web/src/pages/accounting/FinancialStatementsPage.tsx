import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { CheckCircle2, Scale } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { accountingApi, branchesApi } from '@/lib/endpoints';
import { formatDate } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';
import { MoneyDisplay } from '@/components/shared/money-display';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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

export function FinancialStatementsPage() {
  const { tenant, hasPermission } = useAuth();
  const currency = tenant?.currency ?? 'BDT';

  const todayStr = new Date().toISOString().slice(0, 10);
  const [branchId, setBranchId] = useState('ALL');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setUTCDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(todayStr);
  const [selectedAccountId, setSelectedAccountId] = useState('ALL');

  const branchParam = branchId === 'ALL' ? undefined : branchId;
  const startIso = startDate ? `${startDate}T00:00:00.000Z` : undefined;
  const endIso = endDate ? `${endDate}T23:59:59.999Z` : undefined;

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: hasPermission(Permission.BRANCHES_VIEW),
  });

  const coaQuery = useQuery({
    queryKey: ['accounting', 'coa'],
    queryFn: () => accountingApi.listChartOfAccounts(),
  });

  const trialBalanceQuery = useQuery({
    queryKey: ['accounting', 'tb', { branchParam, endIso }],
    queryFn: () =>
      accountingApi.getTrialBalance({
        branchId: branchParam,
        asOfDate: endIso,
      }),
  });

  const glQuery = useQuery({
    queryKey: ['accounting', 'gl', { selectedAccountId, branchParam, startIso, endIso }],
    queryFn: () =>
      accountingApi.getGeneralLedger({
        accountId: selectedAccountId === 'ALL' ? undefined : selectedAccountId,
        branchId: branchParam,
        startDate: startIso,
        endDate: endIso,
        page: 1,
        limit: 50,
      }),
  });

  const pnlQuery = useQuery({
    queryKey: ['accounting', 'pnl', { branchParam, startIso, endIso }],
    queryFn: () =>
      accountingApi.getProfitAndLoss({
        branchId: branchParam,
        startDate: startIso,
        endDate: endIso,
      }),
  });

  const bsQuery = useQuery({
    queryKey: ['accounting', 'bs', { branchParam, endIso }],
    queryFn: () =>
      accountingApi.getBalanceSheet({
        branchId: branchParam,
        asOfDate: endIso,
      }),
  });

  const cfQuery = useQuery({
    queryKey: ['accounting', 'cf', { branchParam, startIso, endIso }],
    queryFn: () =>
      accountingApi.getCashFlowSummary({
        branchId: branchParam,
        startDate: startIso,
        endDate: endIso,
      }),
  });

  const tb = trialBalanceQuery.data;
  const gl = glQuery.data;
  const pnl = pnlQuery.data;
  const bs = bsQuery.data;
  const cf = cfQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Statements"
        description="Trial balance, general ledger, income statement (P&L), balance sheet, and cash flow summary."
      />

      <Card>
        <CardContent className="flex flex-wrap items-end gap-4 pt-6">
          <div className="space-y-1.5">
            <Label>Start Date</Label>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>End / As-Of Date</Label>
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          {hasPermission(Permission.BRANCHES_VIEW) && (
            <div className="space-y-1.5">
              <Label>Branch</Label>
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Branches</SelectItem>
                  {(branchesQuery.data ?? []).map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </CardContent>
      </Card>

      <Tabs defaultValue="trial-balance" className="space-y-4">
        <TabsList className="flex-wrap">
          <TabsTrigger value="trial-balance">Trial Balance</TabsTrigger>
          <TabsTrigger value="general-ledger">General Ledger</TabsTrigger>
          <TabsTrigger value="pnl">Profit &amp; Loss</TabsTrigger>
          <TabsTrigger value="balance-sheet">Balance Sheet</TabsTrigger>
          <TabsTrigger value="cash-flow">Cash Flow</TabsTrigger>
        </TabsList>

        <TabsContent value="trial-balance">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Trial Balance</CardTitle>
                <CardDescription>Cumulative debit &amp; credit balances as of {endDate}</CardDescription>
              </div>
              {tb && (
                <Badge variant={tb.isBalanced ? 'default' : 'destructive'}>
                  <Scale className="mr-1 h-3.5 w-3.5" />
                  {tb.isBalanced ? 'Balanced (Debits = Credits)' : 'Unbalanced'}
                </Badge>
              )}
            </CardHeader>
            <CardContent>
              {trialBalanceQuery.isLoading ? (
                <TableSkeleton rows={6} columns={6} />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Code</TableHead>
                      <TableHead>Account</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead className="text-right">Period Debits</TableHead>
                      <TableHead className="text-right">Period Credits</TableHead>
                      <TableHead className="text-right">Closing Debit</TableHead>
                      <TableHead className="text-right">Closing Credit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(tb?.rows ?? []).map((row) => (
                      <TableRow key={row.accountId}>
                        <TableCell className="font-mono text-xs">{row.code}</TableCell>
                        <TableCell className="font-medium">{row.name}</TableCell>
                        <TableCell className="text-xs">{row.type}</TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          <MoneyDisplay paisa={row.debitPaisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          <MoneyDisplay paisa={row.creditPaisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {row.closingDebitPaisa > 0 ? (
                            <MoneyDisplay paisa={row.closingDebitPaisa} currency={currency} />
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {row.closingCreditPaisa > 0 ? (
                            <MoneyDisplay paisa={row.closingCreditPaisa} currency={currency} />
                          ) : (
                            '—'
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                    {tb && (
                      <TableRow className="bg-muted/40 font-bold">
                        <TableCell colSpan={3}>Totals</TableCell>
                        <TableCell className="text-right font-mono">
                          <MoneyDisplay paisa={tb.totalDebitsPaisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          <MoneyDisplay paisa={tb.totalCreditsPaisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          <MoneyDisplay paisa={tb.totalClosingDebitPaisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          <MoneyDisplay paisa={tb.totalClosingCreditPaisa} currency={currency} />
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="general-ledger">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>General Ledger</CardTitle>
                  <CardDescription>Account-by-account line postings with running balance</CardDescription>
                </div>
                <Select value={selectedAccountId} onValueChange={setSelectedAccountId}>
                  <SelectTrigger className="w-[260px]">
                    <SelectValue placeholder="All Accounts" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Accounts (Recent Postings)</SelectItem>
                    {(coaQuery.data ?? []).map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.code} — {acc.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {gl?.account && (
                <div className="grid gap-3 md:grid-cols-4">
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">Opening Balance</div>
                    <div className="text-lg font-bold">
                      <MoneyDisplay paisa={gl.openingBalancePaisa} currency={currency} />
                    </div>
                  </div>
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">Period Debits</div>
                    <div className="text-lg font-bold">
                      <MoneyDisplay paisa={gl.periodDebitPaisa} currency={currency} />
                    </div>
                  </div>
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">Period Credits</div>
                    <div className="text-lg font-bold">
                      <MoneyDisplay paisa={gl.periodCreditPaisa} currency={currency} />
                    </div>
                  </div>
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">Closing Balance</div>
                    <div className="text-lg font-bold">
                      <MoneyDisplay paisa={gl.closingBalancePaisa} currency={currency} />
                    </div>
                  </div>
                </div>
              )}

              {glQuery.isLoading ? (
                <TableSkeleton rows={6} columns={6} />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Entry #</TableHead>
                      {!gl?.account && <TableHead>Account</TableHead>}
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Debit</TableHead>
                      <TableHead className="text-right">Credit</TableHead>
                      {gl?.account && <TableHead className="text-right">Running Balance</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(gl?.entries ?? []).map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="text-xs">{formatDate(e.entryDate)}</TableCell>
                        <TableCell className="font-mono text-xs">{e.entryNumber}</TableCell>
                        {!gl?.account && (
                          <TableCell className="text-xs">
                            {e.accountCode} — {e.accountName}
                          </TableCell>
                        )}
                        <TableCell className="text-sm">{e.description}</TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {e.debitPaisa > 0 ? (
                            <MoneyDisplay paisa={e.debitPaisa} currency={currency} />
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {e.creditPaisa > 0 ? (
                            <MoneyDisplay paisa={e.creditPaisa} currency={currency} />
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        {gl?.account && (
                          <TableCell className="text-right font-mono text-xs font-semibold">
                            <MoneyDisplay paisa={e.runningBalancePaisa ?? 0} currency={currency} />
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pnl">
          <Card>
            <CardHeader>
              <CardTitle>Double-Entry Profit &amp; Loss</CardTitle>
              <CardDescription>
                Income statement derived from posted general ledger revenue &amp; expense accounts
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {pnl && (
                <>
                  <div className="grid gap-4 md:grid-cols-4">
                    <div className="rounded-md border p-4">
                      <div className="text-xs text-muted-foreground">Net Revenue</div>
                      <div className="text-xl font-bold">
                        <MoneyDisplay paisa={pnl.netRevenuePaisa} currency={currency} />
                      </div>
                    </div>
                    <div className="rounded-md border p-4">
                      <div className="text-xs text-muted-foreground">COGS</div>
                      <div className="text-xl font-bold">
                        <MoneyDisplay paisa={pnl.cogsPaisa} currency={currency} />
                      </div>
                    </div>
                    <div className="rounded-md border p-4">
                      <div className="text-xs text-muted-foreground">
                        Gross Profit ({pnl.grossMarginPercent}%)
                      </div>
                      <div className="text-xl font-bold">
                        <MoneyDisplay paisa={pnl.grossProfitPaisa} currency={currency} />
                      </div>
                    </div>
                    <div className="rounded-md border p-4">
                      <div className="text-xs text-muted-foreground">
                        Net Profit ({pnl.netMarginPercent}%)
                      </div>
                      <div className="text-xl font-bold">
                        <MoneyDisplay paisa={pnl.netProfitPaisa} currency={currency} />
                      </div>
                    </div>
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Code</TableHead>
                        <TableHead>Account</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pnl.revenueAccounts.map((a) => (
                        <TableRow key={a.accountId}>
                          <TableCell className="font-mono text-xs">{a.code}</TableCell>
                          <TableCell>{a.name}</TableCell>
                          <TableCell>Revenue</TableCell>
                          <TableCell className="text-right font-mono">
                            <MoneyDisplay paisa={a.amountPaisa} currency={currency} />
                          </TableCell>
                        </TableRow>
                      ))}
                      {pnl.cogsAccounts.map((a) => (
                        <TableRow key={a.accountId}>
                          <TableCell className="font-mono text-xs">{a.code}</TableCell>
                          <TableCell>{a.name}</TableCell>
                          <TableCell>COGS</TableCell>
                          <TableCell className="text-right font-mono">
                            <MoneyDisplay paisa={a.amountPaisa} currency={currency} />
                          </TableCell>
                        </TableRow>
                      ))}
                      {pnl.operatingExpenseAccounts.map((a) => (
                        <TableRow key={a.accountId}>
                          <TableCell className="font-mono text-xs">{a.code}</TableCell>
                          <TableCell>{a.name}</TableCell>
                          <TableCell>Operating Expense</TableCell>
                          <TableCell className="text-right font-mono">
                            <MoneyDisplay paisa={a.amountPaisa} currency={currency} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="balance-sheet">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Balance Sheet</CardTitle>
                <CardDescription>Assets = Liabilities + Equity as of {endDate}</CardDescription>
              </div>
              {bs && (
                <Badge variant={bs.isBalanced ? 'default' : 'destructive'}>
                  <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                  {bs.isBalanced ? 'Balanced' : 'Out of Balance'}
                </Badge>
              )}
            </CardHeader>
            <CardContent className="grid gap-6 md:grid-cols-2">
              <div>
                <h3 className="mb-2 font-semibold">Assets</h3>
                <Table>
                  <TableBody>
                    {(bs?.assets ?? []).map((a) => (
                      <TableRow key={a.accountId}>
                        <TableCell className="font-mono text-xs">{a.code}</TableCell>
                        <TableCell>{a.name}</TableCell>
                        <TableCell className="text-right font-mono">
                          <MoneyDisplay paisa={a.balancePaisa} currency={currency} />
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="bg-muted/40 font-bold">
                      <TableCell colSpan={2}>Total Assets</TableCell>
                      <TableCell className="text-right font-mono">
                        <MoneyDisplay paisa={bs?.totalAssetsPaisa ?? 0} currency={currency} />
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-4">
                <div>
                  <h3 className="mb-2 font-semibold">Liabilities</h3>
                  <Table>
                    <TableBody>
                      {(bs?.liabilities ?? []).map((l) => (
                        <TableRow key={l.accountId}>
                          <TableCell className="font-mono text-xs">{l.code}</TableCell>
                          <TableCell>{l.name}</TableCell>
                          <TableCell className="text-right font-mono">
                            <MoneyDisplay paisa={l.balancePaisa} currency={currency} />
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="bg-muted/40 font-semibold">
                        <TableCell colSpan={2}>Total Liabilities</TableCell>
                        <TableCell className="text-right font-mono">
                          <MoneyDisplay paisa={bs?.totalLiabilitiesPaisa ?? 0} currency={currency} />
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>

                <div>
                  <h3 className="mb-2 font-semibold">Equity</h3>
                  <Table>
                    <TableBody>
                      {(bs?.equity ?? []).map((e) => (
                        <TableRow key={e.accountId}>
                          <TableCell className="font-mono text-xs">{e.code}</TableCell>
                          <TableCell>{e.name}</TableCell>
                          <TableCell className="text-right font-mono">
                            <MoneyDisplay paisa={e.balancePaisa} currency={currency} />
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow>
                        <TableCell className="font-mono text-xs">—</TableCell>
                        <TableCell>Current Period Net Income</TableCell>
                        <TableCell className="text-right font-mono">
                          <MoneyDisplay paisa={bs?.currentNetIncomePaisa ?? 0} currency={currency} />
                        </TableCell>
                      </TableRow>
                      <TableRow className="bg-muted/40 font-bold">
                        <TableCell colSpan={2}>Total Liabilities &amp; Equity</TableCell>
                        <TableCell className="text-right font-mono">
                          <MoneyDisplay
                            paisa={bs?.totalLiabilitiesAndEquityPaisa ?? 0}
                            currency={currency}
                          />
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="cash-flow">
          <Card>
            <CardHeader>
              <CardTitle>Cash Flow Summary</CardTitle>
              <CardDescription>
                Movement across Cash, Bank, and Mobile Money general ledger accounts
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {cf && (
                <>
                  <div className="grid gap-4 md:grid-cols-4">
                    <div className="rounded-md border p-4">
                      <div className="text-xs text-muted-foreground">Opening Cash</div>
                      <div className="text-xl font-bold">
                        <MoneyDisplay paisa={cf.openingCashPaisa} currency={currency} />
                      </div>
                    </div>
                    <div className="rounded-md border p-4">
                      <div className="text-xs text-muted-foreground">Total Inflows</div>
                      <div className="text-xl font-bold text-emerald-600">
                        <MoneyDisplay paisa={cf.totalInflowsPaisa} currency={currency} />
                      </div>
                    </div>
                    <div className="rounded-md border p-4">
                      <div className="text-xs text-muted-foreground">Total Outflows</div>
                      <div className="text-xl font-bold text-rose-600">
                        <MoneyDisplay paisa={cf.totalOutflowsPaisa} currency={currency} />
                      </div>
                    </div>
                    <div className="rounded-md border p-4">
                      <div className="text-xs text-muted-foreground">Closing Cash</div>
                      <div className="text-xl font-bold">
                        <MoneyDisplay paisa={cf.closingCashPaisa} currency={currency} />
                      </div>
                    </div>
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Source</TableHead>
                        <TableHead className="text-right">Inflows</TableHead>
                        <TableHead className="text-right">Outflows</TableHead>
                        <TableHead className="text-right">Net Cash Flow</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {cf.breakdownBySource.map((item) => (
                        <TableRow key={item.source}>
                          <TableCell className="font-medium">{item.source}</TableCell>
                          <TableCell className="text-right font-mono">
                            <MoneyDisplay paisa={item.inflowPaisa} currency={currency} />
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            <MoneyDisplay paisa={item.outflowPaisa} currency={currency} />
                          </TableCell>
                          <TableCell className="text-right font-mono font-semibold">
                            <MoneyDisplay paisa={item.netPaisa} currency={currency} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
