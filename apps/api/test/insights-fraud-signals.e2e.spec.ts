import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  AbcClass,
  AlertStatus,
  InsightSignalType,
  JobType,
  Role,
  SalePaymentMethod,
  StockAgingBucket,
  ThresholdUnit,
} from '@dokandesk/shared';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import {
  setupTenantIsolationHarness,
  type TenantIsolationHarness,
} from './harness/tenant-isolation.harness.js';

describe('Phase 32: Insights & Fraud Signals (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let harness: TenantIsolationHarness;

  let cashierHeaders: { Authorization: string; 'x-tenant-id': string };
  let cashierUserId = '';
  let riceId = '';
  let oilId = '';
  let deadLampId = '';
  let lowMarginSnackId = '';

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

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new TransformInterceptor());
    app.setGlobalPrefix('api/v1', {
      exclude: ['health', 'ready', 'docs', 'api/docs'],
    });

    await app.init();
    prisma = app.get(PrismaService);
    harness = await setupTenantIsolationHarness(app, `insights-${Date.now()}`);
    await prisma.tenant.update({
      where: { id: harness.alpha.tenantId },
      data: { vat_rate_percent: 0 },
    });

    const server = app.getHttpServer();

    const pinRes = await request(server)
      .post(`/api/v1/users/${harness.alpha.ownerId}/manager-pin`)
      .set(harness.alpha.authHeaders)
      .send({ managerPin: '1234' });
    expect(pinRes.status).toBe(201);

    // Create a Cashier user for Tenant Alpha
    const cashierEmail = `cashier-insights-${Date.now()}@demo.local`;
    const cashierRes = await request(server)
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Cashier Insights',
        email: cashierEmail,
        password: 'TestPassword123!',
        role: Role.CASHIER,
        branchIds: [harness.alpha.branchId],
      });
    expect(cashierRes.status).toBe(201);
    cashierUserId = cashierRes.body.data.id;

    const cashierLogin = await request(server)
      .post('/api/v1/auth/login')
      .send({
        email: cashierEmail,
        password: 'TestPassword123!',
        tenantSlug: harness.alpha.tenantSlug,
      });
    expect(cashierLogin.status).toBe(200);
    cashierHeaders = {
      Authorization: `Bearer ${cashierLogin.body.data.tokens.accessToken}`,
      'x-tenant-id': harness.alpha.tenantId,
    };

    // Create Unit & Categories
    const unitRes = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: `pc-${Date.now()}` });
    expect(unitRes.status).toBe(201);
    const unitId = unitRes.body.data.id;

    const catRes = await request(server)
      .post('/api/v1/catalog/categories')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Groceries' });
    expect(catRes.status).toBe(201);
    const catId = catRes.body.data.id;

    // 1. Rice (High revenue Class A)
    const riceRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Miniket Rice 5kg',
        sku: `INS-RICE-${Date.now()}`,
        categoryId: catId,
        unitId,
        costPricePaisa: 30000,
        sellingPricePaisa: 40000, // 25% margin
        reorderLevel: 15,
      });
    expect(riceRes.status).toBe(201);
    riceId = riceRes.body.data.id;

    // 2. Oil (Bought together with Rice, Class B)
    const oilRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Soybean Oil 2L',
        sku: `INS-OIL-${Date.now()}`,
        categoryId: catId,
        unitId,
        costPricePaisa: 25000,
        sellingPricePaisa: 30000,
        reorderLevel: 10,
      });
    expect(oilRes.status).toBe(201);
    oilId = oilRes.body.data.id;

    // 3. Low-margin Snack (cost 9500, selling 10000 -> 5% margin)
    const snackRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Thin Margin Snack',
        sku: `INS-SNK-${Date.now()}`,
        categoryId: catId,
        unitId,
        costPricePaisa: 9500,
        sellingPricePaisa: 10000,
        reorderLevel: 5,
      });
    expect(snackRes.status).toBe(201);
    lowMarginSnackId = snackRes.body.data.id;

    // 4. Dead stock item (never sold, backdated created_at 120 days ago)
    const lampRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Old Desk Lamp',
        sku: `INS-LAMP-${Date.now()}`,
        categoryId: catId,
        unitId,
        costPricePaisa: 200000,
        sellingPricePaisa: 260000,
        reorderLevel: 2,
      });
    expect(lampRes.status).toBe(201);
    deadLampId = lampRes.body.data.id;

    // Backdate dead lamp created_at by 120 days
    const past120 = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000);
    await prisma.product.update({
      where: { id: deadLampId },
      data: { created_at: past120 },
    });

    // Add opening stock
    for (const [pid, qty, cost] of [
      [riceId, 15, 30000], // 12 sold -> 3 left (below reorderLevel 15 -> triggers reorder)
      [oilId, 40, 25000],
      [lowMarginSnackId, 30, 9500],
      [deadLampId, 6, 200000], // 6 * 200,000 = 1,200,000 paisa dead stock (> 1,000,000 default rule)
    ] as const) {
      const stRes = await request(server)
        .post('/api/v1/inventory/opening')
        .set(harness.alpha.authHeaders)
        .send({
          branchId: harness.alpha.branchId,
          productId: pid,
          quantity: qty,
          unitCostPaisa: cost,
        });
      expect(stRes.status).toBe(201);
    }

    // Open a shift for Cashier
    const openShiftRes = await request(server)
      .post('/api/v1/sales/shifts/open')
      .set(cashierHeaders)
      .send({ branchId: harness.alpha.branchId, openingFloatPaisa: 100000 });
    expect(openShiftRes.status).toBe(201);
    const shiftId = openShiftRes.body.data.id;

    // Create 3 sales with Rice + Oil (to form basket association), 1 with high discount, 2 more to void, 1 with snack
    const saleIds: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const sRes = await request(server)
        .post('/api/v1/sales')
        .set(cashierHeaders)
        .send({
          branchId: harness.alpha.branchId,
          shiftId,
          items: [
            { productId: riceId, quantity: 3 },
            { productId: oilId, quantity: 1 },
          ],
          payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 150000 }],
        });
      expect(sRes.status).toBe(201);
      saleIds.push(sRes.body.data.id);
    }

    // Sale 5: Snack + High discount (over cashier limit using owner override / manager pin, or owner checkout)
    const snackSaleRes = await request(server)
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId: lowMarginSnackId, quantity: 5 }],
        orderDiscountPaisa: 0,
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 50000 }],
      });
    expect(snackSaleRes.status).toBe(201);

    // Sale 6 & 7: Created by cashier and then voided (2 voids out of 6 cashier bills = 33.3% > 8%)
    for (let v = 0; v < 2; v += 1) {
      const toVoidRes = await request(server)
        .post('/api/v1/sales')
        .set(cashierHeaders)
        .send({
          branchId: harness.alpha.branchId,
          shiftId,
          items: [{ productId: oilId, quantity: 1 }],
          payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 30000 }],
        });
      expect(toVoidRes.status).toBe(201);

      const voidRes = await request(server)
        .post(`/api/v1/sales/${toVoidRes.body.data.id}/void`)
        .set(harness.alpha.authHeaders)
        .send({ reason: 'Test void anomaly', managerPin: '1234' });
      expect(voidRes.status).toBe(201);
    }

    // Return 2 items by cashier (2 returns out of 4 completed bills = 50% > 10%)
    for (let r = 0; r < 2; r += 1) {
      const detail = await request(server)
        .get(`/api/v1/sales/${saleIds[r]}`)
        .set(harness.alpha.authHeaders);
      const oilSaleItem = detail.body.data.items.find((it: any) => it.product_id === oilId);

      const retRes = await request(server)
        .post(`/api/v1/sales/${saleIds[r]}/returns`)
        .set(cashierHeaders)
        .send({
          refundMethod: 'CASH',
          reason: 'Customer changed mind',
          items: [{ saleItemId: oilSaleItem.id, quantity: 1 }],
        });
      expect(retRes.status).toBe(201);
    }

    // Mark 2 cashier sales as after-hours (02:00 UTC) and add a large discount on one cashier sale
    const afterHoursDate = new Date();
    afterHoursDate.setUTCHours(2, 15, 0, 0);
    await prisma.sale.update({
      where: { id: saleIds[2] },
      data: {
        created_at: afterHoursDate,
        discount_paisa: 100000n,
        order_discount_paisa: 100000n,
      },
    });
    await prisma.sale.update({
      where: { id: saleIds[3] },
      data: {
        created_at: afterHoursDate,
        discount_paisa: 50000n,
        order_discount_paisa: 50000n,
      },
    });

    // Close cashier shift with large cash variance (expected ~640000, count 100000 -> variance > 50,000 paisa)
    const closeShiftRes = await request(server)
      .post(`/api/v1/sales/shifts/${shiftId}/close`)
      .set(cashierHeaders)
      .send({ countedCashPaisa: 100000, notes: 'Shortage test' });
    expect(closeShiftRes.status).toBe(201);
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns reproducible ABC, Margin, Stock Aging, Basket, POS Suggestions, and Forecast reports', async () => {
    const server = app.getHttpServer();

    const pinRes = await request(server)
      .post(`/api/v1/users/${harness.alpha.ownerId}/manager-pin`)
      .set(harness.alpha.authHeaders)
      .send({ managerPin: '1234' });
    expect(pinRes.status).toBe(201);

    // 1. ABC Analysis
    const abcRes = await request(server)
      .get('/api/v1/insights/abc')
      .set(harness.alpha.authHeaders);
    expect(abcRes.status).toBe(200);
    expect(abcRes.body.data.items.length).toBeGreaterThanOrEqual(3);
    expect(abcRes.body.data.items[0].productId).toBe(riceId);
    expect(abcRes.body.data.items[0].abcClass).toBe(AbcClass.A);

    // 2. Margin Analysis
    const marginRes = await request(server)
      .get('/api/v1/insights/margins?minMarginPercent=10')
      .set(harness.alpha.authHeaders);
    expect(marginRes.status).toBe(200);
    const snackRow = marginRes.body.data.items.find((i: any) => i.productId === lowMarginSnackId);
    expect(snackRow).toBeDefined();
    expect(snackRow.marginPercent).toBe(5);
    expect(snackRow.isLowMargin).toBe(true);

    // 3. Stock Aging
    const agingRes = await request(server)
      .get('/api/v1/insights/stock-aging')
      .set(harness.alpha.authHeaders);
    expect(agingRes.status).toBe(200);
    const lampRow = agingRes.body.data.items.find((i: any) => i.productId === deadLampId);
    expect(lampRow).toBeDefined();
    expect(lampRow.agingBucket).toBe(StockAgingBucket.DEAD_90_PLUS);
    expect(lampRow.neverSold).toBe(true);

    // 4. Basket Analysis
    const basketRes = await request(server)
      .get('/api/v1/insights/basket?minSupportCount=2&minConfidence=0.5&minLift=0.5')
      .set(harness.alpha.authHeaders);
    expect(basketRes.status).toBe(200);
    expect(basketRes.body.data.rules.length).toBeGreaterThanOrEqual(2);
    const riceToOil = basketRes.body.data.rules.find(
      (r: any) => r.sourceProductId === riceId && r.targetProductId === oilId,
    );
    expect(riceToOil).toBeDefined();
    expect(riceToOil.coOccurrenceCount).toBe(4);

    // 5. POS Suggestions (accessible by Cashier!)
    const posSugRes = await request(server)
      .get(`/api/v1/insights/pos-suggestions?productIds=${riceId}&branchId=${harness.alpha.branchId}`)
      .set(cashierHeaders);
    expect(posSugRes.status).toBe(200);
    expect(posSugRes.body.data.suggestions.length).toBeGreaterThanOrEqual(1);
    expect(posSugRes.body.data.suggestions[0].productId).toBe(oilId);

    // 6. Demand Forecast & Reorder Suggestions
    const forecastRes = await request(server)
      .get('/api/v1/insights/forecast?onlyReorderNeeded=true')
      .set(harness.alpha.authHeaders);
    expect(forecastRes.status).toBe(200);
    const riceForecast = forecastRes.body.data.items.find((i: any) => i.productId === riceId);
    expect(riceForecast).toBeDefined();
    expect(riceForecast.suggestedOrderQty).toBeGreaterThan(0);
  });

  it('detects all 5 cashier anomaly signals, evaluates alert rules, manages alert lifecycle, and sends weekly digest', async () => {
    const server = app.getHttpServer();

    const pinRes = await request(server)
      .post(`/api/v1/users/${harness.alpha.ownerId}/manager-pin`)
      .set(harness.alpha.authHeaders)
      .send({ managerPin: '1234' });
    expect(pinRes.status).toBe(201);

    // 1. Cashier Anomalies
    const anomaliesRes = await request(server)
      .get('/api/v1/insights/anomalies?days=30')
      .set(harness.alpha.authHeaders);
    expect(anomaliesRes.status).toBe(200);
    const cashierSignals = anomaliesRes.body.data.signals.filter(
      (s: any) => s.cashierId === cashierUserId,
    );
    const signalTypes = new Set(cashierSignals.map((s: any) => s.signalType));
    expect(signalTypes.has(InsightSignalType.EXCESSIVE_VOIDS)).toBe(true);
    expect(signalTypes.has(InsightSignalType.EXCESSIVE_DISCOUNTS)).toBe(true);
    expect(signalTypes.has(InsightSignalType.EXCESSIVE_RETURNS)).toBe(true);
    expect(signalTypes.has(InsightSignalType.CASH_VARIANCE)).toBe(true);
    expect(signalTypes.has(InsightSignalType.AFTER_HOURS_SALES)).toBe(true);

    // 2. RBAC: Cashier cannot view anomalies or manage alert rules
    const cashierForbidden = await request(server)
      .get('/api/v1/insights/anomalies')
      .set(cashierHeaders);
    expect(cashierForbidden.status).toBe(403);

    // 3. Alert Rules CRUD
    const rulesRes = await request(server)
      .get('/api/v1/insights/alert-rules')
      .set(harness.alpha.authHeaders);
    expect(rulesRes.status).toBe(200);
    expect(rulesRes.body.data.length).toBeGreaterThanOrEqual(8);

    const customRuleRes = await request(server)
      .post('/api/v1/insights/alert-rules')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Strict Void Threshold',
        signalType: InsightSignalType.EXCESSIVE_VOIDS,
        thresholdValue: 5,
        thresholdUnit: ThresholdUnit.PERCENT,
        lookbackDays: 14,
      });
    expect(customRuleRes.status).toBe(201);
    const customRuleId = customRuleRes.body.data.id;

    const patchRuleRes = await request(server)
      .patch(`/api/v1/insights/alert-rules/${customRuleId}`)
      .set(harness.alpha.authHeaders)
      .send({ isEnabled: false });
    expect(patchRuleRes.status).toBe(200);
    expect(patchRuleRes.body.data.isEnabled).toBe(false);

    const deleteRuleRes = await request(server)
      .delete(`/api/v1/insights/alert-rules/${customRuleId}`)
      .set(harness.alpha.authHeaders);
    expect(deleteRuleRes.status).toBe(200);

    // 4. Evaluate alert rules & inspect alerts
    const evalRes = await request(server)
      .post('/api/v1/insights/alerts/evaluate')
      .set(harness.alpha.authHeaders)
      .send({});
    expect(evalRes.status).toBe(200);
    expect(evalRes.body.data.newAlertsCreated).toBeGreaterThanOrEqual(5);

    const alertsRes = await request(server)
      .get('/api/v1/insights/alerts?status=OPEN')
      .set(harness.alpha.authHeaders);
    expect(alertsRes.status).toBe(200);
    expect(alertsRes.body.data.length).toBeGreaterThanOrEqual(5);
    const firstAlertId = alertsRes.body.data[0].id;

    const resolveRes = await request(server)
      .patch(`/api/v1/insights/alerts/${firstAlertId}/status`)
      .set(harness.alpha.authHeaders)
      .send({
        status: AlertStatus.RESOLVED,
        resolutionNote: 'Reviewed with cashier during shift audit',
      });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.status).toBe(AlertStatus.RESOLVED);

    // 5. Weekly Digest Email (via insights endpoint and jobs endpoint)
    const digestRes = await request(server)
      .post('/api/v1/insights/digest/send')
      .set(harness.alpha.authHeaders)
      .send({});
    expect(digestRes.status).toBe(200);
    expect(digestRes.body.data.emailsSent).toBeGreaterThanOrEqual(1);

    const jobRunRes = await request(server)
      .post('/api/v1/jobs/run')
      .set(harness.alpha.authHeaders)
      .send({ jobType: JobType.WEEKLY_INSIGHTS_DIGEST });
    expect(jobRunRes.status).toBe(200);
    expect(jobRunRes.body.data.emailsSent).toBeGreaterThanOrEqual(1);

    const notifLogs = await prisma.notificationLog.findMany({
      where: {
        tenant_id: harness.alpha.tenantId,
        type: JobType.WEEKLY_INSIGHTS_DIGEST,
      },
    });
    expect(notifLogs.length).toBeGreaterThanOrEqual(2);

    // 6. Cross-Tenant Isolation: Beta cannot see Alpha's alerts or products in insights
    const betaAlerts = await request(server)
      .get('/api/v1/insights/alerts')
      .set(harness.beta.authHeaders);
    expect(betaAlerts.status).toBe(200);
    expect(betaAlerts.body.data).toHaveLength(0);

    const betaResolveAttempt = await request(server)
      .patch(`/api/v1/insights/alerts/${firstAlertId}/status`)
      .set(harness.beta.authHeaders)
      .send({ status: AlertStatus.DISMISSED });
    expect(betaResolveAttempt.status).toBe(404);
  });
});
