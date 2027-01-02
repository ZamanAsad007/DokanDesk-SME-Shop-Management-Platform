import type { ApiErrorResponse, ApiSuccessResponse } from '@dokandesk/shared';
import type { AuthTokens } from './types';

const TOKEN_STORAGE_KEY = 'dokandesk_auth_tokens';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code = 'API_ERROR',
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function formatApiError(err: unknown, fallback = 'Something went wrong'): string {
  if (err instanceof ApiError) {
    if (err.details && Object.keys(err.details).length > 0) {
      const detailText = Object.entries(err.details)
        .map(([field, msg]) => `${field}: ${String(msg)}`)
        .join(', ');
      return `${err.message} (${detailText})`;
    }
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}

export function getStoredTokens(): AuthTokens | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthTokens>;
    if (!parsed.accessToken || !parsed.refreshToken) return null;
    return parsed as AuthTokens;
  } catch {
    return null;
  }
}

export function setStoredTokens(tokens: AuthTokens | null): void {
  if (!tokens) {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    return;
  }
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
}

const API_BASE_URL = (import.meta.env?.VITE_API_URL as string | undefined) || '/api/v1';

type AuthFailureListener = () => void;
const authFailureListeners = new Set<AuthFailureListener>();

export function onAuthFailure(listener: AuthFailureListener): () => void {
  authFailureListeners.add(listener);
  return () => {
    authFailureListeners.delete(listener);
  };
}

function notifyAuthFailure(): void {
  setStoredTokens(null);
  authFailureListeners.forEach((listener) => listener());
}

let refreshInFlight: Promise<AuthTokens | null> | null = null;

async function performTokenRefresh(): Promise<AuthTokens | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    const tokens = getStoredTokens();
    if (!tokens?.refreshToken) {
      return null;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: tokens.refreshToken }),
      });

      if (!res.ok) {
        return null;
      }

      const json = (await res.json()) as ApiSuccessResponse<AuthTokens>;
      if (!json.success || !json.data?.accessToken) {
        return null;
      }

      setStoredTokens(json.data);
      return json.data;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  retryOn401?: boolean;
}

export interface PaginatedResult<T> {
  data: T;
  meta?: ApiSuccessResponse<T>['meta'];
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>,
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const fullPath = `${API_BASE_URL}${normalizedPath}`;
  if (!query) return fullPath;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}

async function fetchWithAuth(
  path: string,
  options: RequestOptions = {},
  defaultAccept = 'application/json',
): Promise<Response> {
  const {
    method = 'GET',
    body,
    query,
    headers: extraHeaders,
    skipAuth = false,
    retryOn401 = true,
  } = options;

  const headers: Record<string, string> = {
    Accept: defaultAccept,
    ...extraHeaders,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (!skipAuth) {
    const tokens = getStoredTokens();
    if (tokens?.accessToken) {
      headers['Authorization'] = `Bearer ${tokens.accessToken}`;
    }
  }

  const response = await fetch(buildUrl(path, query), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const skipRefreshForAuthPath =
    path === '/auth/login' ||
    path === '/auth/2fa/verify-login' ||
    path === '/auth/refresh' ||
    path === '/auth/register' ||
    path === '/auth/demo-login' ||
    path === '/auth/logout' ||
    path === '/auth/forgot-password' ||
    path === '/auth/reset-password';

  if (response.status === 401 && !skipAuth && retryOn401 && !skipRefreshForAuthPath) {
    const refreshed = await performTokenRefresh();
    if (refreshed) {
      return fetchWithAuth(path, { ...options, retryOn401: false }, defaultAccept);
    }
    notifyAuthFailure();
    throw new ApiError('Session expired. Please sign in again.', 401, 'UNAUTHORIZED');
  }

  return response;
}

async function parseJsonEnvelope<T>(response: Response): Promise<ApiSuccessResponse<T>> {
  const contentType = response.headers.get('content-type') || '';

  if (!contentType.includes('application/json')) {
    const text = await response.text();
    if (!response.ok) {
      throw new ApiError(text || response.statusText, response.status);
    }
    return { success: true, data: text as unknown as T };
  }

  const payload = (await response.json()) as ApiSuccessResponse<T> | ApiErrorResponse;

  if (!response.ok || !payload.success) {
    const errPayload = payload as ApiErrorResponse;
    throw new ApiError(
      errPayload?.error?.message || response.statusText || 'Request failed',
      response.status,
      errPayload?.error?.code || 'API_ERROR',
      errPayload?.error?.details,
    );
  }

  return payload;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await fetchWithAuth(path, options);
  const payload = await parseJsonEnvelope<T>(response);
  return payload.data;
}

export async function apiRequestPaginated<T>(
  path: string,
  options: RequestOptions = {},
): Promise<PaginatedResult<T>> {
  const response = await fetchWithAuth(path, options);
  const payload = await parseJsonEnvelope<T>(response);
  return { data: payload.data, meta: payload.meta };
}

export async function apiDownloadBlob(
  path: string,
  options: RequestOptions = {},
): Promise<{ blob: Blob; filename?: string }> {
  const response = await fetchWithAuth(path, options, 'application/pdf, application/octet-stream');

  if (!response.ok) {
    await parseJsonEnvelope<unknown>(response);
  }

  const disposition = response.headers.get('content-disposition') || '';
  const filenameMatch = disposition.match(/filename="?([^"]+)"?/i);
  const blob = await response.blob();
  return {
    blob,
    filename: filenameMatch?.[1],
  };
}
