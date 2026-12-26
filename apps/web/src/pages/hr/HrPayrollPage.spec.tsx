import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { HrPayrollPage } from './HrPayrollPage';
import { accountsApi, branchesApi, hrApi } from '@/lib/endpoints';

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => {
    const permissions = getRolePermissions(Role.OWNER);
    return {
      user: {
        id: 'user-1',
        email: 'owner@demo-shop.test',
        name: 'Shop Owner',
        role: Role.OWNER,
        permissions,
      },
      tenant: { id: 'tenant-1', name: 'Demo Mart', slug: 'demo-mart', currency: 'BDT' },
      branches: [{ id: 'branch-1', name: 'Main Branch', code: 'MAIN', isMain: true }],
      activeBranchId: 'branch-1',
      hasPermission: (perm: Permission) => permissions.includes(perm),
      hasAnyPermission: (perms: readonly Permission[]) =>
        perms.some((p) => permissions.includes(p)),
    };
  },
}));

function renderWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 27 HrPayrollPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(branchesApi, 'list').mockResolvedValue([
      {
        id: 'branch-1',
        tenant_id: 'tenant-1',
        name: 'Main Branch',
        code: 'MAIN',
        is_main: true,
        address: null,
        phone: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ]);
    vi.spyOn(accountsApi, 'listMoneyAccounts').mockResolvedValue({
      accounts: [],
      summary: { totalBalancePaisa: 0, cashBalancePaisa: 0, bankBalancePaisa: 0, mobileBalancePaisa: 0 },
    } as any);
  });

  it('displays employees, attendance kiosk, advances/commissions, and payroll runs with payslips', async () => {
    vi.spyOn(hrApi, 'listEmployees').mockResolvedValue({
      items: [
        {
          id: 'emp-1',
          tenant_id: 'tenant-1',
          branch_id: 'branch-1',
          user_id: null,
          employee_code: 'EMP-0001',
          name: 'Tariq Salesman',
          phone: '01700000000',
          email: null,
          designation: 'Sales Executive',
          department: 'Retail',
          status: 'ACTIVE',
          joined_at: '2026-01-01',
          terminated_at: null,
          has_kiosk_pin: true,
          notes: null,
          branch: { id: 'branch-1', name: 'Main Branch', code: 'MAIN' },
          salary_structures: [
            {
              id: 'ss-1',
              employee_id: 'emp-1',
              effective_from: '2026-01-01',
              base_salary_paisa: 1500000,
              house_rent_paisa: 500000,
              transport_allowance_paisa: 0,
              medical_allowance_paisa: 0,
              other_allowance_paisa: 0,
              tax_deduction_paisa: 50000,
              other_deduction_paisa: 0,
              overtime_hourly_rate_paisa: 0,
              is_active: true,
              notes: null,
            },
          ],
        },
      ],
      meta: { total: 1, page: 1, limit: 100, totalPages: 1 },
    });

    vi.spyOn(hrApi, 'listAttendance').mockResolvedValue({
      items: [],
      meta: { total: 0, page: 1, limit: 100, totalPages: 0 },
    });

    vi.spyOn(hrApi, 'listPayrollRuns').mockResolvedValue({
      items: [
        {
          id: 'run-1',
          tenant_id: 'tenant-1',
          branch_id: 'branch-1',
          run_number: 'PAY-202604-001',
          year: 2026,
          month: 4,
          status: 'PAID',
          total_employees: 1,
          total_gross_paisa: 2025000,
          total_commission_paisa: 25000,
          total_deductions_paisa: 50000,
          total_advance_recovery_paisa: 0,
          total_net_paisa: 1975000,
          money_account_id: 'acc-1',
          expense_id: 'exp-1',
          notes: null,
          reviewed_at: null,
          approved_at: null,
          paid_at: '2026-04-30T12:00:00Z',
          created_at: '2026-04-30T10:00:00Z',
        },
      ],
      meta: { total: 1, page: 1, limit: 100, totalPages: 1 },
    });

    vi.spyOn(hrApi, 'getPayrollRun').mockResolvedValue({
      id: 'run-1',
      tenant_id: 'tenant-1',
      branch_id: 'branch-1',
      run_number: 'PAY-202604-001',
      year: 2026,
      month: 4,
      status: 'PAID',
      total_employees: 1,
      total_gross_paisa: 2025000,
      total_commission_paisa: 25000,
      total_deductions_paisa: 50000,
      total_advance_recovery_paisa: 0,
      total_net_paisa: 1975000,
      money_account_id: 'acc-1',
      expense_id: 'exp-1',
      notes: null,
      reviewed_at: null,
      approved_at: null,
      paid_at: '2026-04-30T12:00:00Z',
      created_at: '2026-04-30T10:00:00Z',
      payslips: [
        {
          id: 'ps-1',
          payroll_run_id: 'run-1',
          employee_id: 'emp-1',
          payslip_number: 'PS-202604-001-001',
          year: 2026,
          month: 4,
          total_days_in_month: 30,
          payable_days: 30,
          present_days: 28,
          absent_days: 0,
          paid_leave_days: 2,
          unpaid_leave_days: 0,
          overtime_minutes: 0,
          base_salary_paisa: 1500000,
          allowances_paisa: 500000,
          prorated_gross_paisa: 2000000,
          overtime_paisa: 0,
          bonus_paisa: 0,
          sales_revenue_paisa: 1000000,
          gross_profit_paisa: 500000,
          commission_paisa: 25000,
          total_earnings_paisa: 2025000,
          tax_deduction_paisa: 50000,
          other_deductions_paisa: 0,
          advance_recovery_paisa: 0,
          total_deductions_paisa: 50000,
          net_pay_paisa: 1975000,
          notes: null,
          employee: {
            id: 'emp-1',
            employee_code: 'EMP-0001',
            name: 'Tariq Salesman',
            designation: 'Sales Executive',
            department: 'Retail',
          },
        },
      ],
    });

    const user = userEvent.setup();
    renderWithQuery(<HrPayrollPage />);

    expect(await screen.findByText('Tariq Salesman')).toBeInTheDocument();
    expect(screen.getByText('PIN Set')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Attendance & Kiosk' }));
    expect(await screen.findByText(/Kiosk PIN Check-In/)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Payroll Runs' }));
    expect(await screen.findByText('PAY-202604-001')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Payslips' }));
    await waitFor(() => expect(screen.getByText('PS-202604-001-001')).toBeInTheDocument());
  });
});
