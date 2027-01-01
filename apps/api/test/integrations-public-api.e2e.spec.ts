import http from 'node:http';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor.js';
import { setupOpenApiDocs } from '../src/common/openapi/setup-swagger.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { WebhooksService } from '../src/integrations/webhooks.service.js';
import { verifyWebhookSignature } from '../src/integrations/integrations.crypto.js';
import {
  setupTenantIsolationHarness,
  type TenantIsolationHarness,
} from './harness/tenant-isolation.harness.js';
import {
  ApiErrorCode,
  ApiKeyScope,
  ApiKeyStatus,
  Role,
  SalePaymentMethod,
  WebhookDeliveryStatus,
  WebhookEvent,
} from '@dokandesk/shared';

interface CapturedWebhookRequest {
  headers: http.IncomingHttpHeaders;
  rawBody: string;
  body: any;
}

async function waitForCondition(
  check: () => Promise<boolean> | boolean,
  timeoutMs = 5000,
  intervalMs = 50,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Condition not met within ${timeoutMs}ms`);
}

describe('Phase 31: Public API, API Keys & Webhooks (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let webhooksService: WebhooksService;
  let harness: TenantIsolationHarness;
  let receiverServer: http.Server;
  let receiverPort = 0;
  let receiverStatusCode = 200;
  let capturedWebhooks: CapturedWebhookRequest[] = [];

  let alphaProductId = '';
  let betaProductId = '';
  let managerHeaders: { Authorization: string; 'x-tenant-id': string };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ||
      'postgresql://dokandesk_user:e2260c5397b9d5a33fdb9752@localhost:5433/dokandesk_dev?schema=public';
    process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
    process.env.JWT_ACCESS_SECRET =
      process.env.JWT_ACCESS_SECRET || 'test-secret-not-real-access-key-32-chars-min';
    process.env.JWT_REFRESH_SECRET =
      process.env.JWT_REFRESH_SECRET || 'test-secret-not-real-refresh-key-32-chars-min';
    process.env.WEB_ORIGIN = process.env.WEB_ORIGIN || 'http://localhost:5173';

    receiverServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let parsed: any = null;
        try {
          parsed = JSON.parse(rawBody);
        } catch {
          parsed = rawBody;
        }
        capturedWebhooks.push({
          headers: req.headers,
          rawBody,
          body: parsed,
        });
        res.writeHead(receiverStatusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: receiverStatusCode >= 200 && receiverStatusCode < 300 }));
      });
    });

    await new Promise<void>((resolve) => {
      receiverServer.listen(0, '127.0.0.1', () => {
        const addr = receiverServer.address();
        receiverPort = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new TransformInterceptor());
    app.setGlobalPrefix('api/v1', {
      exclude: ['health', 'ready', 'docs', 'api/docs', 'public/v1{/*path}'],
    });
    setupOpenApiDocs(app);
    await app.init();

    prisma = app.get(PrismaService);
    webhooksService = app.get(WebhooksService);
    harness = await setupTenantIsolationHarness(app, `p31-${Date.now()}`);
    const server = app.getHttpServer();

    // Create a Manager user in Alpha to verify Owner-only RBAC on API keys & webhooks
    const mgrEmail = `mgr-p31-${Date.now()}@alpha.fake`;
    await request(server)
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Manager',
        email: mgrEmail,
        password: 'PasswordMgr123!',
        role: Role.MANAGER,
        branchIds: [harness.alpha.branchId],
      })
      .expect(201);

    const mgrLogin = await request(server)
      .post('/api/v1/auth/login')
      .send({
        email: mgrEmail,
        password: 'PasswordMgr123!',
        tenantSlug: harness.alpha.tenantSlug,
      })
      .expect(200);
    managerHeaders = {
      Authorization: `Bearer ${mgrLogin.body.data.tokens.accessToken}`,
      'x-tenant-id': harness.alpha.tenantId,
    };

    // Seed unit + product + stock in Alpha (reorderLevel = 5, opening = 8)
    const alphaUnit = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: `pc-${Date.now().toString().slice(-4)}` })
      .expect(201);

    const alphaProd = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Espresso Beans',
        sku: `P31-ALPHA-${Date.now()}`,
        unitId: alphaUnit.body.data.id,
        costPricePaisa: 50000,
        sellingPricePaisa: 85000,
        vatRatePercent: 5,
        reorderLevel: 5,
      })
      .expect(201);
    alphaProductId = alphaProd.body.data.id;

    await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId: alphaProductId,
        quantity: 8,
        unitCostPaisa: 50000,
      })
      .expect(201);

    // Seed unit + product in Beta
    const betaUnit = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.beta.authHeaders)
      .send({ name: 'Piece', code: `bpc-${Date.now().toString().slice(-4)}` })
      .expect(201);

    const betaProd = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.beta.authHeaders)
      .send({
        name: 'Beta Secret Tea',
        sku: `P31-BETA-${Date.now()}`,
        unitId: betaUnit.body.data.id,
        costPricePaisa: 10000,
        sellingPricePaisa: 15000,
      })
      .expect(201);
    betaProductId = betaProd.body.data.id;
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => receiverServer.close(() => resolve()));
  });

  it('enforces Owner RBAC, hashed API key storage, scopes, rotation, revocation, and last-used tracking', async () => {
    const server = app.getHttpServer();

    // Non-owner cannot manage API keys
    await request(server)
      .post('/api/v1/integrations/api-keys')
      .set(managerHeaders)
      .send({
        name: 'Unauthorized Key',
        scopes: [ApiKeyScope.PRODUCTS_READ],
      })
      .expect(403);

    // Create scoped API key (products:read only)
    const createRes = await request(server)
      .post('/api/v1/integrations/api-keys')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Catalog Sync Key',
        description: 'Reads products for external storefront',
        scopes: [ApiKeyScope.PRODUCTS_READ],
        rateLimitPerMinute: 60,
      })
      .expect(201);

    const createdId = createRes.body.data.apiKey.id as string;
    const rawKey = createRes.body.data.rawKey as string;
    const keyPrefix = createRes.body.data.apiKey.key_prefix as string;
    expect(rawKey.startsWith(keyPrefix)).toBe(true);

    // Verify DB stores ONLY hash, never rawKey
    const dbRecord = await prisma.apiKey.findUnique({ where: { id: createdId } });
    expect(dbRecord).toBeTruthy();
    expect(dbRecord!.key_hash).toHaveLength(64);
    expect(dbRecord!.key_hash).not.toBe(rawKey);
    expect(JSON.stringify(dbRecord)).not.toContain(rawKey);

    // List endpoint never exposes rawKey or key_hash
    const listRes = await request(server)
      .get('/api/v1/integrations/api-keys')
      .set(harness.alpha.authHeaders)
      .expect(200);
    expect(JSON.stringify(listRes.body)).not.toContain(rawKey);
    expect(JSON.stringify(listRes.body)).not.toContain(dbRecord!.key_hash);

    // Missing or invalid key rejected
    await request(server).get('/public/v1/products').expect(401);
    await request(server)
      .get('/public/v1/products')
      .set('x-api-key', 'ddk_live_00000000_ffffffffffffffffffffffffffffffffffffffffffffffff')
      .expect(401);

    // Allowed scope works & respects tenant isolation
    const productsRes = await request(server)
      .get('/public/v1/products')
      .set('x-api-key', rawKey)
      .expect(200);
    expect(productsRes.body.data.some((p: any) => p.id === alphaProductId)).toBe(true);
    expect(productsRes.body.data.some((p: any) => p.id === betaProductId)).toBe(false);

    // Cross-tenant product lookup returns 404
    await request(server)
      .get(`/public/v1/products/${betaProductId}`)
      .set('x-api-key', rawKey)
      .expect(404);

    // Disallowed scopes rejected with 403
    await request(server).get('/public/v1/stock').set('x-api-key', rawKey).expect(403);
    await request(server).get('/public/v1/sales').set('x-api-key', rawKey).expect(403);
    await request(server)
      .post('/public/v1/orders')
      .set('x-api-key', rawKey)
      .send({
        customerName: 'Test Customer',
        customerPhone: '+8801700000001',
        deliveryAddress: 'Dhaka',
        items: [{ productId: alphaProductId, quantity: 1 }],
      })
      .expect(403);

    // Last-used timestamp updated
    const detailAfterUse = await request(server)
      .get(`/api/v1/integrations/api-keys/${createdId}`)
      .set(harness.alpha.authHeaders)
      .expect(200);
    expect(detailAfterUse.body.data.last_used_at).toBeTruthy();

    // Rotate key: old key fails immediately, new key works
    const rotateRes = await request(server)
      .post(`/api/v1/integrations/api-keys/${createdId}/rotate`)
      .set(harness.alpha.authHeaders)
      .send({})
      .expect(201);
    const rotatedId = rotateRes.body.data.apiKey.id as string;
    const rotatedRawKey = rotateRes.body.data.rawKey as string;
    expect(rotatedRawKey).not.toBe(rawKey);
    expect(rotateRes.body.data.rotatedFromId).toBe(createdId);

    await request(server).get('/public/v1/products').set('x-api-key', rawKey).expect(401);
    await request(server).get('/public/v1/products').set('x-api-key', rotatedRawKey).expect(200);

    // Revoke rotated key -> immediately 401
    const revokeRes = await request(server)
      .post(`/api/v1/integrations/api-keys/${rotatedId}/revoke`)
      .set(harness.alpha.authHeaders)
      .expect(201);
    expect(revokeRes.body.data.status).toBe(ApiKeyStatus.REVOKED);

    await request(server).get('/public/v1/products').set('x-api-key', rotatedRawKey).expect(401);

    // Beta cannot access Alpha's key
    await request(server)
      .get(`/api/v1/integrations/api-keys/${rotatedId}`)
      .set(harness.beta.authHeaders)
      .expect(404);
  });

  it('enforces per-key rate limits and exposes OpenAPI docs for /public/v1', async () => {
    const server = app.getHttpServer();

    const limitedKeyRes = await request(server)
      .post('/api/v1/integrations/api-keys')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Strict Rate Limited Key',
        scopes: [ApiKeyScope.STOCK_READ],
        rateLimitPerMinute: 2,
      })
      .expect(201);
    const limitedKey = limitedKeyRes.body.data.rawKey as string;

    const secondKeyRes = await request(server)
      .post('/api/v1/integrations/api-keys')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Independent Key',
        scopes: [ApiKeyScope.STOCK_READ],
        rateLimitPerMinute: 10,
      })
      .expect(201);
    const secondKey = secondKeyRes.body.data.rawKey as string;

    const r1 = await request(server).get('/public/v1/stock').set('x-api-key', limitedKey).expect(200);
    expect(r1.headers['x-ratelimit-limit']).toBe('2');
    expect(r1.headers['x-ratelimit-remaining']).toBe('1');

    const r2 = await request(server).get('/public/v1/stock').set('x-api-key', limitedKey).expect(200);
    expect(r2.headers['x-ratelimit-remaining']).toBe('0');

    const r3 = await request(server).get('/public/v1/stock').set('x-api-key', limitedKey).expect(429);
    expect(r3.body.error.code).toBe(ApiErrorCode.TOO_MANY_REQUESTS);
    expect(r3.headers['retry-after']).toBeDefined();

    // Second key for same tenant is unaffected
    await request(server).get('/public/v1/stock').set('x-api-key', secondKey).expect(200);

    // Public API OpenAPI JSON & Docs UI
    const specRes = await request(server).get('/public/v1/openapi.json').expect(200);
    expect(specRes.body.openapi).toBeDefined();
    expect(specRes.body.paths['/public/v1/products']).toBeDefined();
    expect(specRes.body.paths['/public/v1/stock']).toBeDefined();
    expect(specRes.body.paths['/public/v1/orders']).toBeDefined();
    expect(specRes.body.paths['/public/v1/sales']).toBeDefined();

    const docsRes = await request(server).get('/public/v1/docs/').expect(200);
    expect(docsRes.text).toContain('DokanDesk Public API v1 Docs');
    expect(docsRes.text).toContain('swagger-ui');
  });

  it('delivers HMAC-signed webhooks for order.created, sale.created, and stock.low with retries and manual redelivery', async () => {
    const server = app.getHttpServer();
    capturedWebhooks = [];
    receiverStatusCode = 200;

    // Non-owner cannot create webhook endpoints
    await request(server)
      .post('/api/v1/integrations/webhooks/endpoints')
      .set(managerHeaders)
      .send({
        name: 'Blocked Hook',
        url: `http://127.0.0.1:${receiverPort}/webhook`,
        events: [WebhookEvent.SALE_CREATED],
      })
      .expect(403);

    // Create webhook endpoint subscribed to all 3 events
    const epRes = await request(server)
      .post('/api/v1/integrations/webhooks/endpoints')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'ERP Integration Hook',
        url: `http://127.0.0.1:${receiverPort}/webhook`,
        events: [WebhookEvent.ORDER_CREATED, WebhookEvent.SALE_CREATED, WebhookEvent.STOCK_LOW],
        maxRetries: 2,
        timeoutMs: 3000,
      })
      .expect(201);

    const endpointId = epRes.body.data.endpoint.id as string;
    const signingSecret = epRes.body.data.signingSecret as string;
    expect(signingSecret.startsWith('whsec_')).toBe(true);

    // Verify secret is encrypted in DB and not exposed via list endpoint
    const dbEp = await prisma.webhookEndpoint.findUnique({ where: { id: endpointId } });
    expect(dbEp!.secret_encrypted.startsWith('v1.')).toBe(true);
    expect(dbEp!.secret_encrypted).not.toContain(signingSecret);

    const epListRes = await request(server)
      .get('/api/v1/integrations/webhooks/endpoints')
      .set(harness.alpha.authHeaders)
      .expect(200);
    expect(JSON.stringify(epListRes.body)).not.toContain(signingSecret);
    expect(JSON.stringify(epListRes.body)).not.toContain(dbEp!.secret_encrypted);

    // Create full-scope API key for Public API order & sales read
    const fullKeyRes = await request(server)
      .post('/api/v1/integrations/api-keys')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Full Integration Key',
        scopes: [
          ApiKeyScope.PRODUCTS_READ,
          ApiKeyScope.STOCK_READ,
          ApiKeyScope.ORDERS_CREATE,
          ApiKeyScope.ORDERS_READ,
          ApiKeyScope.SALES_READ,
        ],
        rateLimitPerMinute: 120,
      })
      .expect(201);
    const fullKey = fullKeyRes.body.data.rawKey as string;

    // 1. Trigger order.created via POST /public/v1/orders
    const orderRes = await request(server)
      .post('/public/v1/orders')
      .set('x-api-key', fullKey)
      .send({
        customerName: 'External App Buyer',
        customerPhone: '+8801700000099',
        deliveryAddress: 'House 12, Road 4, Dhanmondi',
        deliveryArea: 'Dhanmondi',
        externalReference: 'EXT-ORD-1001',
        items: [{ productId: alphaProductId, quantity: 1 }],
      })
      .expect(201);

    expect(orderRes.body.data.source).toBe('PUBLIC_API');
    expect(orderRes.body.data.externalReference).toBe('EXT-ORD-1001');

    // Verify order is readable via GET /public/v1/orders/:id
    await request(server)
      .get(`/public/v1/orders/${orderRes.body.data.id}`)
      .set('x-api-key', fullKey)
      .expect(200);

    await waitForCondition(() =>
      capturedWebhooks.some((w) => w.headers['x-dokandesk-event'] === WebhookEvent.ORDER_CREATED),
    );

    const orderHook = capturedWebhooks.find(
      (w) => w.headers['x-dokandesk-event'] === WebhookEvent.ORDER_CREATED,
    )!;
    expect(
      verifyWebhookSignature({
        secret: signingSecret,
        signatureHeader: String(orderHook.headers['x-dokandesk-signature']),
        rawBody: orderHook.rawBody,
      }),
    ).toBe(true);
    expect(orderHook.body.data.externalReference).toBe('EXT-ORD-1001');

    // 2. Trigger sale.created AND stock.low via POS checkout (8 - 5 = 3 <= reorderLevel 5)
    const saleRes = await request(server)
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId: alphaProductId, quantity: 5 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 446250 }],
      })
      .expect(201);
    expect(saleRes.body.data.invoice_number).toBeDefined();

    await waitForCondition(
      () =>
        capturedWebhooks.some((w) => w.headers['x-dokandesk-event'] === WebhookEvent.SALE_CREATED) &&
        capturedWebhooks.some((w) => w.headers['x-dokandesk-event'] === WebhookEvent.STOCK_LOW),
    );

    const saleHook = capturedWebhooks.find(
      (w) => w.headers['x-dokandesk-event'] === WebhookEvent.SALE_CREATED,
    )!;
    const stockLowHook = capturedWebhooks.find(
      (w) => w.headers['x-dokandesk-event'] === WebhookEvent.STOCK_LOW,
    )!;

    expect(
      verifyWebhookSignature({
        secret: signingSecret,
        signatureHeader: String(saleHook.headers['x-dokandesk-signature']),
        rawBody: saleHook.rawBody,
      }),
    ).toBe(true);
    expect(saleHook.body.data.saleId).toBe(saleRes.body.data.id);

    expect(
      verifyWebhookSignature({
        secret: signingSecret,
        signatureHeader: String(stockLowHook.headers['x-dokandesk-signature']),
        rawBody: stockLowHook.rawBody,
      }),
    ).toBe(true);
    expect(stockLowHook.body.data.productId).toBe(alphaProductId);
    expect(stockLowHook.body.data.currentQuantity).toBe(3);

    // Public API sales & lowStockOnly endpoints reflect the sale and low stock
    const publicSales = await request(server)
      .get('/public/v1/sales')
      .set('x-api-key', fullKey)
      .expect(200);
    expect(publicSales.body.data.some((s: any) => s.id === saleRes.body.data.id)).toBe(true);

    const publicLowStock = await request(server)
      .get('/public/v1/stock?lowStockOnly=true')
      .set('x-api-key', fullKey)
      .expect(200);
    expect(publicLowStock.body.data.some((s: any) => s.productId === alphaProductId)).toBe(true);

    // 3. Test retry with backoff & manual redelivery
    receiverStatusCode = 500;
    const countBeforeFail = capturedWebhooks.length;
    await request(server)
      .post('/public/v1/orders')
      .set('x-api-key', fullKey)
      .send({
        customerName: 'Retry Buyer',
        customerPhone: '+8801700000088',
        deliveryAddress: 'Uttara Sector 7',
        items: [{ productId: alphaProductId, quantity: 1 }],
      })
      .expect(201);

    await waitForCondition(() => capturedWebhooks.length > countBeforeFail);

    // Find the retrying delivery
    await waitForCondition(async () => {
      const list = await prisma.webhookDelivery.findMany({
        where: { tenant_id: harness.alpha.tenantId, status: WebhookDeliveryStatus.RETRYING },
      });
      return list.length > 0;
    });

    const retryingList = await prisma.webhookDelivery.findMany({
      where: { tenant_id: harness.alpha.tenantId, status: WebhookDeliveryStatus.RETRYING },
      orderBy: { created_at: 'desc' },
    });
    const retryingDelivery = retryingList[0];
    expect(retryingDelivery.attempt_count).toBe(1);
    expect(retryingDelivery.next_retry_at).toBeTruthy();
    expect(retryingDelivery.response_status).toBe(500);

    // Simulate due retry firing (still 500 -> reaches maxAttempts=2 -> FAILED)
    await prisma.webhookDelivery.update({
      where: { id: retryingDelivery.id },
      data: { next_retry_at: new Date(Date.now() - 1000) },
    });
    const processed = await webhooksService.processDueRetries(harness.alpha.tenantId);
    expect(processed).toBeGreaterThanOrEqual(1);

    const failedDelivery = await prisma.webhookDelivery.findUnique({
      where: { id: retryingDelivery.id },
    });
    expect(failedDelivery!.status).toBe(WebhookDeliveryStatus.FAILED);
    expect(failedDelivery!.attempt_count).toBe(2);

    // Flip receiver back to 200 and manually redeliver
    receiverStatusCode = 200;
    const redeliverRes = await request(server)
      .post(`/api/v1/integrations/webhooks/deliveries/${retryingDelivery.id}/redeliver`)
      .set(harness.alpha.authHeaders)
      .expect(201);

    expect(redeliverRes.body.data.status).toBe(WebhookDeliveryStatus.DELIVERED);
    expect(redeliverRes.body.data.manual_redelivery_count).toBe(1);
    expect(redeliverRes.body.data.response_status).toBe(200);

    // Cross-tenant isolation on webhook endpoints & deliveries
    await request(server)
      .get(`/api/v1/integrations/webhooks/endpoints/${endpointId}`)
      .set(harness.beta.authHeaders)
      .expect(404);
    await request(server)
      .get(`/api/v1/integrations/webhooks/deliveries/${retryingDelivery.id}`)
      .set(harness.beta.authHeaders)
      .expect(404);
    const betaDeliveries = await request(server)
      .get('/api/v1/integrations/webhooks/deliveries')
      .set(harness.beta.authHeaders)
      .expect(200);
    expect(betaDeliveries.body.data).toHaveLength(0);
  });
});
