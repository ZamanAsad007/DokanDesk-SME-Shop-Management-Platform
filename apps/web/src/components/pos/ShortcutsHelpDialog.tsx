import { Keyboard } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ShortcutsHelpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SHORTCUT_ITEMS = [
  { keys: 'F1', description: 'Open or close keyboard shortcuts help' },
  { keys: 'F2', description: 'Focus product search / barcode scanner input' },
  { keys: 'F4', description: 'Open customer picker & quick-add dialog' },
  { keys: 'F6', description: 'View and resume held (parked) carts' },
  { keys: 'F7', description: 'Hold (park) the current active cart' },
  { keys: 'F8', description: 'Clear all items in the current cart' },
  { keys: 'F9 / F12', description: 'Open split payment & checkout modal' },
  { keys: 'Enter', description: 'Add exact barcode/SKU match from search, or confirm payment' },
  { keys: 'Esc', description: 'Close active modal and refocus search/scan input' },
];

export function ShortcutsHelpDialog({ open, onOpenChange }: ShortcutsHelpDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard className="h-5 w-5 text-primary" />
            POS Keyboard Shortcuts
          </DialogTitle>
          <DialogDescription>
            Speed through checkout without touching the mouse.
          </DialogDescription>
        </DialogHeader>

        <div className="divide-y rounded-md border">
          {SHORTCUT_ITEMS.map((item) => (
            <div key={item.keys} className="flex items-center justify-between gap-4 px-3 py-2.5 text-sm">
              <span className="text-muted-foreground">{item.description}</span>
              <kbd className="shrink-0 rounded border bg-muted px-2 py-0.5 font-mono text-xs font-semibold text-foreground">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
