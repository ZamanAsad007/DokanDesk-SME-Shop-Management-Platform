import { formatCurrency } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthContext';

interface MoneyDisplayProps {
  paisa: number | null | undefined;
  currency?: string;
  className?: string;
}

export function MoneyDisplay({ paisa, currency, className = '' }: MoneyDisplayProps) {
  const { tenant } = useAuth();
  if (paisa === null || paisa === undefined) {
    return <span className={`tabular-nums text-muted-foreground ${className}`}>—</span>;
  }
  const activeCurrency = currency || tenant?.currency || 'BDT';
  return <span className={`tabular-nums ${className}`}>{formatCurrency(paisa, activeCurrency)}</span>;
}
