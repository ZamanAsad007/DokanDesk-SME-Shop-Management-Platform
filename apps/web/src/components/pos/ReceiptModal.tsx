import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Download, Printer, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { salesApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { SaleDetail } from '@/lib/types';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ReceiptModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sale: SaleDetail | null;
  onStartNewSale: () => void;
}

export function ReceiptModal({
  open,
  onOpenChange,
  sale,
  onStartNewSale,
}: ReceiptModalProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const receiptQuery = useQuery({
    queryKey: ['pos', 'receipt-html', sale?.id],
    queryFn: () => salesApi.getReceiptHtml(sale!.id),
    enabled: open && Boolean(sale?.id),
  });

  if (!sale) return null;

  const handlePrintReceipt = () => {
    const win = iframeRef.current?.contentWindow;
    if (win) {
      win.focus();
      win.print();
      return;
    }
    if (receiptQuery.data) {
      const popup = window.open('', '_blank', 'width=380,height=640');
      if (popup) {
        popup.document.write(receiptQuery.data);
        popup.document.close();
        popup.focus();
        popup.print();
      }
    }
  };

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const { blob, filename } = await salesApi.downloadInvoicePdf(sale.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename || `invoice-${sale.invoice_number}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ${link.download}`);
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to download A4 invoice PDF'));
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            Sale Completed · {sale.invoice_number}
          </DialogTitle>
          <DialogDescription>
            Print the 80mm thermal receipt or download the A4 tax invoice PDF.
          </DialogDescription>
        </DialogHeader>

        {/* Sale Quick Summary */}
        <div className="grid grid-cols-2 gap-2 rounded-lg border bg-emerald-50/60 p-3 text-sm sm:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">Total</p>
            <p className="font-bold">
              <MoneyDisplay paisa={sale.total_paisa} />
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Paid</p>
            <p className="font-semibold">
              <MoneyDisplay paisa={sale.paid_paisa} />
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Change</p>
            <p className="font-semibold text-primary">
              <MoneyDisplay paisa={sale.change_paisa} />
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Due</p>
            <p className={`font-semibold ${sale.due_paisa > 0 ? 'text-amber-700' : ''}`}>
              <MoneyDisplay paisa={sale.due_paisa} />
            </p>
          </div>
        </div>

        {/* 80mm Thermal Receipt Preview */}
        <div className="flex justify-center rounded-lg border bg-muted/40 p-3">
          {receiptQuery.isLoading ? (
            <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
              Loading 80mm thermal receipt preview...
            </div>
          ) : receiptQuery.isError ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 text-center text-sm text-destructive">
              <p>Could not load thermal receipt preview.</p>
              <Button type="button" variant="outline" size="sm" onClick={() => receiptQuery.refetch()}>
                Retry Preview
              </Button>
            </div>
          ) : (
            <iframe
              ref={iframeRef}
              title={`Receipt ${sale.invoice_number}`}
              srcDoc={receiptQuery.data ?? ''}
              className="h-80 w-[84mm] rounded border bg-white shadow-sm"
            />
          )}
        </div>

        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={handlePrintReceipt}
              disabled={!receiptQuery.data}
            >
              <Printer className="h-4 w-4" />
              Print 80mm Receipt
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
            >
              <Download className="h-4 w-4" />
              {downloadingPdf ? 'Downloading...' : 'Download A4 PDF'}
            </Button>
          </div>

          <Button type="button" onClick={onStartNewSale}>
            <RotateCcw className="h-4 w-4" />
            New Sale
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
