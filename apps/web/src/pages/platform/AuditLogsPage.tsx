import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Download, Eye, Search, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { formatApiError } from '@/lib/api-client';
import { platformApi } from '@/lib/endpoints';
import type { AuditLogItem } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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

export function AuditLogsPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [entityTypeFilter, setEntityTypeFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'json' | null>(null);

  const handleExport = async (format: 'csv' | 'json') => {
    setExportingFormat(format);
    try {
      const { blob, filename } = await platformApi.exportAuditLogs({
        format,
        search: search || undefined,
        action: actionFilter || undefined,
        entityType: entityTypeFilter || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || `audit-logs.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Exported audit logs (${format.toUpperCase()})`);
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to export audit logs'));
    } finally {
      setExportingFormat(null);
    }
  };

  const auditQuery = useQuery({
    queryKey: [
      'platform',
      'audit-logs',
      { search, actionFilter, entityTypeFilter, startDate, endDate, page },
    ],
    queryFn: () =>
      platformApi.listAuditLogs({
        search: search || undefined,
        action: actionFilter || undefined,
        entityType: entityTypeFilter || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        page,
        limit: 20,
      }),
  });

  const items = auditQuery.data?.items ?? [];
  const meta = auditQuery.data?.meta;

  const resetFilters = () => {
    setSearch('');
    setActionFilter('');
    setEntityTypeFilter('');
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('audit.title', 'Audit Logs')}
        description={t(
          'audit.description',
          'Immutable trail of sensitive actions, settings updates, and financial operations.',
        )}
        actions={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={exportingFormat !== null}
              onClick={() => void handleExport('csv')}
            >
              <Download className="mr-1.5 h-4 w-4" />
              Export CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={exportingFormat !== null}
              onClick={() => void handleExport('json')}
            >
              <Download className="mr-1.5 h-4 w-4" />
              Export JSON
            </Button>
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('common.filter', 'Filter')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <Label htmlFor="audit-search">{t('common.search', 'Search')}</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="audit-search"
                  placeholder="Action, actor, ID..."
                  className="pl-8"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="audit-action">Action</Label>
              <Input
                id="audit-action"
                placeholder="e.g. VOID_SALE"
                value={actionFilter}
                onChange={(e) => {
                  setActionFilter(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="audit-entity">Entity Type</Label>
              <Input
                id="audit-entity"
                placeholder="e.g. Tenant, Sale, Product"
                value={entityTypeFilter}
                onChange={(e) => {
                  setEntityTypeFilter(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="audit-start">From</Label>
              <Input
                id="audit-start"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="audit-end">To</Label>
              <div className="flex gap-2">
                <Input
                  id="audit-end"
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setPage(1);
                  }}
                />
                <Button variant="outline" onClick={resetFilters}>
                  {t('common.reset', 'Reset')}
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {auditQuery.isLoading ? (
            <div className="space-y-3 p-6">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No audit events match your filters"
              description="Actions like shop updates, voids, stock adjustments, and backups appear here."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead>Field Diffs</TableHead>
                  <TableHead>IP Address</TableHead>
                  <TableHead className="text-right">{t('common.actions', 'Actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                      {new Date(log.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell>
                      {log.user ? (
                        <div>
                          <p className="text-sm font-medium">{log.user.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {log.user.email} · {log.user.role}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">System / Platform</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-mono text-xs">
                        {log.action}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <p className="text-sm font-medium">{log.entityType}</p>
                      <p className="max-w-[180px] truncate font-mono text-xs text-muted-foreground">
                        {log.entityId}
                      </p>
                    </TableCell>
                    <TableCell>
                      {log.diffs && log.diffs.length > 0 ? (
                        <Badge variant="secondary" className="text-xs">
                          {log.diffs.length} change{log.diffs.length === 1 ? '' : 's'}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {log.ipAddress || '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedLog(log)}
                      >
                        <Eye className="h-4 w-4" />
                        <span>{t('audit.inspectChanges', 'Inspect Diff')}</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {meta && (meta.totalPages ?? 1) > 1 ? (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Page {meta.page ?? page} of {meta.totalPages} ({meta.total} events)
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= (meta.totalPages ?? 1)}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}

      <Dialog open={Boolean(selectedLog)} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Badge variant="outline" className="font-mono">
                {selectedLog?.action}
              </Badge>
              <span>{selectedLog?.entityType}</span>
            </DialogTitle>
            <DialogDescription>
              Entity ID: <span className="font-mono">{selectedLog?.entityId}</span> ·{' '}
              {selectedLog ? new Date(selectedLog.createdAt).toLocaleString() : ''}
            </DialogDescription>
          </DialogHeader>

          {selectedLog?.diffs && selectedLog.diffs.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Field-Level Changes
              </p>
              <div className="max-h-60 overflow-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Field</TableHead>
                      <TableHead>Change</TableHead>
                      <TableHead>Before</TableHead>
                      <TableHead>After</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedLog.diffs.map((d) => (
                      <TableRow key={d.field}>
                        <TableCell className="font-mono text-xs font-medium">{d.field}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px]">
                            {d.changeType}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {JSON.stringify(d.before)}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {JSON.stringify(d.after)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t('audit.oldValues', 'Previous Values')}
              </p>
              <pre className="max-h-56 overflow-auto rounded-md border bg-muted/50 p-3 text-xs">
                {selectedLog?.oldValues ? JSON.stringify(selectedLog.oldValues, null, 2) : 'null'}
              </pre>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t('audit.newValues', 'New Values')}
              </p>
              <pre className="max-h-56 overflow-auto rounded-md border bg-muted/50 p-3 text-xs">
                {selectedLog?.newValues ? JSON.stringify(selectedLog.newValues, null, 2) : 'null'}
              </pre>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
