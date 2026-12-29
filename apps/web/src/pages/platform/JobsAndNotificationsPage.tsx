import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { JobType, NotificationChannel, Permission, ReconciliationStatus } from '@dokandesk/shared';
import {
  Activity,
  Bell,
  CheckCircle2,
  Mail,
  MessageSquare,
  Play,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { jobsApi, notificationsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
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

export function JobsAndNotificationsPage() {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.SETTINGS_MANAGE);

  const [channelFilter, setChannelFilter] = useState<'ALL' | NotificationChannel>('ALL');

  const reconciliationsQuery = useQuery({
    queryKey: ['jobs', 'reconciliations'],
    queryFn: () => jobsApi.listReconciliations({ page: 1, limit: 20 }),
  });

  const logsQuery = useQuery({
    queryKey: ['notifications', 'logs', channelFilter],
    queryFn: () =>
      notificationsApi.listLogs({
        channel: channelFilter === 'ALL' ? undefined : channelFilter,
        page: 1,
        limit: 30,
      }),
  });

  const runJobMutation = useMutation({
    mutationFn: (jobType: JobType) => jobsApi.runJob({ jobType, minDueDays: 0 }),
    onSuccess: async (_data, jobType) => {
      toast.success(`Job ${jobType} completed`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['jobs', 'reconciliations'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications', 'logs'] }),
      ]);
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to run job')),
  });

  const runs = reconciliationsQuery.data?.items ?? [];
  const logs = logsQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('jobs.title', 'Scheduled Jobs & Reconciliation')}
        description={t(
          'jobs.description',
          'Trigger automated digests, due reminders, and verify stock & financial ledger integrity.',
        )}
      />

      {canManage ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Activity className="h-4 w-4 text-primary" />
                <span>{t('jobs.runReconciliation', 'Run Reconciliation')}</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Verify stock levels & customer, supplier, and money account ledgers.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                size="sm"
                className="w-full"
                disabled={runJobMutation.isPending}
                onClick={() => runJobMutation.mutate(JobType.RECONCILIATION)}
              >
                <Play className="h-3.5 w-3.5" />
                <span>{t('jobs.runReconciliation', 'Run Reconciliation')}</span>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Mail className="h-4 w-4 text-primary" />
                <span>{t('jobs.runDailySummary', 'Send Daily Summary')}</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Email today&apos;s sales, collections, and expenses digest to owners.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                size="sm"
                variant="outline"
                className="w-full"
                disabled={runJobMutation.isPending}
                onClick={() => runJobMutation.mutate(JobType.DAILY_SUMMARY_EMAIL)}
              >
                <Play className="h-3.5 w-3.5" />
                <span>{t('jobs.runDailySummary', 'Send Daily Summary')}</span>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Bell className="h-4 w-4 text-primary" />
                <span>{t('jobs.runLowStockDigest', 'Send Low-Stock Digest')}</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Email managers and owners with products at or below reorder level.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                size="sm"
                variant="outline"
                className="w-full"
                disabled={runJobMutation.isPending}
                onClick={() => runJobMutation.mutate(JobType.LOW_STOCK_DIGEST)}
              >
                <Play className="h-3.5 w-3.5" />
                <span>{t('jobs.runLowStockDigest', 'Send Low-Stock Digest')}</span>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <MessageSquare className="h-4 w-4 text-primary" />
                <span>{t('jobs.runDueReminders', 'Send Due Reminders (SMS)')}</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Dispatch baki reminder SMS via mock SMS provider to due customers.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                size="sm"
                variant="outline"
                className="w-full"
                disabled={runJobMutation.isPending}
                onClick={() => runJobMutation.mutate(JobType.DUE_REMINDERS)}
              >
                <Play className="h-3.5 w-3.5" />
                <span>{t('jobs.runDueReminders', 'Send Due Reminders (SMS)')}</span>
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Tabs defaultValue="reconciliations">
        <TabsList>
          <TabsTrigger value="reconciliations">
            {t('jobs.reconciliationsTab', 'Ledger Reconciliation')}
          </TabsTrigger>
          <TabsTrigger value="notifications">
            {t('jobs.notificationsTab', 'Notification Logs')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="reconciliations">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">Reconciliation History</CardTitle>
                <CardDescription>
                  Compares cached balances against append-only movements and ledger rows.
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void reconciliationsQuery.refetch()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t('common.refresh', 'Refresh')}</span>
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {reconciliationsQuery.isLoading ? (
                <div className="space-y-2 p-6">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : runs.length === 0 ? (
                <EmptyState
                  icon={Activity}
                  title="No reconciliation runs yet"
                  description="Run a ledger reconciliation check to verify all balances match their audit trails."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Started At</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Stock</TableHead>
                      <TableHead>Customers</TableHead>
                      <TableHead>Suppliers</TableHead>
                      <TableHead>Accounts</TableHead>
                      <TableHead>Journal</TableHead>
                      <TableHead>Triggered By</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {runs.map((run) => {
                      const isHealthy = run.status === ReconciliationStatus.HEALTHY;
                      return (
                        <TableRow key={run.id}>
                          <TableCell className="text-xs text-muted-foreground tabular-nums">
                            {new Date(run.startedAt).toLocaleString()}
                          </TableCell>
                          <TableCell>
                            <Badge variant={isHealthy ? 'default' : 'destructive'} className="gap-1">
                              {isHealthy ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <ShieldAlert className="h-3 w-3" />
                              )}
                              <span>{run.status}</span>
                            </Badge>
                          </TableCell>
                          <TableCell className="tabular-nums text-xs">
                            {run.stockChecked} checked / {run.stockDiscrepancies} drift
                          </TableCell>
                          <TableCell className="tabular-nums text-xs">
                            {run.customersChecked} checked / {run.customerDiscrepancies} drift
                          </TableCell>
                          <TableCell className="tabular-nums text-xs">
                            {run.suppliersChecked} checked / {run.supplierDiscrepancies} drift
                          </TableCell>
                          <TableCell className="tabular-nums text-xs">
                            {run.accountsChecked} checked / {run.accountDiscrepancies} drift
                          </TableCell>
                          <TableCell className="tabular-nums text-xs">
                            {run.journalChecked ?? 0} checked / {run.journalDiscrepancies ?? 0} drift
                          </TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {run.triggeredBy}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="notifications">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4">
              <div>
                <CardTitle className="text-base">Email & SMS Delivery Log</CardTitle>
                <CardDescription>
                  Phone numbers are masked for customer privacy.
                </CardDescription>
              </div>
              <Select
                value={channelFilter}
                onValueChange={(v) => setChannelFilter(v as 'ALL' | NotificationChannel)}
              >
                <SelectTrigger className="w-[150px]">
                  <SelectValue placeholder="Channel" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Channels</SelectItem>
                  <SelectItem value={NotificationChannel.EMAIL}>Email</SelectItem>
                  <SelectItem value={NotificationChannel.SMS}>SMS</SelectItem>
                </SelectContent>
              </Select>
            </CardHeader>
            <CardContent className="p-0">
              {logsQuery.isLoading ? (
                <div className="space-y-2 p-6">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : logs.length === 0 ? (
                <EmptyState
                  icon={Bell}
                  title="No notifications logged yet"
                  description="Daily summaries, low-stock alerts, and due reminder SMS logs appear here."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead>Channel</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Recipient</TableHead>
                      <TableHead>Summary</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.map((log) => (
                      <TableRow key={log.id}>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                          {new Date(log.createdAt).toLocaleString()}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{log.channel}</Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs">{log.type}</TableCell>
                        <TableCell className="font-mono text-xs">{log.recipient}</TableCell>
                        <TableCell className="max-w-xs truncate text-xs">
                          {log.subject || log.body}
                        </TableCell>
                        <TableCell>
                          <Badge variant={log.status === 'SENT' ? 'default' : 'destructive'}>
                            {log.status}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
