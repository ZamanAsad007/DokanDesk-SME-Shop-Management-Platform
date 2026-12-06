import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ReportExportStatus } from '@dokandesk/shared';
import { Download, FileSpreadsheet, FileText, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { reportsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDateTime, triggerBlobDownload } from '@/lib/utils';
import type { ReportExportRecord } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function StatusBadge({ status }: { status: ReportExportStatus }) {
  switch (status) {
    case ReportExportStatus.COMPLETED:
      return <Badge variant="success">Completed</Badge>;
    case ReportExportStatus.FAILED:
      return <Badge variant="destructive">Failed</Badge>;
    case ReportExportStatus.PROCESSING:
      return (
        <Badge variant="warning" className="gap-1">
          <Loader2 className="h-3 w-3 animate-spin" />
          Processing
        </Badge>
      );
    case ReportExportStatus.PENDING:
    default:
      return (
        <Badge variant="secondary" className="gap-1">
          <Loader2 className="h-3 w-3 animate-spin" />
          Queued
        </Badge>
      );
  }
}

export function ExportHistoryPanel() {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const exportsQuery = useQuery({
    queryKey: ['reports', 'exports'],
    queryFn: () => reportsApi.listExports({ page: 1, limit: 15 }),
    refetchInterval: (query) => {
      const rows = query.state.data?.data ?? [];
      const hasPending = rows.some(
        (item) =>
          item.status === ReportExportStatus.PENDING ||
          item.status === ReportExportStatus.PROCESSING,
      );
      return hasPending ? 2500 : false;
    },
  });

  const handleDownload = async (job: ReportExportRecord) => {
    setDownloadingId(job.id);
    try {
      const { blob, filename } = await reportsApi.downloadExport(job.id);
      triggerBlobDownload(
        blob,
        filename || job.file_name || `${job.report_type.toLowerCase()}.${job.format.toLowerCase()}`,
      );
      toast.success('Report downloaded');
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to download report export'));
    } finally {
      setDownloadingId(null);
    }
  };

  const exports = exportsQuery.data?.data ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>Export Jobs &amp; Downloads</CardTitle>
          <CardDescription>
            Background CSV and PDF exports generated via BullMQ. Active jobs refresh automatically.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => exportsQuery.refetch()}
          disabled={exportsQuery.isFetching}
        >
          <RefreshCw className={`h-4 w-4 ${exportsQuery.isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {exportsQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : exports.length === 0 ? (
          <p className="rounded-md border border-dashed py-6 text-center text-sm text-muted-foreground">
            No exports queued yet. Click Export CSV or Export PDF on any report above.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Report</TableHead>
                <TableHead>Format</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Rows</TableHead>
                <TableHead className="text-right">Size</TableHead>
                <TableHead>Requested</TableHead>
                <TableHead className="text-right">Download</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {exports.map((job) => (
                <TableRow key={job.id}>
                  <TableCell>
                    <p className="font-medium">{job.report_type.replace(/_/g, ' ')}</p>
                    {job.error_message ? (
                      <p className="text-xs text-destructive">{job.error_message}</p>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                      {job.format === 'CSV' ? (
                        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 text-rose-600" />
                      )}
                      {job.format}
                    </span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={job.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {job.row_count ?? '—'}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                    {formatBytes(job.file_size_bytes)}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatDateTime(job.created_at)}
                  </TableCell>
                  <TableCell className="text-right">
                    {job.status === ReportExportStatus.COMPLETED ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={downloadingId === job.id}
                        onClick={() => handleDownload(job)}
                      >
                        <Download className="h-3.5 w-3.5" />
                        {downloadingId === job.id ? 'Downloading...' : 'Download'}
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
