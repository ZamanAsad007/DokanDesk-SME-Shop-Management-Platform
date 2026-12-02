import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toPaisa } from '@dokandesk/shared';
import { Clock } from 'lucide-react';
import { toast } from 'sonner';
import { salesApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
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

interface OpenShiftDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: string;
}

export function OpenShiftDialog({ open, onOpenChange, branchId }: OpenShiftDialogProps) {
  const queryClient = useQueryClient();
  const [openingFloat, setOpeningFloat] = useState('0');
  const [notes, setNotes] = useState('');

  const openMutation = useMutation({
    mutationFn: () =>
      salesApi.openShift({
        branchId,
        openingFloatPaisa: toPaisa(Number(openingFloat || 0)),
        notes: notes.trim() || null,
      }),
    onSuccess: () => {
      toast.success('Cashier shift opened');
      void queryClient.invalidateQueries({ queryKey: ['pos', 'current-shift'] });
      void queryClient.invalidateQueries({ queryKey: ['sales', 'shifts'] });
      setOpeningFloat('0');
      setNotes('');
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to open shift'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericFloat = Number(openingFloat || 0);
    if (!Number.isFinite(numericFloat) || numericFloat < 0) {
      toast.error('Opening float cannot be negative');
      return;
    }
    openMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-primary" />
            Open Cashier Shift
          </DialogTitle>
          <DialogDescription>
            Enter the starting cash drawer float for your shift in this branch.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="shift-opening-float">Opening Float</Label>
            <Input
              id="shift-opening-float"
              type="number"
              min="0"
              step="0.01"
              value={openingFloat}
              onChange={(e) => setOpeningFloat(e.target.value)}
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="shift-notes">Notes (optional)</Label>
            <Input
              id="shift-notes"
              placeholder="Morning register"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={openMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={openMutation.isPending}>
              {openMutation.isPending ? 'Opening...' : 'Open Shift'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
