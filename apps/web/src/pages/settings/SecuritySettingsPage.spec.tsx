import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Permission, Role, getRolePermissions } from '@dokandesk/shared';
import { SecuritySettingsPage } from './SecuritySettingsPage';
import { authApi, platformApi } from '@/lib/endpoints';

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => {
    const permissions = getRolePermissions(Role.OWNER);
    return {
      user: {
        id: 'u-1',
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
      refreshProfile: vi.fn().mockResolvedValue(undefined),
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
        <SecuritySettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('SecuritySettingsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('supports TOTP 2FA setup revealing recovery codes once, and lists/revokes sessions', async () => {
    const user = userEvent.setup();

    vi.spyOn(authApi, 'getTwoFactorStatus').mockResolvedValue({
      eligible: true,
      enabled: false,
      verifiedAt: null,
      remainingRecoveryCodesCount: 0,
    });
    vi.spyOn(authApi, 'setupTwoFactor').mockResolvedValue({
      secret: 'JBSWY3DPEHPK3PXP',
      otpauthUri: 'otpauth://totp/DokanDesk:owner@demo.fake?secret=JBSWY3DPEHPK3PXP',
      qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    });
    vi.spyOn(authApi, 'verifyTwoFactorSetup').mockResolvedValue({
      enabled: true,
      verifiedAt: new Date().toISOString(),
      recoveryCodes: ['AAAA-1111', 'BBBB-2222'],
    });
    vi.spyOn(authApi, 'listSessions').mockResolvedValue([
      {
        id: 'sess-1',
        deviceName: 'Chrome on Linux',
        userAgent: 'Mozilla/5.0',
        ipAddress: '127.0.0.1',
        lastActiveAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86400_000).toISOString(),
        revokedAt: null,
        revokedReason: null,
        createdAt: new Date().toISOString(),
        isActive: true,
        isCurrent: true,
      },
      {
        id: 'sess-2',
        deviceName: 'Mobile Safari',
        userAgent: 'Safari/17',
        ipAddress: '10.0.0.5',
        lastActiveAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86400_000).toISOString(),
        revokedAt: null,
        revokedReason: null,
        createdAt: new Date().toISOString(),
        isActive: true,
        isCurrent: false,
      },
    ]);
    const revokeSpy = vi.spyOn(authApi, 'revokeSession').mockResolvedValue({
      success: true,
      sessionId: 'sess-2',
      revokedReason: 'REMOTE_LOGOUT',
    });
    vi.spyOn(platformApi, 'getRetentionSettings').mockResolvedValue({
      auditLogRetentionDays: 365,
      notificationLogRetentionDays: 90,
      sessionRetentionDays: 30,
      inactiveCustomerRetentionDays: null,
      lastRetentionCleanupAt: null,
      stats: {
        totalAuditLogs: 10,
        totalNotificationLogs: 5,
        purgableNotificationLogs: 0,
        purgableSessions: 0,
      },
    });
    vi.spyOn(platformApi, 'listDeletionRequests').mockResolvedValue([]);

    renderPage();

    const enableBtn = await screen.findByRole('button', { name: /enable 2fa/i });
    await user.click(enableBtn);

    expect(await screen.findByDisplayValue('JBSWY3DPEHPK3PXP')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/enter 6-digit verification code/i), '123456');
    await user.click(screen.getByRole('button', { name: /activate 2fa/i }));

    expect(await screen.findByText('AAAA-1111')).toBeInTheDocument();
    expect(screen.getByText('BBBB-2222')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /active sessions/i }));
    expect(await screen.findByText('Mobile Safari')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /revoke/i }));
    await waitFor(() => {
      expect(revokeSpy).toHaveBeenCalledWith('sess-2');
    });
  });
});
