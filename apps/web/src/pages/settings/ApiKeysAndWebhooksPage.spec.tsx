import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import {
  ApiKeyScope,
  Permission,
  Role,
  WebhookDeliveryStatus,
  WebhookEvent,
  getRolePermissions,
} from '@dokandesk/shared';
import { ApiKeysAndWebhooksPage } from './ApiKeysAndWebhooksPage';
import { integrationsApi } from '@/lib/endpoints';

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
        <ApiKeysAndWebhooksPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ApiKeysAndWebhooksPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('lists API keys, creates a key and reveals rawKey once, and switches to webhooks/deliveries', async () => {
    const user = userEvent.setup();
    const fakeGeneratedKey = `test-secret-not-real-${'0'.repeat(48)}`;
    const fakeWebhookSecret = `whsec_${'1'.repeat(48)}`;

    vi.spyOn(integrationsApi, 'listApiKeys').mockResolvedValue({
      data: [
        {
          id: 'key-1',
          tenant_id: 't-1',
          name: 'Existing Storefront Key',
          description: 'Reads products',
          key_prefix: 'ddk_live_00000001',
          scopes: [ApiKeyScope.PRODUCTS_READ],
          rate_limit_per_minute: 60,
          status: 'ACTIVE',
          expires_at: null,
          last_used_at: null,
          last_used_ip: null,
          rotated_from_id: null,
          revoked_at: null,
          revoked_by: null,
          created_by: 'u-1',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
      meta: { total: 1, page: 1, limit: 50, hasMore: false },
    });

    const createKeySpy = vi.spyOn(integrationsApi, 'createApiKey').mockResolvedValue({
      apiKey: {
        id: 'key-2',
        tenant_id: 't-1',
        name: 'Sheet Sync',
        description: null,
        key_prefix: 'ddk_live_00000002',
        scopes: [ApiKeyScope.PRODUCTS_READ, ApiKeyScope.STOCK_READ],
        rate_limit_per_minute: 60,
        status: 'ACTIVE',
        expires_at: null,
        last_used_at: null,
        last_used_ip: null,
        rotated_from_id: null,
        revoked_at: null,
        revoked_by: null,
        created_by: 'u-1',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      rawKey: fakeGeneratedKey,
    });

    vi.spyOn(integrationsApi, 'listWebhookEndpoints').mockResolvedValue([
      {
        id: 'wh-1',
        tenant_id: 't-1',
        name: 'ERP Listener',
        url: 'https://hooks.example.com/erp',
        events: [WebhookEvent.SALE_CREATED],
        secret_prefix: 'whsec_11223344',
        is_active: true,
        max_retries: 5,
        timeout_ms: 5000,
        last_triggered_at: null,
        last_success_at: null,
        last_failure_at: null,
        consecutive_failures: 0,
        created_by: 'u-1',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ]);

    vi.spyOn(integrationsApi, 'listWebhookDeliveries').mockResolvedValue({
      data: [
        {
          id: 'del-1',
          tenant_id: 't-1',
          webhook_endpoint_id: 'wh-1',
          event_id: 'evt_001',
          event_type: WebhookEvent.SALE_CREATED,
          payload: {},
          status: WebhookDeliveryStatus.FAILED,
          attempt_count: 5,
          max_attempts: 5,
          next_retry_at: null,
          last_attempt_at: new Date().toISOString(),
          delivered_at: null,
          response_status: 500,
          response_body: 'error',
          error_message: 'HTTP 500',
          duration_ms: 120,
          manual_redelivery_count: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          webhook_endpoint: {
            id: 'wh-1',
            name: 'ERP Listener',
            url: 'https://hooks.example.com/erp',
            is_active: true,
          },
        },
      ],
      meta: { total: 1, page: 1, limit: 30, hasMore: false },
    });

    const redeliverSpy = vi.spyOn(integrationsApi, 'redeliverWebhook').mockResolvedValue({
      id: 'del-1',
      tenant_id: 't-1',
      webhook_endpoint_id: 'wh-1',
      event_id: 'evt_001',
      event_type: WebhookEvent.SALE_CREATED,
      payload: {},
      status: WebhookDeliveryStatus.DELIVERED,
      attempt_count: 6,
      max_attempts: 6,
      next_retry_at: null,
      last_attempt_at: new Date().toISOString(),
      delivered_at: new Date().toISOString(),
      response_status: 200,
      response_body: 'ok',
      error_message: null,
      duration_ms: 42,
      manual_redelivery_count: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    vi.spyOn(integrationsApi, 'rotateWebhookSecret').mockResolvedValue({
      endpoint: {
        id: 'wh-1',
        tenant_id: 't-1',
        name: 'ERP Listener',
        url: 'https://hooks.example.com/erp',
        events: [WebhookEvent.SALE_CREATED],
        secret_prefix: 'whsec_11111111',
        is_active: true,
        max_retries: 5,
        timeout_ms: 5000,
        last_triggered_at: null,
        last_success_at: null,
        last_failure_at: null,
        consecutive_failures: 0,
        created_by: 'u-1',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      signingSecret: fakeWebhookSecret,
    });

    renderPage();

    expect(await screen.findByText('Existing Storefront Key')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /New API Key/i }));
    await user.type(screen.getByLabelText(/Key Name/i), 'Sheet Sync');
    await user.click(screen.getByRole('button', { name: /Generate API Key/i }));

    await waitFor(() => expect(createKeySpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('revealed-api-key')).toHaveTextContent(fakeGeneratedKey);

    await user.click(screen.getByRole('tab', { name: /Webhooks & Delivery Log/i }));
    const listenerMatches = await screen.findAllByText('ERP Listener');
    expect(listenerMatches.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('HTTP 500')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Redeliver$/i }));
    await waitFor(() => expect(redeliverSpy).toHaveBeenCalledWith('del-1'));
  });
});
