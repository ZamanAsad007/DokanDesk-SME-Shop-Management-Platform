import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import {
  DEFAULT_PLAN_FEATURES,
  JobType,
  NotificationChannel,
  NotificationStatus,
  Permission,
  ReconciliationStatus,
  Role,
  getRolePermissions,
} from '@dokandesk/shared';
import { AuditLogsPage } from './AuditLogsPage';
import { JobsAndNotificationsPage } from './JobsAndNotificationsPage';
import { SuperAdminPage } from '@/pages/super-admin/SuperAdminPage';
import { ThemeProvider, useTheme } from '@/features/theme/ThemeContext';
import { setAppLanguage } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { jobsApi, notificationsApi, platformApi, superAdminApi } from '@/lib/endpoints';

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => {
    const permissions = getRolePermissions(Role.OWNER);
    return {
      user: {
        id: 'u-1',
        email: 'owner@demo.test',
        name: 'Owner User',
        role: Role.OWNER,
        isSuperAdmin: true,
        permissions,
      },
      tenant: {
        id: 't-1',
        name: 'Demo Mart',
        slug: 'demo-mart',
        currency: 'BDT',
        vatRatePercent: 5,
        allowNegativeStock: false,
      },
      branches: [{ id: 'b-1', name: 'Main Branch', code: 'MAIN', isMain: true }],
      activeBranchId: 'b-1',
      hasPermission: (p: Permission) => permissions.includes(p),
      hasAnyPermission: (ps: readonly Permission[]) => ps.some((p) => permissions.includes(p)),
    };
  },
}));

function renderWithProviders(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={qc}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

function ThemeAndLangProbe() {
  const { isDark, toggleTheme } = useTheme();
  const { t, i18n } = useTranslation();
  return (
    <div>
      <span data-testid="theme-state">{isDark ? 'dark' : 'light'}</span>
      <span data-testid="nav-label">{t('nav.items.dashboard')}</span>
      <span data-testid="lang-code">{i18n.language}</span>
      <button type="button" onClick={toggleTheme}>
        Toggle Theme
      </button>
      <button
        type="button"
        onClick={() => void setAppLanguage(i18n.language === 'en' ? 'bn' : 'en')}
      >
        Toggle Language
      </button>
    </div>
  );
}

describe('Phase 13 Platform, Jobs, Super-Admin, i18n & Dark Mode', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    await setAppLanguage('en');
  });

  it('renders AuditLogsPage and opens old/new JSON diff dialog', async () => {
    vi.spyOn(platformApi, 'listAuditLogs').mockResolvedValue({
      items: [
        {
          id: 'log-1',
          tenantId: 't-1',
          userId: 'u-1',
          user: { id: 'u-1', name: 'Owner User', email: 'owner@demo.test', role: Role.OWNER },
          action: 'UPDATE_TENANT_SETTINGS',
          entityType: 'Tenant',
          entityId: 't-1',
          oldValues: { vatRatePercent: 5 },
          newValues: { vatRatePercent: 7.5 },
          ipAddress: '127.0.0.1',
          createdAt: '2026-12-08T10:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });

    renderWithProviders(<AuditLogsPage />);

    expect(await screen.findByText('UPDATE_TENANT_SETTINGS')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Inspect Diff/i }));

    expect(await screen.findByText(/Previous Values/i)).toBeInTheDocument();
    expect(screen.getByText(/7\.5/)).toBeInTheDocument();
  });

  it('runs reconciliation and renders masked SMS logs on JobsAndNotificationsPage', async () => {
    vi.spyOn(jobsApi, 'listReconciliations').mockResolvedValue({
      items: [
        {
          id: 'rec-1',
          tenantId: 't-1',
          status: ReconciliationStatus.HEALTHY,
          stockChecked: 12,
          stockDiscrepancies: 0,
          customersChecked: 4,
          customerDiscrepancies: 0,
          suppliersChecked: 2,
          supplierDiscrepancies: 0,
          accountsChecked: 3,
          accountDiscrepancies: 0,
          details: null,
          triggeredBy: 'MANUAL:owner@demo.test',
          startedAt: '2026-12-08T11:00:00.000Z',
          completedAt: '2026-12-08T11:00:01.000Z',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });

    vi.spyOn(notificationsApi, 'listLogs').mockResolvedValue({
      items: [
        {
          id: 'notif-1',
          channel: NotificationChannel.SMS,
          type: JobType.DUE_REMINDERS,
          recipient: '+880****78',
          subject: null,
          body: 'Friendly due reminder',
          status: NotificationStatus.SENT,
          provider: 'mock-sms',
          providerId: 'mock-sms-1',
          error: null,
          metadata: null,
          createdAt: '2026-12-08T11:05:00.000Z',
        },
      ],
      meta: { page: 1, limit: 30, total: 1, totalPages: 1 },
    });

    const runSpy = vi.spyOn(jobsApi, 'runJob').mockResolvedValue({ runsCount: 1 });

    renderWithProviders(<JobsAndNotificationsPage />);

    expect(await screen.findByText('HEALTHY')).toBeInTheDocument();
    expect(screen.getByText('12 checked / 0 drift')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Run Reconciliation/i }));
    await waitFor(() => {
      expect(runSpy).toHaveBeenCalledWith({
        jobType: JobType.RECONCILIATION,
        minDueDays: 0,
      });
    });

    await user.click(screen.getByRole('tab', { name: /Notification Logs/i }));
    expect(await screen.findByText('+880****78')).toBeInTheDocument();
  });

  it('manages tenants and plans in SuperAdminPage', async () => {
    const samplePlans = [
      {
        id: 'plan-free',
        code: 'FREE',
        name: 'Free',
        description: 'Free tier',
        monthlyPricePaisa: 0,
        maxBranches: 1,
        maxUsers: 3,
        maxProducts: 100,
        features: { ...DEFAULT_PLAN_FEATURES, backupExport: false },
        isActive: true,
        tenantCount: 1,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ];

    vi.spyOn(superAdminApi, 'getOverview').mockResolvedValue({
      totalTenants: 2,
      activeTenants: 2,
      suspendedTenants: 0,
      totalUsers: 8,
      totalProducts: 45,
      totalSalesCount: 120,
      totalSalesVolumePaisa: 500000,
      plans: samplePlans,
    });

    vi.spyOn(superAdminApi, 'listTenants').mockResolvedValue({
      items: [
        {
          id: 't-alpha',
          name: 'Alpha Grocery',
          slug: 'alpha-grocery',
          status: 'ACTIVE',
          currency: 'BDT',
          suspendedAt: null,
          suspensionReason: null,
          plan: samplePlans[0],
          usage: { branches: 1, users: 2, products: 25, sales: 40, customers: 10 },
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });

    vi.spyOn(superAdminApi, 'listPlans').mockResolvedValue(samplePlans);
    const suspendSpy = vi.spyOn(superAdminApi, 'updateTenantStatus').mockResolvedValue({
      id: 't-alpha',
      name: 'Alpha Grocery',
      slug: 'alpha-grocery',
      status: 'SUSPENDED',
      currency: 'BDT',
      suspendedAt: '2026-12-08T12:00:00.000Z',
      suspensionReason: 'Overdue invoice',
      plan: samplePlans[0],
      usage: { branches: 1, users: 2, products: 25, sales: 40, customers: 10 },
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-08T12:00:00.000Z',
    });

    renderWithProviders(<SuperAdminPage />);

    expect(await screen.findByText('Alpha Grocery')).toBeInTheDocument();
    expect(screen.getByText('৳5,000.00')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Suspend Shop/i }));
    await user.type(screen.getByLabelText(/Suspension Reason/i), 'Overdue invoice');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(suspendSpy).toHaveBeenCalledWith('t-alpha', {
        status: 'SUSPENDED',
        reason: 'Overdue invoice',
      });
    });
  });

  it('toggles dark mode class on documentElement and switches English/Bangla i18n', async () => {
    renderWithProviders(<ThemeAndLangProbe />);

    expect(screen.getByTestId('theme-state')).toHaveTextContent('light');
    expect(screen.getByTestId('nav-label')).toHaveTextContent('Dashboard');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Toggle Theme' }));
    expect(screen.getByTestId('theme-state')).toHaveTextContent('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Toggle Language' }));
    await waitFor(() => {
      expect(screen.getByTestId('lang-code')).toHaveTextContent('bn');
      expect(screen.getByTestId('nav-label')).toHaveTextContent('ড্যাশবোর্ড');
    });
  });
});
