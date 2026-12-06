import { useState } from 'react';
import { formatCurrency } from '@/lib/utils';

export interface TrendPoint {
  date: string;
  salesCount: number;
  revenuePaisa: number;
  profitPaisa: number;
}

interface TrendBarChartProps {
  data: TrendPoint[];
  currency?: string;
  showProfit?: boolean;
  height?: number;
}

export function TrendBarChart({
  data,
  currency = 'BDT',
  showProfit = true,
  height = 220,
}: TrendBarChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
        No trend data available for this period.
      </div>
    );
  }

  const maxValue = Math.max(
    1,
    ...data.map((d) => Math.max(d.revenuePaisa, showProfit ? Math.max(0, d.profitPaisa) : 0)),
  );

  const labelStep = data.length > 14 ? 5 : data.length > 7 ? 2 : 1;
  const hovered = hoveredIndex !== null ? data[hoveredIndex] : null;

  return (
    <div className="space-y-3" data-testid="trend-chart">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-primary" />
            Revenue
          </span>
          {showProfit ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
              Gross Profit
            </span>
          ) : null}
        </div>
        {hovered ? (
          <div className="rounded bg-muted px-2 py-0.5 font-medium text-foreground tabular-nums">
            {hovered.date}: {formatCurrency(hovered.revenuePaisa, currency)}
            {showProfit ? ` · Profit ${formatCurrency(hovered.profitPaisa, currency)}` : ''} (
            {hovered.salesCount} {hovered.salesCount === 1 ? 'sale' : 'sales'})
          </div>
        ) : (
          <span>Hover a day for details</span>
        )}
      </div>

      <div
        className="flex items-end gap-1 rounded-md border bg-muted/20 px-2 pb-2 pt-4"
        style={{ height }}
      >
        {data.map((point, idx) => {
          const revHeightPct = Math.max(
            point.revenuePaisa > 0 ? 4 : 1,
            Math.round((point.revenuePaisa / maxValue) * 100),
          );
          const profitHeightPct = showProfit
            ? Math.max(
                point.profitPaisa > 0 ? 4 : 0,
                Math.round((Math.max(0, point.profitPaisa) / maxValue) * 100),
              )
            : 0;

          return (
            <div
              key={point.date}
              className="group relative flex h-full flex-1 flex-col items-center justify-end"
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              <div className="flex h-full w-full items-end justify-center gap-0.5">
                <div
                  className="w-full max-w-[18px] rounded-t bg-primary/85 transition-all group-hover:bg-primary"
                  style={{ height: `${revHeightPct}%` }}
                  title={`${point.date} Revenue: ${formatCurrency(point.revenuePaisa, currency)}`}
                />
                {showProfit ? (
                  <div
                    className="w-full max-w-[14px] rounded-t bg-emerald-500/80 transition-all group-hover:bg-emerald-500"
                    style={{ height: `${profitHeightPct}%` }}
                    title={`${point.date} Profit: ${formatCurrency(point.profitPaisa, currency)}`}
                  />
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex justify-between gap-1 px-2 text-[10px] text-muted-foreground tabular-nums">
        {data.map((point, idx) => {
          const showLabel = idx % labelStep === 0 || idx === data.length - 1;
          return (
            <span key={point.date} className="flex-1 truncate text-center">
              {showLabel ? point.date.slice(5) : ''}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export interface HorizontalBarItem {
  label: string;
  valuePaisa: number;
  subLabel?: string;
}

interface HorizontalBarChartProps {
  items: HorizontalBarItem[];
  currency?: string;
  barClassName?: string;
}

export function HorizontalBarChart({
  items,
  currency = 'BDT',
  barClassName = 'bg-primary',
}: HorizontalBarChartProps) {
  if (items.length === 0) {
    return (
      <div className="flex h-32 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
        No breakdown data available.
      </div>
    );
  }

  const maxVal = Math.max(1, ...items.map((i) => Math.max(0, i.valuePaisa)));

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const pct = Math.max(item.valuePaisa > 0 ? 2 : 0, Math.round((item.valuePaisa / maxVal) * 100));
        return (
          <div key={item.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="truncate font-medium text-foreground">{item.label}</span>
              <span className="shrink-0 font-semibold tabular-nums text-foreground">
                {formatCurrency(item.valuePaisa, currency)}
                {item.subLabel ? (
                  <span className="ml-1.5 font-normal text-muted-foreground">{item.subLabel}</span>
                ) : null}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div className={`h-full rounded-full ${barClassName}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
