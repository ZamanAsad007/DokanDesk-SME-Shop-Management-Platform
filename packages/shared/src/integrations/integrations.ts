import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';

// ================= ENUMS & CONSTANTS =================

export const ApiKeyScope = {
  PRODUCTS_READ: 'products:read',
  STOCK_READ: 'stock:read',
  ORDERS_CREATE: 'orders:create',
  ORDERS_READ: 'orders:read',
  SALES_READ: 'sales:read',
} as const;

export type ApiKeyScope = (typeof ApiKeyScope)[keyof typeof ApiKeyScope];

export const ALL_API_KEY_SCOPES: readonly ApiKeyScope[] = Object.values(ApiKeyScope);

export const ApiKeyStatus = {
  ACTIVE: 'ACTIVE',
  REVOKED: 'REVOKED',
} as const;

export type ApiKeyStatus = (typeof ApiKeyStatus)[keyof typeof ApiKeyStatus];

export const WebhookEvent = {
  SALE_CREATED: 'sale.created',
  STOCK_LOW: 'stock.low',
  ORDER_CREATED: 'order.created',
} as const;

export type WebhookEvent = (typeof WebhookEvent)[keyof typeof WebhookEvent];

export const ALL_WEBHOOK_EVENTS: readonly WebhookEvent[] = Object.values(WebhookEvent);

export const WebhookDeliveryStatus = {
  PENDING: 'PENDING',
  RETRYING: 'RETRYING',
  DELIVERED: 'DELIVERED',
  FAILED: 'FAILED',
} as const;

export type WebhookDeliveryStatus =
  (typeof WebhookDeliveryStatus)[keyof typeof WebhookDeliveryStatus];

export const WEBHOOK_BACKOFF_SCHEDULE_MS = [
  5_000, // attempt 1 -> 5s
  30_000, // attempt 2 -> 30s
  120_000, // attempt 3 -> 2m
  600_000, // attempt 4 -> 10m
  1_800_000, // attempt 5+ -> 30m
] as const;

// ================= API KEY SCHEMAS =================

export const apiKeyScopeSchema = z.nativeEnum(ApiKeyScope);

export const createApiKeySchema = z.object({
  name: z.string().trim().min(2, 'Key name must be at least 2 characters').max(128),
  description: z.string().trim().max(255).optional().nullable(),
  scopes: z
    .array(apiKeyScopeSchema)
    .min(1, 'Select at least one API scope')
    .transform((scopes) => Array.from(new Set(scopes))),
  rateLimitPerMinute: z.coerce.number().int().min(1).max(6000).default(60),
  expiresAt: z.string().datetime().optional().nullable(),
});

export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;

export const rotateApiKeySchema = z.object({
  name: z.string().trim().min(2).max(128).optional(),
  expiresAt: z.string().datetime().optional().nullable(),
});

export type RotateApiKeyInput = z.infer<typeof rotateApiKeySchema>;

export const apiKeyQuerySchema = offsetPaginationSchema.extend({
  status: z.nativeEnum(ApiKeyStatus).optional(),
  search: z.string().trim().max(100).optional(),
});

export type ApiKeyQueryInput = z.infer<typeof apiKeyQuerySchema>;

// ================= PUBLIC API V1 SCHEMAS =================

export const publicProductsQuerySchema = offsetPaginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  categoryId: z.string().uuid('Invalid category ID').optional(),
  brandId: z.string().uuid('Invalid brand ID').optional(),
  activeOnly: z.coerce.boolean().default(true),
});

export type PublicProductsQueryInput = z.infer<typeof publicProductsQuerySchema>;

export const publicStockQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid('Invalid branch ID').optional(),
  productId: z.string().uuid('Invalid product ID').optional(),
  lowStockOnly: z.coerce.boolean().default(false),
  search: z.string().trim().max(100).optional(),
});

export type PublicStockQueryInput = z.infer<typeof publicStockQuerySchema>;

export const publicSalesQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid('Invalid branch ID').optional(),
  status: z.enum(['COMPLETED', 'PARTIAL_RETURNED', 'RETURNED', 'VOIDED']).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type PublicSalesQueryInput = z.infer<typeof publicSalesQuerySchema>;

export const publicApiOrderItemSchema = z.object({
  productId: z.string().uuid('Invalid product ID'),
  variantId: z.string().uuid('Invalid variant ID').optional().nullable(),
  quantity: z.coerce.number().positive('Quantity must be greater than 0').max(10000),
});

export type PublicApiOrderItemInput = z.infer<typeof publicApiOrderItemSchema>;

export const publicApiCreateOrderSchema = z.object({
  branchId: z.string().uuid('Invalid branch ID').optional().nullable(),
  customerName: z.string().trim().min(1, 'Customer name is required').max(128),
  customerPhone: z
    .string()
    .trim()
    .min(6, 'Valid phone number is required')
    .max(32)
    .regex(/^[0-9+\-\s()]+$/, 'Invalid phone number format'),
  customerEmail: z
    .string()
    .trim()
    .email('Invalid email address')
    .max(191)
    .optional()
    .nullable(),
  deliveryAddress: z.string().trim().min(3, 'Delivery address is required').max(500),
  deliveryArea: z.string().trim().max(128).optional().nullable(),
  isCod: z.boolean().default(true),
  notes: z.string().trim().max(500).optional().nullable(),
  externalReference: z.string().trim().max(128).optional().nullable(),
  items: z
    .array(publicApiOrderItemSchema)
    .min(1, 'At least one line item is required')
    .max(100, 'Maximum 100 line items per order'),
});

export type PublicApiCreateOrderInput = z.infer<typeof publicApiCreateOrderSchema>;

export const publicOrdersQuerySchema = offsetPaginationSchema.extend({
  status: z.enum(['PENDING', 'CONFIRMED', 'INVOICED', 'CANCELLED']).optional(),
  search: z.string().trim().max(100).optional(),
});

export type PublicOrdersQueryInput = z.infer<typeof publicOrdersQuerySchema>;

// ================= WEBHOOK SCHEMAS =================

export const webhookEventSchema = z.nativeEnum(WebhookEvent);

export const webhookUrlSchema = z
  .string()
  .trim()
  .url('Webhook URL must be a valid HTTP or HTTPS URL')
  .max(512)
  .refine((val) => isValidPublicWebhookUrl(val, true), {
    message: 'Webhook URL must use http or https and must not include embedded credentials or cloud metadata addresses',
  });

export const createWebhookEndpointSchema = z.object({
  name: z.string().trim().min(2, 'Endpoint name must be at least 2 characters').max(128),
  url: webhookUrlSchema,
  events: z
    .array(webhookEventSchema)
    .min(1, 'Select at least one webhook event')
    .transform((events) => Array.from(new Set(events))),
  isActive: z.boolean().default(true),
  maxRetries: z.coerce.number().int().min(1).max(10).default(5),
  timeoutMs: z.coerce.number().int().min(1000).max(30000).default(5000),
});

export type CreateWebhookEndpointInput = z.infer<typeof createWebhookEndpointSchema>;

export const updateWebhookEndpointSchema = z.object({
  name: z.string().trim().min(2).max(128).optional(),
  url: webhookUrlSchema.optional(),
  events: z
    .array(webhookEventSchema)
    .min(1)
    .transform((events) => Array.from(new Set(events)))
    .optional(),
  isActive: z.boolean().optional(),
  maxRetries: z.coerce.number().int().min(1).max(10).optional(),
  timeoutMs: z.coerce.number().int().min(1000).max(30000).optional(),
});

export type UpdateWebhookEndpointInput = z.infer<typeof updateWebhookEndpointSchema>;

export const webhookDeliveryQuerySchema = offsetPaginationSchema.extend({
  endpointId: z.string().uuid('Invalid endpoint ID').optional(),
  eventType: webhookEventSchema.optional(),
  status: z.nativeEnum(WebhookDeliveryStatus).optional(),
});

export type WebhookDeliveryQueryInput = z.infer<typeof webhookDeliveryQuerySchema>;

// ================= PURE HELPERS =================

export function computeWebhookBackoffMs(attemptNumber: number): number {
  if (attemptNumber <= 0) return WEBHOOK_BACKOFF_SCHEDULE_MS[0];
  const index = Math.min(attemptNumber - 1, WEBHOOK_BACKOFF_SCHEDULE_MS.length - 1);
  return WEBHOOK_BACKOFF_SCHEDULE_MS[index];
}

export function buildWebhookSignatureHeader(timestampSec: number, signatureHex: string): string {
  return `t=${timestampSec},v1=${signatureHex}`;
}

export function parseWebhookSignatureHeader(
  header: string | undefined | null,
): { timestampSec: number; signatures: string[] } | null {
  if (!header || typeof header !== 'string') return null;

  let timestampSec: number | null = null;
  const signatures: string[] = [];

  for (const part of header.split(',')) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    if (!value) continue;

    if (key === 't') {
      const parsed = Number.parseInt(value, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        timestampSec = parsed;
      }
    } else if (key === 'v1' && /^[a-f0-9]{64}$/i.test(value)) {
      signatures.push(value.toLowerCase());
    }
  }

  if (!timestampSec || signatures.length === 0) {
    return null;
  }

  return { timestampSec, signatures };
}

export function isValidPublicWebhookUrl(rawUrl: string, allowLoopback = false): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }

    const host = parsed.hostname.toLowerCase();
    if (!host) return false;

    // Always block cloud instance metadata endpoints
    if (
      host === '169.254.169.254' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.internal')
    ) {
      return false;
    }

    if (!allowLoopback && (host === 'localhost' || host === '127.0.0.1' || host === '::1')) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function hasRequiredApiScopes(
  grantedScopes: readonly string[],
  requiredScopes: readonly ApiKeyScope[],
): boolean {
  if (requiredScopes.length === 0) return true;
  return requiredScopes.every((scope) => grantedScopes.includes(scope));
}
