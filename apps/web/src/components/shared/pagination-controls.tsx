import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PaginationMeta } from '@/lib/types';

interface PaginationControlsProps {
  meta?: PaginationMeta;
  onPageChange: (page: number) => void;
}

export function PaginationControls({ meta, onPageChange }: PaginationControlsProps) {
  if (!meta) return null;
  const page = meta.page ?? 1;
  const limit = meta.limit ?? 20;
  const total = meta.total ?? 0;
  const totalPages = meta.totalPages ?? Math.max(1, Math.ceil(total / Math.max(1, limit)));

  if (totalPages <= 1) {
    return (
      <div className="text-xs text-muted-foreground">
        Showing {total} {total === 1 ? 'record' : 'records'}
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-4 border-t pt-4">
      <p className="text-xs text-muted-foreground">
        Page {page} of {totalPages} ({total} total)
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
