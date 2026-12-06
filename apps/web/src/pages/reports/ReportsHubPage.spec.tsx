import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import {
  Permission,
  ReportExportFormat,
  ReportExportStatus,
  ReportType,
  Role,
  getRolePermissions,
} from '@dokandesk/shared';
import { ReportsHubPage } from './ReportsHubPage';
import { branchesApi, catalogApi, reportsApi } from '@/lib/endpoints';
import type { ReportExportRecord, SalesByDayResponse, VatSummaryResponse } from '@/lib/types';

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => {
    const permissions = getRolePermissions(Role.OWNER);
    return {
      user: { id: 'u-1', email: 'owner@demo.test', name: 'Owner', role: Role.OWNER, permissions },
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

const sampleSalesByDay: SalesByDayResponse = {
  items: [
    {
      date: '2026-12-05',
      salesCount: 6,
      grossSalesPaisa: 100000,
      discountPaisa: 5000,
      vatPaisa: 4750,
      netSalesPaisa: 99750,
      paidPaisa: 90000,
      duePaisa: 9750,
      cogsPaisa: 70000,
      grossProfitPaisa: 25000,
    },
  ],
  summary: {
    salesCount: 6,
    grossSalesPaisa: 100000,
    discountPaisa: 5000,
    vatPaisa: 4750,
    netSalesPaisa: 99750,
    paidPaisa: 90000,
    duePaisa: 9750,
    cogsPaisa: 70000,
    grossProfitPaisa: 25000,
  },
};

const sampleVatSummary: VatSummaryResponse = {
  period: { startDate: null, endDate: null, branchId: null },
  grossTaxableSalesPaisa: 100000,
  grossOutputVatPaisa: 5000,
  returnedTaxablePaisa: 0,
  returnedVatPaisa: 0,
  netOutputVatPaisa: 5000,
  inputVatPaisa: 1500,
  netVatPayablePaisa: 3500,
  byRate: [{ vatRatePercent: 5, taxableSalesPaisa: 100000, outputVatPaisa: 5000 }],
};

const completedExport: ReportExportRecord = {
  id: 'exp-job-1',
  tenant_id: 't-1',
  requested_by: 'u-1',
  report_type: ReportType.SALES_BY_DAY,
  format: ReportExportFormat.CSV,
  status: ReportExportStatus.COMPLETED,
  filters: {},
  job_id: 'job-1',
  file_name: 'sales_by_day-exp-job.csv',
  mime_type: 'text/csv',
  file_size_bytes: 1240,
  row_count: 1,
  error_message: null,
  started_at: '2026-12-05T10:00:01Z',
  completed_at: '2026-12-05T10:00:02Z',
  created_at: '2026-12-05T10:00:00Z',
  updated_at: '2026-12-05T10:00:02Z',
};

function renderReportsHub() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ReportsHubPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ReportsHubPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:mock');
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    }
  });

  it('renders reports, switches report type, queues CSV export, and downloads completed export', async () => {
    vi.spyOn(branchesApi, 'list').mockResolvedValue([]);
    vi.spyOn(catalogApi, 'listCategories').mockResolvedValue([]);
    vi.spyOn(reportsApi, 'getSalesByDay').mockResolvedValue(sampleSalesByDay);
    const vatSpy = vi.spyOn(reportsApi, 'getVatSummary').mockResolvedValue(sampleVatSummary);
    vi.spyOn(reportsApi, 'listExports').mockResolvedValue({
      data: [completedExport],
      meta: { total: 1, page: 1, limit: 15 },
    });
    const exportSpy = vi.spyOn(reportsApi, 'createExport').mockResolvedValue(completedExport);
    const downloadSpy = vi.spyOn(reportsApi, 'downloadExport').mockResolvedValue({
      blob: new Blob(['date,sales\n2026-12-05,6'], { type: 'text/csv' }),
      filename: 'sales_by_day-exp-job.csv',
    });

    renderReportsHub();

    expect(await screen.findByText('2026-12-05')).toBeInTheDocument();
    expect(screen.getAllByText('৳997.50').length).toBeGreaterThan(0);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Export CSV/i }));

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          reportType: ReportType.SALES_BY_DAY,
          format: ReportExportFormat.CSV,
        }),
      );
    });

    await user.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => {
      expect(downloadSpy).toHaveBeenCalledWith('exp-job-1');
    });

    await user.click(screen.getByRole('button', { name: /VAT Summary/i }));
    await waitFor(() => {
      expect(vatSpy).toHaveBeenCalled();
    });
    expect(await screen.findByText('৳35.00')).toBeInTheDocument();
  });
});
