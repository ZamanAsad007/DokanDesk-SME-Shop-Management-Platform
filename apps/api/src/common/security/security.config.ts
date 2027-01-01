import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';
import type { HelmetOptions } from 'helmet';

export const MAX_JSON_BODY_SIZE = '8mb';
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB binary
export const MAX_BASE64_UPLOAD_LENGTH = 7_500_000; // ~5 MB binary in base64
export const MAX_CSV_IMPORT_BYTES = 2_000_000; // 2 MB CSV text

export const GLOBAL_THROTTLE_TTL_MS = 60_000;
export const GLOBAL_THROTTLE_LIMIT = 300;
export const AUTH_THROTTLE_TTL_MS = 60_000;
export const AUTH_THROTTLE_LIMIT = 20;
export const PUBLIC_CATALOG_THROTTLE_TTL_MS = 60_000;
export const PUBLIC_CATALOG_THROTTLE_LIMIT = 120;
export const PUBLIC_ORDER_THROTTLE_TTL_MS = 60_000;
export const PUBLIC_ORDER_THROTTLE_LIMIT = 15;
export const COURIER_WEBHOOK_THROTTLE_TTL_MS = 60_000;
export const COURIER_WEBHOOK_THROTTLE_LIMIT = 120;

/**
 * Builds Helmet security headers configuration that protects API endpoints
 * while allowing Swagger UI assets when served locally.
 */
export function buildHelmetOptions(): HelmetOptions {
  return {
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
      },
    },
    referrerPolicy: { policy: 'no-referrer' },
  };
}

/**
 * Parses comma-separated WEB_ORIGIN entries into a strict CORS policy.
 */
export function buildCorsOptions(webOriginRaw: string): CorsOptions {
  const allowedOrigins = webOriginRaw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    origin: (requestOrigin, callback) => {
      if (!requestOrigin) {
        callback(null, true);
        return;
      }
      if (allowedOrigins.includes(requestOrigin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${requestOrigin} is not allowed by CORS`), false);
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-api-key',
      'x-tenant-id',
      'x-branch-id',
      'Idempotency-Key',
    ],
    exposedHeaders: ['Content-Disposition'],
    maxAge: 600,
  };
}

/**
 * Sanitizes filenames for safe Content-Disposition headers and prevents header injection.
 */
export function sanitizeDownloadFilename(filename: string, fallback = 'download'): string {
  const cleaned = filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 128);
  return cleaned || fallback;
}
