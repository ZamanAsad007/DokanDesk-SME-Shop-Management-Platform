import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor.js';
import {
  setupTenantIsolationHarness,
  TenantIsolationHarness,
} from './harness/tenant-isolation.harness.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { Role, SalePaymentMethod } from '@dokandesk/shared';

describe('Phase 25 Serial/IMEI Tracking & Warranty (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;
  let prisma: PrismaService;

  let cashierHeaders: Record<string, string>;
  let unitId: string;
  let supplierId: string;
  let phoneProductId: string;
  let customerId: string;
  let customerPhone: string;
  const managerPin = '4321';

  const suffix = Date.now().toString().slice(-6);
  const sn1 = `IMEI-${suffix}-001`;
  const sn2 = `IMEI-${suffix}-002`;
  const sn3 = `IMEI-${suffix}-003`;
  const sn4 = `IMEI-${suffix}-004`;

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
    harness = await setupTenantIsolationHarness(app, `serial-${Date.now()}`);
    const server = app.getHttpServer();

    await request(server)
      .patch('/api/v1/tenants/settings')
      .set(harness.alpha.authHeaders)
      .send({ vatRatePercent: 0, cashierMaxDiscountPercent: 10 });

    await request(server)
      .post(`/api/v1/users/${harness.alpha.ownerId}/manager-pin`)
      .set(harness.alpha.authHeaders)
      .send({ managerPin });

    const cashierRes = await request(server)
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Warranty Cashier',
        email: `cashier-sn-${Date.now()}@alpha.fake`,
        password: 'PasswordCash123!',
        role: Role.CASHIER,
        branchIds: [harness.alpha.branchId],
      });
    expect(cashierRes.status).toBe(201);

    const loginRes = await request(server).post('/api/v1/auth/login').send({
      tenantSlug: harness.alpha.tenantSlug,
      email: cashierRes.body.data.email,
      password: 'PasswordCash123!',
    });
    expect(loginRes.status).toBe(200);
    cashierHeaders = {
      Authorization: `Bearer ${loginRes.body.data.tokens.accessToken}`,
    };

    const unitRes = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: 'pc' });
    unitId = unitRes.body.data.id;

    const supRes = await request(server)
      .post('/api/v1/purchasing/suppliers')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Mobile Distributor BD' });
    supplierId = supRes.body.data.id;

    const prodRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Galaxy X10 Smartphone',
        sku: `GX10-${suffix}`,
        unitId,
        costPricePaisa: 1_500_000,
        sellingPricePaisa: 2_000_000,
        vatRatePercent: 0,
        isSerialTracked: true,
        warrantyMonths: 12,
        warrantyTerms: '12 months manufacturer warranty excluding liquid/physical damage.',
      });
    expect(prodRes.status).toBe(201);
    expect(prodRes.body.data.isSerialTracked).toBe(true);
    expect(prodRes.body.data.warrantyMonths).toBe(12);
    phoneProductId = prodRes.body.data.id;

    customerPhone = `+88017${String(Date.now()).slice(-8)}`;
    const custRes = await request(server)
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Nadia Rahman',
        phone: customerPhone,
      });
    expect(custRes.status).toBe(201);
    customerId = custRes.body.data.id;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('receives serials on purchase, requires serial at POS, prevents double-sale, and puts returned serials back in stock', async () => {
    const server = app.getHttpServer();

    // 1. Purchase without matching serial count fails
    const badPurchase = await request(server)
      .post('/api/v1/purchasing/invoices')
      .set(harness.alpha.authHeaders)
      .send({
        supplierId,
        branchId: harness.alpha.branchId,
        invoiceNumber: `PINV-BAD-${suffix}`,
        items: [
          {
            productId: phoneProductId,
            quantity: 2,
            unitCostPaisa: 1_500_000,
            serialNumbers: [sn1],
          },
        ],
      });
    expect(badPurchase.status).toBe(400);

    // 2. Valid purchase with 3 serials (sn1, sn2, sn3)
    const goodPurchase = await request(server)
      .post('/api/v1/purchasing/invoices')
      .set(harness.alpha.authHeaders)
      .send({
        supplierId,
        branchId: harness.alpha.branchId,
        invoiceNumber: `PINV-SN-${suffix}`,
        items: [
          {
            productId: phoneProductId,
            quantity: 3,
            unitCostPaisa: 1_500_000,
            serialNumbers: [sn1, sn2, sn3],
          },
        ],
      });
    expect(goodPurchase.status).toBe(201);

    // 3. Available serials endpoint works for Cashier
    const availRes = await request(server)
      .get('/api/v1/inventory/serials/available')
      .query({ branchId: harness.alpha.branchId, productId: phoneProductId })
      .set(cashierHeaders);
    expect(availRes.status).toBe(200);
    expect(availRes.body.data.items.map((i: { serial_number: string }) => i.serial_number)).toEqual([
      sn1,
      sn2,
      sn3,
    ]);

    // 4. POS checkout without serial fails
    const missingSerialSale = await request(server)
      .post('/api/v1/sales')
      .set(cashierHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        items: [{ productId: phoneProductId, quantity: 1 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 2_000_000 }],
      });
    expect(missingSerialSale.status).toBe(400);

    // 5. POS checkout with sn1 succeeds and activates 12-month warranty
    const sale1Res = await request(server)
      .post('/api/v1/sales')
      .set(cashierHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        idempotencyKey: `sale-sn1-${suffix}`,
        items: [{ productId: phoneProductId, quantity: 1, serialNumbers: [sn1] }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 2_000_000 }],
      });
    expect(sale1Res.status).toBe(201);
    const sale1Id = sale1Res.body.data.id as string;
    const sale1ItemId = sale1Res.body.data.items[0].id as string;
    expect(sale1Res.body.data.items[0].serial_numbers).toEqual([sn1]);

    // Receipt HTML includes S/N
    const receiptRes = await request(server)
      .get(`/api/v1/sales/${sale1Id}/receipt`)
      .set(cashierHeaders);
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.text).toContain(sn1);

    // 6. No double-sale of sn1 (sequential)
    const doubleSaleRes = await request(server)
      .post('/api/v1/sales')
      .set(cashierHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        idempotencyKey: `sale-sn1-dup-${suffix}`,
        items: [{ productId: phoneProductId, quantity: 1, serialNumbers: [sn1] }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 2_000_000 }],
      });
    expect(doubleSaleRes.status).toBe(409);

    // 7. Concurrent double-sale race on sn2 -> strictly 1 succeeds, 1 fails
    const [raceA, raceB] = await Promise.all([
      request(server)
        .post('/api/v1/sales')
        .set(cashierHeaders)
        .send({
          branchId: harness.alpha.branchId,
          customerId,
          idempotencyKey: `race-a-${suffix}`,
          items: [{ productId: phoneProductId, quantity: 1, serialNumbers: [sn2] }],
          payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 2_000_000 }],
        }),
      request(server)
        .post('/api/v1/sales')
        .set(cashierHeaders)
        .send({
          branchId: harness.alpha.branchId,
          customerId,
          idempotencyKey: `race-b-${suffix}`,
          items: [{ productId: phoneProductId, quantity: 1, serialNumbers: [sn2] }],
          payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 2_000_000 }],
        }),
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    expect(raceStatuses).toEqual([201, 409]);

    // 8. Returning sale1 puts sn1 back IN_STOCK
    const returnRes = await request(server)
      .post(`/api/v1/sales/${sale1Id}/returns`)
      .set(harness.alpha.authHeaders)
      .send({
        items: [{ saleItemId: sale1ItemId, quantity: 1, serialNumbers: [sn1] }],
        reason: 'Customer changed mind',
        refundMethod: 'CASH',
      });
    expect(returnRes.status).toBe(201);
    expect(returnRes.body.data.items[0].serial_numbers).toEqual([sn1]);

    // Verify sn1 is back IN_STOCK and can be resold!
    const availAfterReturn = await request(server)
      .get('/api/v1/inventory/serials/available')
      .query({ branchId: harness.alpha.branchId, productId: phoneProductId })
      .set(cashierHeaders);
    expect(availAfterReturn.status).toBe(200);
    const availableNumbers = availAfterReturn.body.data.items.map(
      (i: { serial_number: string }) => i.serial_number,
    );
    expect(availableNumbers).toContain(sn1);
    expect(availableNumbers).toContain(sn3);
    expect(availableNumbers).not.toContain(sn2);

    // Resell sn1 to the customer
    const resellRes = await request(server)
      .post('/api/v1/sales')
      .set(cashierHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        idempotencyKey: `resell-sn1-${suffix}`,
        items: [{ productId: phoneProductId, quantity: 1, serialNumbers: [sn1] }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 2_000_000 }],
      });
    expect(resellRes.status).toBe(201);
  });

  it('supports warranty lookup by serial/phone, full claim workflow (repair & replace), and append-only serial timeline', async () => {
    const server = app.getHttpServer();

    // Intake sn4 manually for replacement testing
    const intakeRes = await request(server)
      .post('/api/v1/inventory/serials/intake')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId: phoneProductId,
        serialNumbers: [sn4],
        notes: 'Reserve replacement stock',
      });
    expect(intakeRes.status).toBe(201);
    expect(intakeRes.body.data.intakeCount).toBe(1);

    // 1. Lookup by customer phone finds sold serials with ACTIVE 12-month warranty
    const lookupByPhone = await request(server)
      .get('/api/v1/warranty/lookup')
      .query({ phone: customerPhone })
      .set(cashierHeaders);
    expect(lookupByPhone.status).toBe(200);
    expect(lookupByPhone.body.data.items.length).toBeGreaterThanOrEqual(2);
    const sn1Record = lookupByPhone.body.data.items.find(
      (s: { serial_number: string }) => s.serial_number === sn1,
    );
    expect(sn1Record).toBeDefined();
    expect(sn1Record.warrantyEvaluation.status).toBe('ACTIVE');
    expect(sn1Record.warrantyEvaluation.remainingDays).toBeGreaterThan(350);

    // 2. Cashier cannot manage claims (RBAC)
    const cashierClaimAttempt = await request(server)
      .post('/api/v1/warranty/claims')
      .set(cashierHeaders)
      .send({
        branchId: harness.alpha.branchId,
        serialNumber: sn1,
        issueDescription: 'Speaker crackling',
      });
    expect(cashierClaimAttempt.status).toBe(403);

    // 3. Full repair claim workflow on sn1: RECEIVED -> DIAGNOSED -> REPAIRED -> DELIVERED
    const createClaimRes = await request(server)
      .post('/api/v1/warranty/claims')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        serialNumber: sn1,
        issueDescription: 'Earpiece speaker crackling during calls',
      });
    expect(createClaimRes.status).toBe(201);
    const claim1Id = createClaimRes.body.data.id as string;
    expect(createClaimRes.body.data.status).toBe('RECEIVED');
    expect(createClaimRes.body.data.is_under_warranty).toBe(true);
    expect(createClaimRes.body.data.serial.status).toBe('IN_CLAIM');

    const diagnoseRes = await request(server)
      .post(`/api/v1/warranty/claims/${claim1Id}/diagnose`)
      .set(harness.alpha.authHeaders)
      .send({
        diagnosisNotes: 'Loose earpiece connector; covered under warranty',
        repairCostPaisa: 5000,
        partsCostPaisa: 12000,
        customerChargePaisa: 0,
      });
    expect(diagnoseRes.status).toBe(201);
    expect(diagnoseRes.body.data.status).toBe('DIAGNOSED');
    expect(Number(diagnoseRes.body.data.parts_cost_paisa)).toBe(12000);

    const repairRes = await request(server)
      .post(`/api/v1/warranty/claims/${claim1Id}/resolve`)
      .set(harness.alpha.authHeaders)
      .send({
        resolutionType: 'REPAIRED',
        resolutionNotes: 'Replaced earpiece flex module and tested audio',
        repairCostPaisa: 5000,
        partsCostPaisa: 15000,
        customerChargePaisa: 0,
      });
    expect(repairRes.status).toBe(201);
    expect(repairRes.body.data.status).toBe('REPAIRED');

    const deliverRes = await request(server)
      .post(`/api/v1/warranty/claims/${claim1Id}/deliver`)
      .set(harness.alpha.authHeaders)
      .send({
        resolutionNotes: 'Picked up by customer after QA verification',
      });
    expect(deliverRes.status).toBe(201);
    expect(deliverRes.body.data.status).toBe('DELIVERED');
    expect(deliverRes.body.data.serial.status).toBe('SOLD');

    // 4. Replacement claim workflow on sn2: RECEIVED -> REPLACED (with sn4) -> DELIVERED
    const claim2Res = await request(server)
      .post('/api/v1/warranty/claims')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        serialNumber: sn2,
        issueDescription: 'Motherboard dead on arrival',
      });
    expect(claim2Res.status).toBe(201);
    const claim2Id = claim2Res.body.data.id as string;

    const replaceRes = await request(server)
      .post(`/api/v1/warranty/claims/${claim2Id}/resolve`)
      .set(harness.alpha.authHeaders)
      .send({
        resolutionType: 'REPLACED',
        replacementSerialNumber: sn4,
        resolutionNotes: 'Swapped defective unit with new sealed unit',
      });
    expect(replaceRes.status).toBe(201);
    expect(replaceRes.body.data.status).toBe('REPLACED');
    expect(replaceRes.body.data.replacement_serial.serial_number).toBe(sn4);

    const deliver2Res = await request(server)
      .post(`/api/v1/warranty/claims/${claim2Id}/deliver`)
      .set(harness.alpha.authHeaders)
      .send({});
    expect(deliver2Res.status).toBe(201);
    expect(deliver2Res.body.data.status).toBe('DELIVERED');
    expect(deliver2Res.body.data.serial.status).toBe('REPLACED');

    // Verify sn4 is now SOLD and no longer in available stock
    const sn4TimelineRes = await request(server)
      .get(`/api/v1/warranty/serials/${sn4}/timeline`)
      .set(harness.alpha.authHeaders);
    expect(sn4TimelineRes.status).toBe(200);
    expect(sn4TimelineRes.body.data.status).toBe('SOLD');
    expect(sn4TimelineRes.body.data.warrantyEvaluation.status).toBe('ACTIVE');

    // 5. Verify complete serial history timeline on sn1:
    // PURCHASE_RECEIVED -> SOLD -> SALE_RETURNED -> SOLD -> CLAIM_RECEIVED -> CLAIM_DIAGNOSED -> CLAIM_REPAIRED -> CLAIM_DELIVERED
    const sn1TimelineRes = await request(server)
      .get(`/api/v1/warranty/serials/${sn1}/timeline`)
      .set(harness.alpha.authHeaders);
    expect(sn1TimelineRes.status).toBe(200);
    const events = sn1TimelineRes.body.data.history.map(
      (h: { event_type: string }) => h.event_type,
    );
    expect(events).toEqual([
      'PURCHASE_RECEIVED',
      'SOLD',
      'SALE_RETURNED',
      'SOLD',
      'CLAIM_RECEIVED',
      'CLAIM_DIAGNOSED',
      'CLAIM_REPAIRED',
      'CLAIM_DELIVERED',
    ]);

    // 6. Verify serial_history is append-only in Postgres
    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM serial_history WHERE tenant_id = '${harness.alpha.tenantId}'`),
    ).rejects.toThrow(/append-only/);
  });
});
