import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PaginationMeta } from '@/lib/types';

interface PaginationControlsProps {
  meta?: PaginationMeta;
  onPageChange: (page: number) => void;
}

export function PaginationControls({ meta, onPageChange }: PaginationControlsProps) {
  if (!meta || meta.totalPages <= 1) {
    return meta ? (
      <div className="text-xs text-muted-foreground">
        Showing {meta.total} {meta.total === 1 ? 'record' : 'records'}
      </div>
    ) : null;
  }

  return (
    <div className="flex items-center justify-between gap-4 border-t pt-4">
      <p className="text-xs text-muted-foreground">
        Page {meta.page} of {meta.totalPages} ({meta.total} total)
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={meta.page <= 1}
          onClick={() => onPageChange(meta.page - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={meta.page >= meta.totalPages}
          onClick={() => onPageChange(meta.page + 1)}
        >
          Next
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
