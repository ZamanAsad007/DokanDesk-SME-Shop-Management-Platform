import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor.js';
import {
  AUTH_THROTTLE_LIMIT,
  buildCorsOptions,
  buildHelmetOptions,
  MAX_JSON_BODY_SIZE,
} from '../src/common/security/security.config.js';
import {
  setupTenantIsolationHarness,
  TenantIsolationHarness,
} from './harness/tenant-isolation.harness.js';
import { ApiErrorCode, Role } from '@dokandesk/shared';

describe('Security Controls: Helmet, CORS, Rate Limits, Uploads & Guards (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;
  let cashierHeaders: { Authorization: string; 'x-tenant-id': string };
  let productId: string;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ||
      'postgresql://dokandesk_user:e2260c5397b9d5a33fdb9752@localhost:5433/dokandesk_dev?schema=public';
    process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
    process.env.JWT_ACCESS_SECRET =
      process.env.JWT_ACCESS_SECRET || 'test_access_secret_min_32_characters_long_for_test';
    process.env.JWT_REFRESH_SECRET =
      process.env.JWT_REFRESH_SECRET || 'test_refresh_secret_min_32_characters_long_for_test';
    process.env.WEB_ORIGIN = 'http://localhost:5173';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const expressApp = moduleFixture.createNestApplication<NestExpressApplication>();
    expressApp.use(helmet(buildHelmetOptions()));
    expressApp.useBodyParser('json', { limit: MAX_JSON_BODY_SIZE });
    expressApp.useBodyParser('urlencoded', { extended: true, limit: MAX_JSON_BODY_SIZE });
    app = expressApp;
    app.enableCors(buildCorsOptions(process.env.WEB_ORIGIN));
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new TransformInterceptor());
    app.setGlobalPrefix('api/v1', {
      exclude: ['health', 'ready', 'docs', 'api/docs'],
    });

    await app.init();
    harness = await setupTenantIsolationHarness(app, `sec-${Date.now()}`);

    // Create a Cashier user to audit permission guards
    const cashierEmail = `cashier-sec-${Date.now()}@alpha.fake`;
    const userRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Sec Cashier',
        email: cashierEmail,
        password: 'PasswordCashier123!',
        role: Role.CASHIER,
        branchIds: [harness.alpha.branchId],
      });
    expect(userRes.status).toBe(201);

    const loginRes = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email: cashierEmail,
      password: 'PasswordCashier123!',
      tenantSlug: harness.alpha.tenantSlug,
    });
    expect(loginRes.status).toBe(200);
    cashierHeaders = {
      Authorization: `Bearer ${loginRes.body.data.tokens.accessToken}`,
      'x-tenant-id': harness.alpha.tenantId,
    };

    // Create a unit + product for upload validation tests
    const unitRes = await request(app.getHttpServer())
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: 'pcs' });
    expect(unitRes.status).toBe(201);

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Sec Test Product',
        sku: `SEC-${Date.now()}`,
        unitId: unitRes.body.data.id,
        costPricePaisa: 5000,
        sellingPricePaisa: 8000,
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data.id;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('sets Helmet security headers on responses', async () => {
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('allows configured WEB_ORIGIN and blocks unauthorized CORS origins', async () => {
    const allowedRes = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'http://localhost:5173');
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const blockedRes = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'https://attacker.example.com');
    expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('enforces upload MIME, magic-byte, and CSV payload limits', async () => {
    const badMimeRes = await request(app.getHttpServer())
      .post(`/api/v1/catalog/products/${productId}/image`)
      .set(harness.alpha.authHeaders)
      .send({
        filename: 'exploit.svg',
        mimetype: 'image/svg+xml',
        base64Data: Buffer.from('<svg></svg>').toString('base64'),
      });
    expect(badMimeRes.status).toBe(400);

    const fakePngRes = await request(app.getHttpServer())
      .post(`/api/v1/catalog/products/${productId}/image`)
      .set(harness.alpha.authHeaders)
      .send({
        filename: 'fake.png',
        mimetype: 'image/png',
        base64Data: Buffer.from('not-a-valid-png-payload').toString('base64'),
      });
    expect(fakePngRes.status).toBe(400);

    const emptyCsvRes = await request(app.getHttpServer())
      .post('/api/v1/catalog/products/import/csv')
      .set(harness.alpha.authHeaders)
      .send({ csvContent: '' });
    expect(emptyCsvRes.status).toBe(400);
  });

  it('audits permission guards: blocks unauthenticated & unauthorized roles across sensitive routes', async () => {
    // Unauthenticated access rejected
    const unauthRes = await request(app.getHttpServer()).get('/api/v1/catalog/products');
    expect(unauthRes.status).toBe(401);

    // Cashier forbidden from: profit report, stock adjustment, void sale, settings, backup, super-admin
    const forbiddenChecks = await Promise.all([
      request(app.getHttpServer())
        .get('/api/v1/reports/profit/by-product')
        .set(cashierHeaders),
      request(app.getHttpServer())
        .post('/api/v1/inventory/adjustments')
        .set(cashierHeaders)
        .send({ branchId: harness.alpha.branchId, productId, quantityDelta: 1, reason: 'AUDIT' }),
      request(app.getHttpServer())
        .post('/api/v1/sales/00000000-0000-4000-8000-000000000001/void')
        .set(cashierHeaders)
        .send({ reason: 'Test', managerPin: '1234' }),
      request(app.getHttpServer())
        .patch('/api/v1/tenants/settings')
        .set(cashierHeaders)
        .send({ allowNegativeStock: true }),
      request(app.getHttpServer()).get('/api/v1/platform/backup').set(cashierHeaders),
      request(app.getHttpServer()).get('/api/v1/super-admin/overview').set(cashierHeaders),
    ]);

    for (const res of forbiddenChecks) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe(ApiErrorCode.FORBIDDEN);
    }
  });

  it('enforces strict rate limiting (429) on auth endpoints after exceeding threshold', async () => {
    let hit429 = false;
    for (let i = 0; i < AUTH_THROTTLE_LIMIT + 5; i++) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/forgot-password')
        .send({ email: `nonexistent-${i}@example.com` });
      if (res.status === 429) {
        hit429 = true;
        expect(res.body.error.code).toBe(ApiErrorCode.TOO_MANY_REQUESTS);
        break;
      }
    }
    expect(hit429).toBe(true);
  });
});
