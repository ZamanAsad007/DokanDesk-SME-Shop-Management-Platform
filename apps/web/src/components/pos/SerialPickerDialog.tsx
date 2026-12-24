import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { normalizeSerialNumber } from '@dokandesk/shared';
import { Check, QrCode, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { inventoryApi } from '@/lib/endpoints';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface SerialPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: string;
  productId: string;
  productName: string;
  requiredQty: number;
  selectedSerials: string[];
  onConfirm: (serials: string[]) => void;
}

export function SerialPickerDialog({
  open,
  onOpenChange,
  branchId,
  productId,
  productName,
  requiredQty,
  selectedSerials,
  onConfirm,
}: SerialPickerDialogProps) {
  const [scanInput, setScanInput] = useState('');
  const [draftSerials, setDraftSerials] = useState<string[]>(selectedSerials);

  useEffect(() => {
    if (open) {
      setDraftSerials(selectedSerials);
      setScanInput('');
    }
  }, [open, selectedSerials]);

  const availableQuery = useQuery({
    queryKey: ['pos', 'available-serials', branchId, productId, scanInput],
    queryFn: () =>
      inventoryApi.listAvailableSerials({
        branchId,
        productId,
        search: scanInput.trim() || undefined,
        limit: 50,
      }),
    enabled: open && Boolean(branchId) && Boolean(productId),
  });

  const available = availableQuery.data?.items ?? [];

  const toggleSerial = (sn: string) => {
    const normalized = normalizeSerialNumber(sn);
    if (draftSerials.includes(normalized)) {
      setDraftSerials((prev) => prev.filter((s) => s !== normalized));
      return;
    }
    if (draftSerials.length >= requiredQty) {
      toast.warning(`Only ${requiredQty} serial(s) required for current quantity`);
      return;
    }
    setDraftSerials((prev) => [...prev, normalized]);
  };

  const handleScanEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const normalized = normalizeSerialNumber(scanInput);
    if (!normalized) return;

    const exact = available.find((a) => a.serial_number === normalized);
    if (!exact) {
      toast.error(`Serial '${normalized}' is not available in stock at this branch`);
      return;
    }
    if (!draftSerials.includes(normalized)) {
      if (draftSerials.length >= requiredQty) {
        toast.warning(`Already selected ${requiredQty} serial(s)`);
        return;
      }
      setDraftSerials((prev) => [...prev, normalized]);
    }
    setScanInput('');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-primary" />
            Select Serial / IMEI · {productName}
          </DialogTitle>
          <DialogDescription>
            Choose or scan {requiredQty} available in-stock serial number(s) for this branch.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pos-serial-scan">Scan or Filter Serial / IMEI</Label>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="pos-serial-scan"
                autoFocus
                placeholder="Scan IMEI/serial and press Enter..."
                className="pl-9 font-mono text-sm"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                onKeyDown={handleScanEnter}
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-muted-foreground">
              Selected ({draftSerials.length} / {requiredQty})
            </span>
            {draftSerials.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={() => setDraftSerials([])}
              >
                Clear
              </Button>
            ) : null}
          </div>

          {draftSerials.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {draftSerials.map((sn) => (
                <Badge key={sn} variant="default" className="gap-1 font-mono text-xs">
                  {sn}
                  <button
                    type="button"
                    aria-label={`Remove ${sn}`}
                    onClick={() => toggleSerial(sn)}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
          ) : null}

          <div className="max-h-56 overflow-y-auto rounded-md border divide-y">
            {availableQuery.isLoading ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                Loading available serials...
              </div>
            ) : available.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                No matching in-stock serials found in this branch.
              </div>
            ) : (
              available.map((item) => {
                const isSelected = draftSerials.includes(item.serial_number);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleSerial(item.serial_number)}
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors ${
                      isSelected ? 'bg-primary/10 font-semibold text-primary' : 'hover:bg-muted'
                    }`}
                  >
                    <span className="font-mono">{item.serial_number}</span>
                    {isSelected ? <Check className="h-4 w-4 text-primary" /> : null}
                  </button>
                );
              })
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={draftSerials.length !== requiredQty}
            onClick={() => {
              onConfirm(draftSerials);
              onOpenChange(false);
            }}
          >
            Confirm ({draftSerials.length}/{requiredQty})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
