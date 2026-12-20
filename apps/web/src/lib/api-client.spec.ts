import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiRequest,
  getStoredTokens,
  onAuthFailure,
  setStoredTokens,
} from './api-client';

describe('apiRequest & token refresh lifecycle', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('attaches bearer token and unwraps success response', async () => {
    setStoredTokens({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      tokenType: 'Bearer',
      expiresIn: 900,
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'p-1', name: 'Rice' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const data = await apiRequest<{ id: string; name: string }>('/catalog/products/p-1');
    expect(data).toEqual({ id: 'p-1', name: 'Rice' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/catalog/products/p-1',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer access-1',
        }),
      }),
    );
  });

  it('performs single-flight token refresh on concurrent 401 responses and retries', async () => {
    setStoredTokens({
      accessToken: 'expired-access',
      refreshToken: 'refresh-old',
      tokenType: 'Bearer',
      expiresIn: 900,
    });

    let refreshCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const target = String(url);
      if (target.endsWith('/auth/refresh')) {
        refreshCount++;
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: 'access-new',
              refreshToken: 'refresh-new',
              tokenType: 'Bearer',
              expiresIn: 900,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      const authHeader = (init?.headers as Record<string, string>)?.Authorization;
      if (authHeader === 'Bearer expired-access') {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'Expired' },
          }),
          { status: 401, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({ success: true, data: { ok: target } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const [r1, r2] = await Promise.all([
      apiRequest<{ ok: string }>('/catalog/products'),
      apiRequest<{ ok: string }>('/inventory/levels'),
    ]);

    expect(refreshCount).toBe(1);
    expect(r1.ok).toBe('/api/v1/catalog/products');
    expect(r2.ok).toBe('/api/v1/inventory/levels');
    expect(getStoredTokens()?.accessToken).toBe('access-new');
    expect(getStoredTokens()?.refreshToken).toBe('refresh-new');
  });

  it('refreshes expired access token on 401 from /auth/me', async () => {
    setStoredTokens({
      accessToken: 'expired-access',
      refreshToken: 'refresh-old',
      tokenType: 'Bearer',
      expiresIn: 900,
    });

    let refreshCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const target = String(url);
      if (target.endsWith('/auth/refresh')) {
        refreshCount++;
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: 'access-new',
              refreshToken: 'refresh-new',
              tokenType: 'Bearer',
              expiresIn: 900,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      const authHeader = (init?.headers as Record<string, string>)?.Authorization;
      if (authHeader === 'Bearer expired-access') {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'Expired' },
          }),
          { status: 401, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ success: true, data: { id: 'u-1' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const profile = await apiRequest<{ id: string }>('/auth/me');
    expect(refreshCount).toBe(1);
    expect(profile).toEqual({ id: 'u-1' });
  });

  it('clears tokens and notifies listeners when refresh fails', async () => {
    setStoredTokens({
      accessToken: 'expired-access',
      refreshToken: 'bad-refresh',
      tokenType: 'Bearer',
      expiresIn: 900,
    });

    const failureSpy = vi.fn();
    const unsubscribe = onAuthFailure(failureSpy);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).endsWith('/auth/refresh')) {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'Invalid refresh' },
          }),
          { status: 401, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Expired' },
        }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      );
    });

    await expect(apiRequest('/tenants/settings')).rejects.toBeInstanceOf(ApiError);
    expect(getStoredTokens()).toBeNull();
    expect(failureSpy).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('surfaces validation error details from API error envelope', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Input validation failed',
            details: { sku: 'SKU is required' },
          },
        }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      ),
    );

    await expect(
      apiRequest('/catalog/products', { method: 'POST', body: {} }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      details: { sku: 'SKU is required' },
    });
  });
});
