import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { catalogApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { CsvImportReport } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const SAMPLE_CSV = `name,sku,barcode,unit_code,cost_price,selling_price,vat_rate,reorder_level,category_name,brand_name
Basmati Rice 5kg,RICE-5KG,890123456001,pcs,450,520,0,10,Groceries,FreshCo
Soybean Oil 1L,OIL-1L,890123456002,ltr,165,185,5,15,Cooking Oil,PureDrop`;

function parsePreviewRows(csvText: string): string[][] {
  return csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8)
    .map((line) => line.split(',').map((cell) => cell.trim().replace(/^"|"$/g, '')));
}

function triggerDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function CsvImportPage() {
  const queryClient = useQueryClient();
  const [csvContent, setCsvContent] = useState(SAMPLE_CSV);
  const [report, setReport] = useState<CsvImportReport | null>(null);

  const previewRows = useMemo(() => parsePreviewRows(csvContent), [csvContent]);

  const importMutation = useMutation({
    mutationFn: () => catalogApi.importCsv(csvContent),
    onSuccess: (res) => {
      setReport(res);
      toast.success(`Imported ${res.importedCount} of ${res.totalRows} products`);
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'categories'] });
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'brands'] });
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'units'] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'CSV import failed'));
    },
  });

  const exportMutation = useMutation({
    mutationFn: () => catalogApi.exportCsv(),
    onSuccess: (csvText) => {
      triggerDownload('dokandesk-products.csv', csvText);
      toast.success('Catalog exported to CSV');
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to export catalog CSV'));
    },
  });

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvContent(String(reader.result || ''));
      setReport(null);
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="CSV Import & Export Wizard"
        description="Bulk upsert products by SKU, automatically creating missing units, categories, and brands."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={() => triggerDownload('dokandesk-sample-catalog.csv', SAMPLE_CSV)}
            >
              <Download className="h-4 w-4" />
              Sample Template
            </Button>
            <Button
              variant="outline"
              onClick={() => exportMutation.mutate()}
              disabled={exportMutation.isPending}
            >
              <FileSpreadsheet className="h-4 w-4" />
              {exportMutation.isPending ? 'Exporting...' : 'Export Catalog CSV'}
            </Button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Step 1: Upload or Paste CSV</CardTitle>
            <CardDescription>
              Required columns: <code>name, sku, unit_code, cost_price, selling_price</code>.
              Prices in CSV are in major units (e.g. Taka) and converted to integer paisa.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed bg-muted/30 p-4 text-sm font-medium hover:bg-muted/60">
              <Upload className="h-4 w-4 text-primary" />
              <span>Choose a .csv file from your computer</span>
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => handleFileUpload(e.target.files?.[0])}
              />
            </label>

            <Textarea
              rows={9}
              className="font-mono text-xs"
              value={csvContent}
              onChange={(e) => {
                setCsvContent(e.target.value);
                setReport(null);
              }}
              placeholder="Paste CSV content here..."
            />

            <Button
              className="w-full"
              onClick={() => importMutation.mutate()}
              disabled={!csvContent.trim() || importMutation.isPending}
            >
              {importMutation.isPending ? 'Importing Products...' : 'Run Import'}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Step 2: Preview & Validation Report</CardTitle>
            <CardDescription>
              Inspect parsed rows before running, then review row-level validation results.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {previewRows.length > 0 ? (
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {previewRows[0].map((col, idx) => (
                        <TableHead key={idx} className="text-xs">
                          {col}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewRows.slice(1).map((row, rIdx) => (
                      <TableRow key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <TableCell key={cIdx} className="text-xs">
                            {cell || '—'}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}

            {report ? (
              <div className="space-y-3 rounded-md border bg-muted/20 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">Total: {report.totalRows}</Badge>
                  <Badge variant="success">
                    <CheckCircle2 className="mr-1 h-3 w-3" />
                    Imported: {report.importedCount}
                  </Badge>
                  {report.failedCount > 0 ? (
                    <Badge variant="destructive">
                      <AlertCircle className="mr-1 h-3 w-3" />
                      Failed: {report.failedCount}
                    </Badge>
                  ) : null}
                </div>

                {report.errors.length > 0 ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Row</TableHead>
                        <TableHead>SKU</TableHead>
                        <TableHead>Error</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {report.errors.map((err, idx) => (
                        <TableRow key={idx}>
                          <TableCell className="text-xs">{err.row}</TableCell>
                          <TableCell className="text-xs font-mono">{err.sku || '—'}</TableCell>
                          <TableCell className="text-xs text-destructive">{err.message}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="text-xs text-emerald-700">
                    All rows imported cleanly with zero validation errors.
                  </p>
                )}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
