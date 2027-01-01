import { describe, it, expect } from 'vitest';
import {
  ApiKeyScope,
  buildWebhookSignatureHeader,
  computeWebhookBackoffMs,
  createApiKeySchema,
  createWebhookEndpointSchema,
  hasRequiredApiScopes,
  isValidPublicWebhookUrl,
  parseWebhookSignatureHeader,
  WebhookEvent,
} from './integrations.js';

describe('Integrations: API Keys & Webhooks Shared Helpers', () => {
  it('validates createApiKeySchema and deduplicates scopes', () => {
    const parsed = createApiKeySchema.parse({
      name: 'ERP Sync Key',
      scopes: [ApiKeyScope.PRODUCTS_READ, ApiKeyScope.PRODUCTS_READ, ApiKeyScope.STOCK_READ],
      rateLimitPerMinute: 120,
    });
    expect(parsed.scopes).toEqual([ApiKeyScope.PRODUCTS_READ, ApiKeyScope.STOCK_READ]);
    expect(parsed.rateLimitPerMinute).toBe(120);
  });

  it('checks required API scopes accurately', () => {
    expect(
      hasRequiredApiScopes(
        [ApiKeyScope.PRODUCTS_READ, ApiKeyScope.ORDERS_CREATE],
        [ApiKeyScope.PRODUCTS_READ],
      ),
    ).toBe(true);
    expect(
      hasRequiredApiScopes([ApiKeyScope.PRODUCTS_READ], [ApiKeyScope.STOCK_READ]),
    ).toBe(false);
  });

  it('builds and parses webhook HMAC signature headers', () => {
    const fakeHex = 'a'.repeat(64);
    const header = buildWebhookSignatureHeader(1700000000, fakeHex);
    expect(header).toBe(`t=1700000000,v1=${fakeHex}`);

    const parsed = parseWebhookSignatureHeader(header);
    expect(parsed).toEqual({
      timestampSec: 1700000000,
      signatures: [fakeHex],
    });
    expect(parseWebhookSignatureHeader('invalid-header')).toBeNull();
  });

  it('computes exponential webhook retry backoff delays', () => {
    expect(computeWebhookBackoffMs(1)).toBe(5_000);
    expect(computeWebhookBackoffMs(2)).toBe(30_000);
    expect(computeWebhookBackoffMs(3)).toBe(120_000);
    expect(computeWebhookBackoffMs(4)).toBe(600_000);
    expect(computeWebhookBackoffMs(5)).toBe(1_800_000);
    expect(computeWebhookBackoffMs(99)).toBe(1_800_000);
  });

  it('blocks cloud metadata SSRF URLs and embedded credentials in webhook URLs', () => {
    expect(isValidPublicWebhookUrl('https://hooks.example.com/dokandesk')).toBe(true);
    expect(isValidPublicWebhookUrl('http://169.254.169.254/latest/meta-data', true)).toBe(false);
    expect(isValidPublicWebhookUrl('https://user:pass@hooks.example.com/hook', true)).toBe(false);
    expect(isValidPublicWebhookUrl('ftp://hooks.example.com/hook', true)).toBe(false);

    const parsed = createWebhookEndpointSchema.parse({
      name: 'Order Listener',
      url: 'https://hooks.example.com/orders',
      events: [WebhookEvent.ORDER_CREATED, WebhookEvent.SALE_CREATED],
    });
    expect(parsed.events).toHaveLength(2);
    expect(parsed.maxRetries).toBe(5);
  });
});
