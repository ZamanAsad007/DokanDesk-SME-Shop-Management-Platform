import { ReportType } from '@dokandesk/shared';
import { BarChart3 } from 'lucide-react';
import type {
  DeadStockResponse,
  LowStockReportResponse,
  PayrollSummaryReportResponse,
  ProductionYieldVarianceResponse,
  PromotionPerformanceResponse,
  SalesByBranchResponse,
  SalesByCashierResponse,
  SalesByCategoryResponse,
  SalesByDayResponse,
  SalesByProductResponse,
  ShiftReportItem,
  ShopAgingReport,
  SimplePnlResponse,
  StockValuationResponse,
  SupplierPayablesReportResponse,
  VatSummaryResponse,
} from '@/lib/types';
import { formatDate, formatDateTime } from '@/lib/utils';
import { MoneyDisplay } from '@/components/shared/money-display';
import { EmptyState } from '@/components/shared/empty-state';
import { HorizontalBarChart, TrendBarChart } from '@/components/charts/SimpleCharts';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

function KpiRow({
  cards,
  currency,
}: {
  cards: Array<{ label: string; paisa?: number; text?: string; tone?: 'default' | 'positive' | 'warning' | 'destructive' }>;
  currency: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const toneClass =
          card.tone === 'positive'
            ? 'text-emerald-600'
            : card.tone === 'warning'
              ? 'text-amber-600'
              : card.tone === 'destructive'
                ? 'text-destructive'
                : 'text-foreground';
        return (
          <Card key={card.label}>
            <CardHeader className="pb-1.5">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                {card.label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className={`text-xl font-bold ${toneClass}`}>
                {card.paisa !== undefined ? (
                  <MoneyDisplay paisa={card.paisa} currency={currency} />
                ) : (
                  card.text
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

interface ReportViewerProps {
  reportType: ReportType;
  data: unknown;
  currency: string;
}

export function ReportViewer({ reportType, data, currency }: ReportViewerProps) {
  if (!data) return null;

  switch (reportType) {
    case ReportType.SALES_BY_DAY: {
      const report = data as SalesByDayResponse;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'Total Invoices', text: String(report.summary.salesCount) },
              { label: 'Net Sales', paisa: report.summary.netSalesPaisa },
              { label: 'COGS', paisa: report.summary.cogsPaisa },
              {
                label: 'Gross Profit',
                paisa: report.summary.grossProfitPaisa,
                tone: report.summary.grossProfitPaisa >= 0 ? 'positive' : 'destructive',
              },
            ]}
          />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Daily Revenue &amp; Profit</CardTitle>
            </CardHeader>
            <CardContent>
              <TrendBarChart
                currency={currency}
                data={report.items.map((r) => ({
                  date: r.date,
                  salesCount: r.salesCount,
                  revenuePaisa: r.netSalesPaisa,
                  profitPaisa: r.grossProfitPaisa,
                }))}
              />
            </CardContent>
          </Card>
          {report.items.length === 0 ? (
            <EmptyState icon={BarChart3} title="No sales found" description="Adjust filters to view daily sales." />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Invoices</TableHead>
                    <TableHead className="text-right">Gross Sales</TableHead>
                    <TableHead className="text-right">Discounts</TableHead>
                    <TableHead className="text-right">VAT</TableHead>
                    <TableHead className="text-right">Net Sales</TableHead>
                    <TableHead className="text-right">Gross Profit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.items.map((row) => (
                    <TableRow key={row.date}>
                      <TableCell className="font-medium tabular-nums">{row.date}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.salesCount}</TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={row.grossSalesPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={row.discountPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={row.vatPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        <MoneyDisplay paisa={row.netSalesPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right font-semibold text-emerald-600">
                        <MoneyDisplay paisa={row.grossProfitPaisa} currency={currency} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      );
    }

    case ReportType.SALES_BY_PRODUCT:
    case ReportType.PROFIT_BY_PRODUCT: {
      const report = data as SalesByProductResponse;
      const isProfitFocus = reportType === ReportType.PROFIT_BY_PRODUCT;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'Products Sold', text: String(report.summary.totalProducts) },
              { label: 'Net Units', text: String(report.summary.netQuantity) },
              { label: 'Net Revenue', paisa: report.summary.netRevenuePaisa },
              { label: 'Gross Profit', paisa: report.summary.grossProfitPaisa, tone: 'positive' },
            ]}
          />
          {report.items.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Top Products by {isProfitFocus ? 'Gross Profit' : 'Net Revenue'}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <HorizontalBarChart
                  currency={currency}
                  barClassName={isProfitFocus ? 'bg-emerald-600' : 'bg-primary'}
                  items={report.items.slice(0, 8).map((item) => ({
                    label: `${item.productName} (${item.sku})`,
                    valuePaisa: isProfitFocus ? item.grossProfitPaisa : item.netRevenuePaisa,
                    subLabel: `· ${item.netQuantity} units (${item.marginPercent.toFixed(1)}%)`,
                  }))}
                />
              </CardContent>
            </Card>
          ) : null}
          {report.items.length === 0 ? (
            <EmptyState icon={BarChart3} title="No product sales" description="No product sales match the selected filters." />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Net Qty</TableHead>
                    <TableHead className="text-right">Net Revenue</TableHead>
                    <TableHead className="text-right">COGS</TableHead>
                    <TableHead className="text-right">Gross Profit</TableHead>
                    <TableHead className="text-right">Margin</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.items.map((item) => (
                    <TableRow key={item.productId}>
                      <TableCell>
                        <p className="font-medium">{item.productName}</p>
                        <p className="text-xs text-muted-foreground">{item.sku}</p>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{item.categoryName}</TableCell>
                      <TableCell className="text-right tabular-nums">{item.netQuantity}</TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={item.netRevenuePaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={item.cogsPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right font-semibold text-emerald-600">
                        <MoneyDisplay paisa={item.grossProfitPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{item.marginPercent.toFixed(1)}%</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      );
    }

    case ReportType.SALES_BY_CATEGORY: {
      const report = data as SalesByCategoryResponse;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'Categories', text: String(report.items.length) },
              { label: 'Net Revenue', paisa: report.summary.netRevenuePaisa },
              { label: 'COGS', paisa: report.summary.cogsPaisa },
              { label: 'Gross Profit', paisa: report.summary.grossProfitPaisa, tone: 'positive' },
            ]}
          />
          {report.items.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Revenue Share by Category</CardTitle>
              </CardHeader>
              <CardContent>
                <HorizontalBarChart
                  currency={currency}
                  items={report.items.map((c) => ({
                    label: c.categoryName,
                    valuePaisa: c.netRevenuePaisa,
                    subLabel: `· ${c.quantitySold} units`,
                  }))}
                />
              </CardContent>
            </Card>
          ) : null}
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">SKUs</TableHead>
                  <TableHead className="text-right">Units Sold</TableHead>
                  <TableHead className="text-right">Net Revenue</TableHead>
                  <TableHead className="text-right">VAT</TableHead>
                  <TableHead className="text-right">Gross Profit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.items.map((c) => (
                  <TableRow key={c.categoryId ?? c.categoryName}>
                    <TableCell className="font-medium">{c.categoryName}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.productCount}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.quantitySold}</TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={c.netRevenuePaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={c.vatPaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right font-semibold text-emerald-600">
                      <MoneyDisplay paisa={c.grossProfitPaisa} currency={currency} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      );
    }

    case ReportType.SALES_BY_CASHIER: {
      const report = data as SalesByCashierResponse;
      return report.items.length === 0 ? (
        <EmptyState icon={BarChart3} title="No cashier sales" description="No sales recorded for the selected filters." />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cashier</TableHead>
                <TableHead className="text-right">Invoices</TableHead>
                <TableHead className="text-right">Voided</TableHead>
                <TableHead className="text-right">Total Sales</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead className="text-right">Due</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.items.map((row) => (
                <TableRow key={row.cashierId}>
                  <TableCell>
                    <p className="font-medium">{row.cashierName}</p>
                    <p className="text-xs text-muted-foreground">{row.cashierEmail}</p>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.salesCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.voidedCount}</TableCell>
                  <TableCell className="text-right font-medium">
                    <MoneyDisplay paisa={row.totalSalesPaisa} currency={currency} />
                  </TableCell>
                  <TableCell className="text-right text-emerald-600">
                    <MoneyDisplay paisa={row.paidPaisa} currency={currency} />
                  </TableCell>
                  <TableCell className="text-right text-amber-600">
                    <MoneyDisplay paisa={row.duePaisa} currency={currency} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      );
    }

    case ReportType.SALES_BY_BRANCH: {
      const report = data as SalesByBranchResponse;
      return (
        <div className="space-y-4">
          {report.items.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Sales by Branch</CardTitle>
              </CardHeader>
              <CardContent>
                <HorizontalBarChart
                  currency={currency}
                  items={report.items.map((b) => ({
                    label: `${b.branchName} (${b.branchCode})`,
                    valuePaisa: b.totalSalesPaisa,
                    subLabel: `· ${b.salesCount} sales`,
                  }))}
                />
              </CardContent>
            </Card>
          ) : null}
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Branch</TableHead>
                  <TableHead className="text-right">Invoices</TableHead>
                  <TableHead className="text-right">Net Revenue</TableHead>
                  <TableHead className="text-right">VAT</TableHead>
                  <TableHead className="text-right">Total Sales</TableHead>
                  <TableHead className="text-right">Gross Profit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.items.map((b) => (
                  <TableRow key={b.branchId}>
                    <TableCell className="font-medium">
                      {b.branchName} ({b.branchCode})
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{b.salesCount}</TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={b.netRevenuePaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={b.vatPaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      <MoneyDisplay paisa={b.totalSalesPaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right font-semibold text-emerald-600">
                      <MoneyDisplay paisa={b.grossProfitPaisa} currency={currency} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      );
    }

    case ReportType.PROFIT_AND_LOSS: {
      const pnl = data as SimplePnlResponse;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'Net Revenue (Excl. VAT)', paisa: pnl.netRevenuePaisa },
              { label: 'COGS', paisa: pnl.cogsPaisa },
              {
                label: `Gross Profit (${pnl.grossMarginPercent.toFixed(1)}%)`,
                paisa: pnl.grossProfitPaisa,
                tone: pnl.grossProfitPaisa >= 0 ? 'positive' : 'destructive',
              },
              {
                label: `Net Profit (${pnl.netMarginPercent.toFixed(1)}%)`,
                paisa: pnl.netProfitPaisa,
                tone: pnl.netProfitPaisa >= 0 ? 'positive' : 'destructive',
              },
            ]}
          />
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Profit &amp; Loss Statement</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Gross Sales (after discounts, excl. VAT)</span>
                  <MoneyDisplay paisa={pnl.grossSalesPaisa} currency={currency} />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Less: Sale Returns</span>
                  <span className="text-destructive">
                    -<MoneyDisplay paisa={pnl.saleReturnsPaisa} currency={currency} />
                  </span>
                </div>
                <div className="flex justify-between border-t pt-2 font-semibold">
                  <span>Net Revenue</span>
                  <MoneyDisplay paisa={pnl.netRevenuePaisa} currency={currency} />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Less: Cost of Goods Sold (COGS)</span>
                  <span className="text-destructive">
                    -<MoneyDisplay paisa={pnl.cogsPaisa} currency={currency} />
                  </span>
                </div>
                <div className="flex justify-between border-t pt-2 font-semibold">
                  <span>Gross Profit ({pnl.grossMarginPercent.toFixed(1)}%)</span>
                  <MoneyDisplay paisa={pnl.grossProfitPaisa} currency={currency} />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Less: Operating Expenses</span>
                  <span className="text-destructive">
                    -<MoneyDisplay paisa={pnl.expensesPaisa} currency={currency} />
                  </span>
                </div>
                <div className="flex justify-between border-t pt-2 text-base font-bold">
                  <span>Net Profit ({pnl.netMarginPercent.toFixed(1)}%)</span>
                  <span className={pnl.netProfitPaisa >= 0 ? 'text-emerald-600' : 'text-destructive'}>
                    <MoneyDisplay paisa={pnl.netProfitPaisa} currency={currency} />
                  </span>
                </div>
                <div className="flex justify-between pt-2 text-xs text-muted-foreground">
                  <span>VAT Collected (Pass-through Liability)</span>
                  <MoneyDisplay paisa={pnl.vatCollectedPaisa} currency={currency} />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Operating Expenses by Category</CardTitle>
              </CardHeader>
              <CardContent>
                <HorizontalBarChart
                  currency={currency}
                  barClassName="bg-amber-500"
                  items={pnl.expensesByCategory.map((e) => ({
                    label: e.categoryName,
                    valuePaisa: e.totalPaisa,
                  }))}
                />
              </CardContent>
            </Card>
          </div>
        </div>
      );
    }

    case ReportType.VAT_SUMMARY: {
      const vat = data as VatSummaryResponse;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'Net Output VAT (Sales)', paisa: vat.netOutputVatPaisa },
              { label: 'Input VAT (Purchases)', paisa: vat.inputVatPaisa },
              { label: 'Returned VAT', paisa: vat.returnedVatPaisa, tone: 'warning' },
              {
                label: 'Net VAT Payable',
                paisa: vat.netVatPayablePaisa,
                tone: vat.netVatPayablePaisa >= 0 ? 'destructive' : 'positive',
              },
            ]}
          />
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>VAT Rate</TableHead>
                  <TableHead className="text-right">Taxable Sales</TableHead>
                  <TableHead className="text-right">Output VAT</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vat.byRate.map((r) => (
                  <TableRow key={r.vatRatePercent}>
                    <TableCell className="font-medium">{r.vatRatePercent}%</TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={r.taxableSalesPaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      <MoneyDisplay paisa={r.outputVatPaisa} currency={currency} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      );
    }

    case ReportType.STOCK_VALUATION: {
      const val = data as StockValuationResponse;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'SKUs in Stock', text: `${val.summary.skuCount} (${val.summary.totalUnits} units)` },
              { label: 'Cost Valuation', paisa: val.summary.totalCostValuationPaisa },
              { label: 'Retail Valuation', paisa: val.summary.totalRetailValuationPaisa },
              { label: 'Potential Profit', paisa: val.summary.totalPotentialProfitPaisa, tone: 'positive' },
            ]}
          />
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Branch</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Unit Cost</TableHead>
                  <TableHead className="text-right">Cost Value</TableHead>
                  <TableHead className="text-right">Retail Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {val.items.map((item) => (
                  <TableRow key={`${item.productId}-${item.branchId}`}>
                    <TableCell>
                      <p className="font-medium">{item.productName}</p>
                      <p className="text-xs text-muted-foreground">{item.sku} · {item.categoryName}</p>
                    </TableCell>
                    <TableCell className="text-sm">{item.branchName}</TableCell>
                    <TableCell className="text-right tabular-nums">{item.currentQuantity}</TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={item.unitCostPaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      <MoneyDisplay paisa={item.costValuationPaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={item.retailValuationPaisa} currency={currency} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      );
    }

    case ReportType.DEAD_STOCK: {
      const dead = data as DeadStockResponse;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'Threshold', text: `${dead.thresholdDays} days without sale` },
              { label: 'Dead Stock SKUs', text: String(dead.totalCount), tone: 'warning' },
              { label: 'Locked Capital (Cost)', paisa: dead.totalDeadStockValuePaisa, tone: 'destructive' },
              { label: 'Status', text: dead.totalCount === 0 ? 'Healthy' : 'Action Needed' },
            ]}
          />
          {dead.items.length === 0 ? (
            <EmptyState icon={BarChart3} title="No dead stock" description="All stocked items had recent sales." />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead className="text-right">On Hand</TableHead>
                    <TableHead className="text-right">Cost Value</TableHead>
                    <TableHead>Last Sold</TableHead>
                    <TableHead className="text-right">Days Idle</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dead.items.map((item) => (
                    <TableRow key={`${item.productId}-${item.branchId}`}>
                      <TableCell>
                        <p className="font-medium">{item.productName}</p>
                        <p className="text-xs text-muted-foreground">{item.sku}</p>
                      </TableCell>
                      <TableCell>{item.branchName}</TableCell>
                      <TableCell className="text-right tabular-nums">{item.currentQuantity}</TableCell>
                      <TableCell className="text-right font-medium">
                        <MoneyDisplay paisa={item.costValuationPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {item.lastSoldAt ? formatDate(item.lastSoldAt) : 'Never sold'}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.daysSinceLastSale !== null ? `${item.daysSinceLastSale}d` : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      );
    }

    case ReportType.LOW_STOCK: {
      const low = data as LowStockReportResponse;
      return low.items.length === 0 ? (
        <EmptyState icon={BarChart3} title="No low-stock items" description="All active products are above reorder levels." />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead className="text-right">On Hand</TableHead>
                <TableHead className="text-right">Reorder Level</TableHead>
                <TableHead className="text-right">Shortfall</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {low.items.map((item) => (
                <TableRow key={`${item.productId}-${item.branchId}`}>
                  <TableCell>
                    <p className="font-medium">{item.productName}</p>
                    <p className="text-xs text-muted-foreground">{item.sku}</p>
                  </TableCell>
                  <TableCell>{item.branchName}</TableCell>
                  <TableCell className="text-right tabular-nums">{item.currentQuantity}</TableCell>
                  <TableCell className="text-right tabular-nums">{item.reorderLevel}</TableCell>
                  <TableCell className="text-right">
                    <Badge variant={item.currentQuantity <= 0 ? 'destructive' : 'warning'}>
                      -{item.shortfall}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      );
    }

    case ReportType.DUES_AGING: {
      const aging = data as ShopAgingReport;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'Total Receivables', paisa: aging.totalDuePaisa, tone: 'warning' },
              { label: '0–30 Days', paisa: aging.totalDays0To30Paisa },
              { label: '31–60 Days', paisa: aging.totalDays31To60Paisa, tone: 'warning' },
              { label: '60+ Days Overdue', paisa: aging.totalDays61PlusPaisa, tone: 'destructive' },
            ]}
          />
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead className="text-right">0–30 Days</TableHead>
                  <TableHead className="text-right">31–60 Days</TableHead>
                  <TableHead className="text-right">60+ Days</TableHead>
                  <TableHead className="text-right">Total Due</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {aging.customers.map((c) => (
                  <TableRow key={c.customerId}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{c.phone || '—'}</TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={c.aging.days0To30Paisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={c.aging.days31To60Paisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right text-destructive">
                      <MoneyDisplay paisa={c.aging.days61PlusPaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      <MoneyDisplay paisa={c.currentDuePaisa} currency={currency} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      );
    }

    case ReportType.SUPPLIER_PAYABLES: {
      const sup = data as SupplierPayablesReportResponse;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'Active Suppliers', text: String(sup.summary.supplierCount) },
              { label: 'Suppliers With Balance', text: String(sup.summary.suppliersWithPayableCount) },
              { label: 'Total Payable', paisa: sup.summary.totalPayablePaisa, tone: 'destructive' },
              { label: 'Total Advance', paisa: sup.summary.totalAdvancePaisa, tone: 'positive' },
            ]}
          />
          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead className="text-right">Opening Balance</TableHead>
                  <TableHead className="text-right">Current Payable</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sup.items.map((s) => (
                  <TableRow key={s.supplierId}>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {s.contactPerson || s.phone || '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyDisplay paisa={s.openingBalancePaisa} currency={currency} />
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      <MoneyDisplay paisa={s.currentBalancePaisa} currency={currency} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      );
    }

    case ReportType.SHIFT_SUMMARY: {
      const shifts = (data as { data: ShiftReportItem[] }).data ?? [];
      return shifts.length === 0 ? (
        <EmptyState icon={BarChart3} title="No shifts found" description="No shifts match the selected filters." />
      ) : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Opened</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Cashier</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Sales</TableHead>
                <TableHead className="text-right">Opening Float</TableHead>
                <TableHead className="text-right">Expected Cash</TableHead>
                <TableHead className="text-right">Counted Cash</TableHead>
                <TableHead className="text-right">Variance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shifts.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="text-xs">{formatDateTime(s.opened_at)}</TableCell>
                  <TableCell>{s.branch?.name ?? '—'}</TableCell>
                  <TableCell>{s.cashier?.name ?? '—'}</TableCell>
                  <TableCell>
                    <Badge variant={s.status === 'OPEN' ? 'success' : 'secondary'}>
                      {s.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{s._count?.sales ?? 0}</TableCell>
                  <TableCell className="text-right">
                    <MoneyDisplay paisa={s.opening_float_paisa} currency={currency} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyDisplay paisa={s.expected_cash_paisa} currency={currency} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyDisplay paisa={s.counted_cash_paisa} currency={currency} />
                  </TableCell>
                  <TableCell className="text-right font-medium">
                    <MoneyDisplay
                      paisa={s.variance_paisa}
                      currency={currency}
                      className={
                        (s.variance_paisa ?? 0) < 0
                          ? 'text-destructive'
                          : (s.variance_paisa ?? 0) > 0
                            ? 'text-emerald-600'
                            : ''
                      }
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      );
    }

    case ReportType.PROMOTION_PERFORMANCE: {
      const perf = data as PromotionPerformanceResponse;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'Total Redemptions', text: String(perf.summary.totalRedemptions) },
              {
                label: 'Discount Given',
                paisa: perf.summary.totalDiscountGivenPaisa,
                tone: 'warning',
              },
              {
                label: 'Promo Net Sales',
                paisa: perf.summary.totalPromoNetSalesPaisa,
                tone: 'positive',
              },
              {
                label: 'Non-Promo Avg Order',
                paisa: perf.summary.nonPromoAvgOrderValuePaisa,
              },
            ]}
          />
          {perf.items.length === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No promotion activity"
              description="No promotions found for the selected filter window."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Promotion</TableHead>
                    <TableHead>Type / Scope</TableHead>
                    <TableHead className="text-right">Redemptions</TableHead>
                    <TableHead className="text-right">Discount Given</TableHead>
                    <TableHead className="text-right">Promo Gross Sales</TableHead>
                    <TableHead className="text-right">Promo Net Sales</TableHead>
                    <TableHead className="text-right">Incremental Lift</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {perf.items.map((item) => (
                    <TableRow key={item.promotionId}>
                      <TableCell>
                        <div className="font-medium">{item.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {item.code ? `${item.code} · ` : ''}
                          {item.isActive ? 'Active' : 'Inactive'}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {item.type} · {item.scope}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.redemptionsCount}
                      </TableCell>
                      <TableCell className="text-right text-amber-700">
                        <MoneyDisplay paisa={item.discountGivenPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={item.promoGrossSalesPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right font-semibold">
                        <MoneyDisplay paisa={item.promoNetSalesPaisa} currency={currency} />
                      </TableCell>
                      <TableCell
                        className={`text-right font-medium ${
                          item.incrementalLiftPaisa >= 0 ? 'text-emerald-600' : 'text-destructive'
                        }`}
                      >
                        <MoneyDisplay paisa={item.incrementalLiftPaisa} currency={currency} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      );
    }

    case ReportType.PRODUCTION_YIELD_VARIANCE: {
      const yieldReport = data as ProductionYieldVarianceResponse;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'Completed Batches', text: String(yieldReport.summary.totalOrders) },
              {
                label: 'Average Yield Rate',
                text: `${yieldReport.summary.averageYieldRatePercent}%`,
                tone: yieldReport.summary.averageYieldRatePercent >= 95 ? 'positive' : 'warning',
              },
              {
                label: 'Total Production Cost',
                paisa: yieldReport.summary.totalProductionCostPaisa,
              },
              {
                label: 'Wastage Cost',
                paisa: yieldReport.summary.totalWastageCostPaisa,
                tone: yieldReport.summary.totalWastageCostPaisa > 0 ? 'destructive' : 'default',
              },
            ]}
          />
          {yieldReport.items.length === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No completed production batches"
              description="Complete a production order to inspect planned vs actual yield variance."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order #</TableHead>
                    <TableHead>Recipe / Product</TableHead>
                    <TableHead className="text-right">Planned</TableHead>
                    <TableHead className="text-right">Actual</TableHead>
                    <TableHead className="text-right">Wastage</TableHead>
                    <TableHead className="text-right">Variance</TableHead>
                    <TableHead className="text-right">Yield %</TableHead>
                    <TableHead className="text-right">Unit Cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {yieldReport.items.map((item) => (
                    <TableRow key={item.orderId}>
                      <TableCell>
                        <div className="font-mono text-xs font-medium">{item.orderNumber}</div>
                        <div className="text-xs text-muted-foreground">{item.branchName}</div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{item.finishedProductName}</div>
                        <div className="text-xs text-muted-foreground">
                          {item.recipeCode} · {item.recipeName}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.plannedOutputQty} {item.unitCode}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-medium">
                        {item.actualOutputQty} {item.unitCode}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-amber-700">
                        {item.wastageOutputQty} {item.unitCode}
                      </TableCell>
                      <TableCell
                        className={`text-right tabular-nums font-medium ${
                          item.yieldVarianceQty >= 0 ? 'text-emerald-600' : 'text-destructive'
                        }`}
                      >
                        {item.yieldVarianceQty > 0 ? `+${item.yieldVarianceQty}` : item.yieldVarianceQty}{' '}
                        {item.unitCode}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.yieldRatePercent}%
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={item.unitCostPaisa} currency={currency} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      );
    }

    case ReportType.PAYROLL_SUMMARY: {
      const payroll = data as PayrollSummaryReportResponse;
      return (
        <div className="space-y-4">
          <KpiRow
            currency={currency}
            cards={[
              { label: 'Payroll Runs', text: String(payroll.summary.totalRuns) },
              { label: 'Total Gross', paisa: payroll.summary.totalGrossPaisa },
              {
                label: 'Total Commissions',
                paisa: payroll.summary.totalCommissionPaisa,
                tone: 'positive',
              },
              {
                label: 'Paid Net Total',
                paisa: payroll.summary.paidNetPaisa,
                tone: 'positive',
              },
            ]}
          />
          {payroll.items.length === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No payroll runs"
              description="Generate a monthly payroll run in Staff & Payroll to view summary metrics."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Run #</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Staff</TableHead>
                    <TableHead className="text-right">Gross</TableHead>
                    <TableHead className="text-right">Commission</TableHead>
                    <TableHead className="text-right">Adv. Recovery</TableHead>
                    <TableHead className="text-right">Net Pay</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payroll.items.map((item) => (
                    <TableRow key={item.runId}>
                      <TableCell>
                        <div className="font-mono text-xs font-medium">{item.runNumber}</div>
                        <div className="text-xs text-muted-foreground">{item.branchName}</div>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {item.year}-{String(item.month).padStart(2, '0')}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{item.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{item.totalEmployees}</TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={item.totalGrossPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right text-emerald-700">
                        <MoneyDisplay paisa={item.totalCommissionPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right text-amber-700">
                        <MoneyDisplay paisa={item.totalAdvanceRecoveryPaisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right font-semibold">
                        <MoneyDisplay paisa={item.totalNetPaisa} currency={currency} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      );
    }

    default:
      return null;
  }
}
