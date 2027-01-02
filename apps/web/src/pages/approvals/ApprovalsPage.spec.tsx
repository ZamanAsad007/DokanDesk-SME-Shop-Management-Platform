import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import {
  ApprovalActionType,
  ApprovalRequestStatus,
  ApprovalThresholdOperator,
  Permission,
  Role,
  getRolePermissions,
} from '@dokandesk/shared';
import { ApprovalsPage } from './ApprovalsPage';
import { approvalsApi } from '@/lib/endpoints';

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => {
    const permissions = getRolePermissions(Role.OWNER);
    return {
      user: {
        id: 'owner-1',
        email: 'owner@demo.fake',
        name: 'Owner User',
        role: Role.OWNER,
        isSuperAdmin: false,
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

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ApprovalsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ApprovalsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('blocks self-approval button on own request and allows approving another user request', async () => {
    const user = userEvent.setup();

    vi.spyOn(approvalsApi, 'listRequests').mockResolvedValue({
      items: [
        {
          id: 'req-other',
          tenantId: 't-1',
          ruleId: 'rule-1',
          rule: { id: 'rule-1', name: 'Stock > 5', thresholdValue: 5, thresholdOperator: 'GT' },
          branchId: 'b-1',
          actionType: ApprovalActionType.STOCK_ADJUSTMENT,
          status: ApprovalRequestStatus.PENDING,
          entityType: 'Product',
          entityId: 'p-1',
          title: 'Stock adjustment +20 for Rice',
          reason: 'Recount',
          metricValue: 20,
          thresholdValue: 5,
          payload: {},
          beforeSnapshot: { currentQuantity: 10 },
          requestedBy: 'manager-1',
          requester: { id: 'manager-1', name: 'Manager Bob', email: 'mgr@demo.fake', role: Role.MANAGER },
          requestedAt: new Date().toISOString(),
          reviewedBy: null,
          reviewer: null,
          reviewedAt: null,
          reviewNote: null,
          executedAt: null,
          executionResult: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'req-own',
          tenantId: 't-1',
          ruleId: 'rule-1',
          rule: { id: 'rule-1', name: 'Stock > 5', thresholdValue: 5, thresholdOperator: 'GT' },
          branchId: 'b-1',
          actionType: ApprovalActionType.EXPENSE,
          status: ApprovalRequestStatus.PENDING,
          entityType: 'Expense',
          entityId: null,
          title: 'Owner Own Expense',
          reason: 'Test',
          metricValue: 50000,
          thresholdValue: 10000,
          payload: {},
          beforeSnapshot: null,
          requestedBy: 'owner-1',
          requester: { id: 'owner-1', name: 'Owner User', email: 'owner@demo.fake', role: Role.OWNER },
          requestedAt: new Date().toISOString(),
          reviewedBy: null,
          reviewer: null,
          reviewedAt: null,
          reviewNote: null,
          executedAt: null,
          executionResult: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
    });

    vi.spyOn(approvalsApi, 'listNotifications').mockResolvedValue({
      items: [],
      unreadCount: 1,
    });
    vi.spyOn(approvalsApi, 'listRules').mockResolvedValue([
      {
        id: 'rule-1',
        tenantId: 't-1',
        name: 'Stock > 5',
        actionType: ApprovalActionType.STOCK_ADJUSTMENT,
        isEnabled: true,
        thresholdValue: 5,
        thresholdOperator: ApprovalThresholdOperator.GT,
        approverRoles: [Role.OWNER, Role.MANAGER],
        description: null,
        createdBy: 'owner-1',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    const approveSpy = vi.spyOn(approvalsApi, 'approveRequest').mockResolvedValue({
      request: {} as any,
      alreadyProcessed: false,
      executed: true,
    });

    renderPage();

    expect(await screen.findByText('Stock adjustment +20 for Rice')).toBeInTheDocument();
    expect(screen.getByText(/self-approval blocked/i)).toBeInTheDocument();

    // Only one Approve button should appear (for manager-1's request, not owner-1's)
    const approveButtons = screen.getAllByRole('button', { name: /^approve$/i });
    expect(approveButtons).toHaveLength(1);

    await user.click(approveButtons[0]);
    await user.click(await screen.findByRole('button', { name: /confirm approve/i }));

    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('req-other', undefined);
    });
  });
});
