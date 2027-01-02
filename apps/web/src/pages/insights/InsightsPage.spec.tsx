import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Permission, Role } from '@dokandesk/shared';
import { InsightsPage } from './InsightsPage';

const mockGetAbc = vi.fn();
const mockGetMargins = vi.fn();
const mockGetStockAging = vi.fn();
const mockGetBasket = vi.fn();
const mockGetForecast = vi.fn();
const mockGetCashierAnomalies = vi.fn();
const mockListAlertRules = vi.fn();
const mockListAlerts = vi.fn();
const mockEvaluateAlerts = vi.fn();
const mockSendWeeklyDigest = vi.fn();
const mockUpdateAlertStatus = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'owner-1',
      name: 'Owner User',
      email: 'owner@demo.local',
      role: Role.OWNER,
    },
    tenant: {
      id: 'tenant-1',
      name: 'Demo Shop',
      currency: 'BDT',
    },
    hasPermission: (perm: Permission) =>
      (
        [
          Permission.INSIGHTS_VIEW,
          Permission.INSIGHTS_MANAGE,
          Permission.SETTINGS_MANAGE,
          Permission.BRANCHES_VIEW,
        ] as readonly Permission[]
      ).includes(perm),
  }),
}));

vi.mock('@/lib/endpoints', () => ({
  branchesApi: {
    list: vi.fn().mockResolvedValue([{ id: 'b1', name: 'Main Branch', code: 'MAIN' }]),
  },
  insightsApi: {
    getAbc: (...args: unknown[]) => mockGetAbc(...args),
    getMargins: (...args: unknown[]) => mockGetMargins(...args),
    getStockAging: (...args: unknown[]) => mockGetStockAging(...args),
    getBasket: (...args: unknown[]) => mockGetBasket(...args),
    getForecast: (...args: unknown[]) => mockGetForecast(...args),
    getCashierAnomalies: (...args: unknown[]) => mockGetCashierAnomalies(...args),
    listAlertRules: (...args: unknown[]) => mockListAlertRules(...args),
    listAlerts: (...args: unknown[]) => mockListAlerts(...args),
    evaluateAlerts: (...args: unknown[]) => mockEvaluateAlerts(...args),
    sendWeeklyDigest: (...args: unknown[]) => mockSendWeeklyDigest(...args),
    updateAlertStatus: (...args: unknown[]) => mockUpdateAlertStatus(...args),
    createAlertRule: vi.fn(),
    updateAlertRule: vi.fn(),
    deleteAlertRule: vi.fn(),
  },
}));

function renderInsights() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <InsightsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('InsightsPage (Phase 32)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAbc.mockResolvedValue({
      metric: 'revenue',
      aThresholdPct: 80,
      bThresholdPct: 95,
      totalMetricValue: 1000000,
      totalNetRevenuePaisa: 1000000,
      totalGrossProfitPaisa: 250000,
      summaryByClass: [
        {
          abcClass: 'A',
          skuCount: 1,
          skuSharePercent: 50,
          metricTotal: 850000,
          metricSharePercent: 85,
          netRevenuePaisa: 850000,
          grossProfitPaisa: 210000,
        },
        {
          abcClass: 'B',
          skuCount: 1,
          skuSharePercent: 50,
          metricTotal: 150000,
          metricSharePercent: 15,
          netRevenuePaisa: 150000,
          grossProfitPaisa: 40000,
        },
        {
          abcClass: 'C',
          skuCount: 0,
          skuSharePercent: 0,
          metricTotal: 0,
          metricSharePercent: 0,
          netRevenuePaisa: 0,
          grossProfitPaisa: 0,
        },
      ],
      items: [
        {
          productId: 'p1',
          productName: 'Miniket Rice 5kg',
          sku: 'RICE-5',
          categoryName: 'Grains',
          quantitySold: 20,
          netRevenuePaisa: 850000,
          cogsPaisa: 640000,
          grossProfitPaisa: 210000,
          rank: 1,
          metricValue: 850000,
          sharePercent: 85,
          cumulativePercent: 85,
          abcClass: 'A',
          marginPercent: 24.71,
        },
      ],
    });

    mockGetMargins.mockResolvedValue({
      minMarginPercent: 10,
      summary: {
        skuCount: 1,
        totalNetRevenuePaisa: 850000,
        totalCogsPaisa: 640000,
        totalGrossProfitPaisa: 210000,
        totalDiscountGivenPaisa: 0,
        weightedMarginPercent: 24.71,
        lowMarginCount: 0,
        lossMakingCount: 0,
      },
      categories: [],
      items: [
        {
          productId: 'p1',
          productName: 'Miniket Rice 5kg',
          sku: 'RICE-5',
          categoryName: 'Grains',
          quantitySold: 20,
          returnedQuantity: 0,
          grossRevenuePaisa: 850000,
          discountGivenPaisa: 0,
          netRevenuePaisa: 850000,
          cogsPaisa: 640000,
          grossProfitPaisa: 210000,
          marginPercent: 24.71,
          markupPercent: 32.81,
          returnRatePercent: 0,
          isLowMargin: false,
          isLossMaking: false,
        },
      ],
    });

    mockGetStockAging.mockResolvedValue({
      asOfDate: '2026-12-31T00:00:00.000Z',
      totalSkus: 1,
      totalCostValuationPaisa: 500000,
      slowAndDeadValuePaisa: 200000,
      buckets: [
        {
          bucket: 'ACTIVE_0_30',
          label: 'Active (0–30 days)',
          skuCount: 1,
          totalUnits: 10,
          costValuationPaisa: 300000,
          retailValuationPaisa: 400000,
          shareOfValuePercent: 60,
        },
        {
          bucket: 'DEAD_90_PLUS',
          label: 'Dead Stock (90+ days)',
          skuCount: 1,
          totalUnits: 2,
          costValuationPaisa: 200000,
          retailValuationPaisa: 250000,
          shareOfValuePercent: 40,
        },
      ],
      items: [
        {
          productId: 'p2',
          productName: 'Old Desk Lamp',
          sku: 'LAMP-1',
          categoryName: 'Appliances',
          branchId: 'b1',
          branchName: 'Main',
          currentQuantity: 2,
          costValuationPaisa: 200000,
          retailValuationPaisa: 250000,
          lastSoldAt: null,
          neverSold: true,
          daysSinceLastActivity: 120,
          agingBucket: 'DEAD_90_PLUS',
          velocityPerDay: 0,
          estimatedDaysToClear: null,
        },
      ],
    });

    mockGetForecast.mockResolvedValue({
      asOfDate: '2026-12-31T00:00:00.000Z',
      lookbackDays: 56,
      leadTimeDays: 7,
      safetyDays: 7,
      horizonDays: 14,
      summary: {
        totalProducts: 1,
        reorderNeededCount: 1,
        criticalCount: 1,
        highCount: 0,
        totalEstimatedOrderCostPaisa: 120000,
      },
      items: [
        {
          productId: 'p1',
          productName: 'Miniket Rice 5kg',
          sku: 'RICE-5',
          categoryName: 'Grains',
          currentStock: 2,
          reorderPoint: 10,
          lookbackTotalUnits: 56,
          deseasonalizedDailyRate: 1,
          projectedDailyDemand: 1,
          forecastedHorizonDemand: 14,
          daysOfStockRemaining: 2,
          suggestedOrderQty: 12,
          estimatedOrderCostPaisa: 120000,
          urgency: 'CRITICAL',
          peakDayOfWeek: 'Fri',
          dayOfWeekIndices: [1, 1, 1, 1, 1, 1.5, 1.2],
        },
      ],
    });

    mockGetBasket.mockResolvedValue({
      totalBaskets: 10,
      multiItemBaskets: 6,
      rules: [
        {
          sourceProductId: 'p1',
          sourceProductName: 'Miniket Rice 5kg',
          sourceSku: 'RICE-5',
          targetProductId: 'p3',
          targetProductName: 'Soybean Oil 2L',
          targetSku: 'OIL-2',
          coOccurrenceCount: 5,
          sourceCount: 6,
          targetCount: 5,
          support: 0.5,
          confidence: 0.8333,
          lift: 1.67,
        },
      ],
    });

    mockGetCashierAnomalies.mockResolvedValue({
      periodStart: '2026-12-01T00:00:00.000Z',
      periodEnd: '2026-12-31T00:00:00.000Z',
      businessHours: { startHour: 8, endHour: 22 },
      thresholds: {
        voidRatePercent: 8,
        voidMinCount: 2,
        discountRatePercent: 12,
        returnRatePercent: 10,
        returnMinCount: 2,
        cashVariancePaisa: 50000,
        afterHoursMinCount: 2,
      },
      peerBaselines: {
        avgVoidRatePercent: 2.5,
        avgDiscountRatePercent: 4.0,
        avgReturnRatePercent: 1.5,
        avgAbsShiftVariancePaisa: 10000,
        avgAfterHoursCount: 0.5,
      },
      cashiers: [
        {
          cashierId: 'c1',
          cashierName: 'Risky Cashier',
          cashierEmail: 'risky@demo.local',
          totalSalesCount: 20,
          grossSalesPaisa: 1000000,
          voidRatePercent: 25,
          discountRatePercent: 18,
          returnRatePercent: 15,
          netShiftVariancePaisa: -150000,
          maxAbsShiftVariancePaisa: 150000,
          afterHoursSalesCount: 4,
          riskScore: 100,
          riskLevel: 'CRITICAL',
          signalsCount: 5,
        },
      ],
      signals: [
        {
          cashierId: 'c1',
          cashierName: 'Risky Cashier',
          cashierEmail: 'risky@demo.local',
          signalType: 'EXCESSIVE_VOIDS',
          severity: 'CRITICAL',
          metricValue: 25,
          thresholdValue: 8,
          peerAverage: 2.5,
          summary: 'Void rate 25% exceeds 8% threshold',
          evidence: { voidCount: 5 },
        },
      ],
    });

    mockListAlertRules.mockResolvedValue([
      {
        id: 'rule-1',
        tenantId: 'tenant-1',
        name: 'High Cashier Void Rate',
        signalType: 'EXCESSIVE_VOIDS',
        isEnabled: true,
        severity: 'HIGH',
        thresholdValue: 8,
        thresholdUnit: 'PERCENT',
        lookbackDays: 7,
        businessStartHour: null,
        businessEndHour: null,
        notifyEmail: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ]);

    mockListAlerts.mockResolvedValue({
      data: [
        {
          id: 'alert-1',
          tenantId: 'tenant-1',
          ruleId: 'rule-1',
          branchId: null,
          branchName: null,
          cashierId: 'c1',
          cashierName: 'Risky Cashier',
          signalType: 'EXCESSIVE_VOIDS',
          severity: 'CRITICAL',
          status: 'OPEN',
          title: 'High Cashier Void Rate: Risky Cashier',
          message: 'Void rate 25% exceeds 8% threshold',
          metricValue: 25,
          thresholdValue: 8,
          fingerprint: 'fp-1',
          metadata: null,
          acknowledgedAt: null,
          resolvedAt: null,
          resolutionNote: null,
          createdAt: '2026-12-30T00:00:00.000Z',
          updatedAt: '2026-12-30T00:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });

    mockEvaluateAlerts.mockResolvedValue({
      evaluatedRules: 8,
      signalsDetected: 1,
      newAlertsCreated: 1,
      createdAlerts: [],
    });

    mockSendWeeklyDigest.mockResolvedValue({
      jobType: 'WEEKLY_INSIGHTS_DIGEST',
      tenantId: 'tenant-1',
      weekLabel: '2026-12-24 to 2026-12-31',
      emailsSent: 1,
      newAlertsCreated: 0,
      summary: {},
    });

    mockUpdateAlertStatus.mockResolvedValue({});
  });

  it('renders ABC, Stock Aging, Basket, Cashier Anomalies, and Alert Rules tabs and triggers weekly digest', async () => {
    const user = userEvent.setup();
    renderInsights();

    expect(await screen.findByText('Insights & Fraud Signals')).toBeInTheDocument();
    expect((await screen.findAllByText('85%')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Miniket Rice 5kg').length).toBeGreaterThanOrEqual(1);

    // Switch to Stock Aging & Forecast tab
    await user.click(screen.getByRole('tab', { name: /Stock Aging & Forecast/i }));
    expect(await screen.findByText('Old Desk Lamp')).toBeInTheDocument();
    expect(screen.getByText('CRITICAL')).toBeInTheDocument();

    // Switch to Basket Analysis tab
    await user.click(screen.getByRole('tab', { name: /Basket Analysis/i }));
    expect(await screen.findByText('Soybean Oil 2L')).toBeInTheDocument();
    expect(screen.getByText('1.67x')).toBeInTheDocument();

    // Switch to Cashier Anomalies tab
    await user.click(screen.getByRole('tab', { name: /Cashier Anomalies/i }));
    expect((await screen.findAllByText('Risky Cashier')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Void rate 25% exceeds 8% threshold')).toBeInTheDocument();

    // Switch to Alert Rules & Inbox tab and resolve alert
    await user.click(screen.getByRole('tab', { name: /Alert Rules & Inbox/i }));
    expect(await screen.findByText('High Cashier Void Rate: Risky Cashier')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resolve' }));
    await waitFor(() => {
      expect(mockUpdateAlertStatus).toHaveBeenCalledWith('alert-1', { status: 'RESOLVED' });
    });

    // Trigger weekly digest email & evaluate rules
    await user.click(screen.getByRole('button', { name: /Send Weekly Digest/i }));
    await waitFor(() => {
      expect(mockSendWeeklyDigest).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole('button', { name: /Evaluate Rules/i }));
    await waitFor(() => {
      expect(mockEvaluateAlerts).toHaveBeenCalledTimes(1);
    });
  });
});
