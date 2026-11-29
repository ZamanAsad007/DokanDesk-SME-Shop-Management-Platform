import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { CustomerLedgerEntryType } from '@prisma/client';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor.js';
import {
  setupTenantIsolationHarness,
  TenantIsolationHarness,
} from './harness/tenant-isolation.harness.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { CustomersService } from '../src/customers/customers.service.js';
import { ApiErrorCode, Role } from '@dokandesk/shared';

describe('Customers & Due Ledger Module (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;
  let prisma: PrismaService;
  let customersService: CustomersService;

  let accountantToken: string;
  let storekeeperToken: string;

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
    customersService = app.get(CustomersService);
    harness = await setupTenantIsolationHarness(app, `cust-${Date.now()}`);

    // Create Accountant user for Tenant Alpha (CUSTOMERS_VIEW + DUES_COLLECT, no CUSTOMERS_MANAGE)
    const accRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Accountant',
        email: `acc-${Date.now()}@alpha.fake`,
        password: 'PasswordAcc123!',
        role: Role.ACCOUNTANT,
      });
    expect(accRes.status).toBe(201);

    const accLogin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      tenantSlug: harness.alpha.tenantSlug,
      email: accRes.body.data.email,
      password: 'PasswordAcc123!',
    });
    expect(accLogin.status).toBe(200);
    accountantToken = `Bearer ${accLogin.body.data.tokens.accessToken}`;

    // Create Storekeeper user for Tenant Alpha (no customer/due permissions)
    const skRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Storekeeper',
        email: `sk-${Date.now()}@alpha.fake`,
        password: 'PasswordStore123!',
        role: Role.STOREKEEPER,
      });
    expect(skRes.status).toBe(201);

    const skLogin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      tenantSlug: harness.alpha.tenantSlug,
      email: skRes.body.data.email,
      password: 'PasswordStore123!',
    });
    expect(skLogin.status).toBe(200);
    storekeeperToken = `Bearer ${skLogin.body.data.tokens.accessToken}`;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  // ================= 1. CUSTOMERS CRUD & CREDIT LIMITS =================

  let alphaCustomer1Id: string;
  let alphaCustomer2Id: string;
  let betaCustomerId: string;

  it('creates customers with credit limit & opening due and writes opening ledger row', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Hasan Traders',
        phone: '+8801700000111',
        email: 'hasan@example.fake',
        address: 'Nawabpur, Dhaka',
        notes: 'VIP credit buyer',
        creditLimitPaisa: 100000, // 1,000 BDT limit
        openingDuePaisa: 25000, // 250 BDT opening due
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBe('Hasan Traders');
    expect(Number(res.body.data.credit_limit_paisa)).toBe(100000);
    expect(Number(res.body.data.opening_due_paisa)).toBe(25000);
    expect(Number(res.body.data.current_due_paisa)).toBe(25000);
    alphaCustomer1Id = res.body.data.id;

    // Verify opening ledger entry
    const ledger = await request(app.getHttpServer())
      .get(`/api/v1/customers/${alphaCustomer1Id}/ledger`)
      .set(harness.alpha.authHeaders);

    expect(ledger.status).toBe(200);
    expect(ledger.body.data).toHaveLength(1);
    expect(ledger.body.data[0].type).toBe('ADJUSTMENT');
    expect(ledger.body.data[0].reference_type).toBe('OPENING_BALANCE');
    expect(Number(ledger.body.data[0].amount_paisa)).toBe(25000);
    expect(Number(ledger.body.data[0].balance_after_paisa)).toBe(25000);

    // Second customer with 0 opening due and 500 BDT credit limit
    const res2 = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Mina Store',
        phone: '+8801700000222',
        creditLimitPaisa: 50000,
      });
    expect(res2.status).toBe(201);
    expect(Number(res2.body.data.current_due_paisa)).toBe(0);
    alphaCustomer2Id = res2.body.data.id;

    // Tenant Beta can create a customer with the same phone
    const betaRes = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set(harness.beta.authHeaders)
      .send({
        name: 'Beta Buyer',
        phone: '+8801700000111',
        creditLimitPaisa: 200000,
        openingDuePaisa: 10000,
      });
    expect(betaRes.status).toBe(201);
    betaCustomerId = betaRes.body.data.id;
  });

  it('rejects duplicate customer phone within same tenant and supports search/filters', async () => {
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Another Hasan',
        phone: '+8801700000111',
      });
    expect(dupRes.status).toBe(409);

    const searchRes = await request(app.getHttpServer())
      .get('/api/v1/customers?search=Hasan&hasDue=true')
      .set(harness.alpha.authHeaders);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].id).toBe(alphaCustomer1Id);
  });

  it('updates customer details and credit limit, and handles hard vs soft delete', async () => {
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/customers/${alphaCustomer2Id}`)
      .set(harness.alpha.authHeaders)
      .send({ creditLimitPaisa: 75000, notes: 'Updated limit' });
    expect(patchRes.status).toBe(200);
    expect(Number(patchRes.body.data.credit_limit_paisa)).toBe(75000);

    // Delete customer with transactions -> soft deactivate
    const softDel = await request(app.getHttpServer())
      .delete(`/api/v1/customers/${alphaCustomer1Id}`)
      .set(harness.alpha.authHeaders);
    expect(softDel.status).toBe(200);
    expect(softDel.body.data.is_active).toBe(false);

    // Reactivate for subsequent tests
    const reactivate = await request(app.getHttpServer())
      .patch(`/api/v1/customers/${alphaCustomer1Id}`)
      .set(harness.alpha.authHeaders)
      .send({ isActive: true });
    expect(reactivate.status).toBe(200);
    expect(reactivate.body.data.is_active).toBe(true);

    // Create & hard delete customer with no transactions
    const temp = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Disposable Customer' });
    expect(temp.status).toBe(201);

    const hardDel = await request(app.getHttpServer())
      .delete(`/api/v1/customers/${temp.body.data.id}`)
      .set(harness.alpha.authHeaders);
    expect(hardDel.status).toBe(200);

    const afterDel = await request(app.getHttpServer())
      .get(`/api/v1/customers/${temp.body.data.id}`)
      .set(harness.alpha.authHeaders);
    expect(afterDel.status).toBe(404);
  });

  // ================= 2. CREDIT LIMIT & LEDGER APPENDING =================

  it('enforces credit limit when recording SALE_DUE via internal ledger helper', async () => {
    // alphaCustomer1Id has current due = 25,000, credit limit = 100,000
    // Adding 60,000 -> projected 85,000 <= 100,000 -> allowed
    const allowedResult = await prisma.$transaction(async (tx) => {
      return customersService.appendLedgerEntryInternal(tx, {
        tenantId: harness.alpha.tenantId,
        customerId: alphaCustomer1Id,
        branchId: harness.alpha.branchId,
        type: CustomerLedgerEntryType.SALE_DUE,
        amountPaisa: 60000,
        referenceType: 'SALE',
        referenceId: 'SALE-TEST-001',
        notes: 'Credit sale INV-001',
        userId: harness.alpha.ownerId,
      });
    });
    expect(Number(allowedResult.customer.current_due_paisa)).toBe(85000);

    // Adding 20,000 -> projected 105,000 > 100,000 -> rejected with CREDIT_LIMIT_EXCEEDED
    await expect(
      prisma.$transaction(async (tx) => {
        return customersService.appendLedgerEntryInternal(tx, {
          tenantId: harness.alpha.tenantId,
          customerId: alphaCustomer1Id,
          branchId: harness.alpha.branchId,
          type: CustomerLedgerEntryType.SALE_DUE,
          amountPaisa: 20000,
          referenceType: 'SALE',
          referenceId: 'SALE-TEST-002',
          notes: 'Over-limit sale',
          userId: harness.alpha.ownerId,
        });
      }),
    ).rejects.toMatchObject({
      response: {
        code: ApiErrorCode.CREDIT_LIMIT_EXCEEDED,
      },
    });

    // Verify due remains 85,000
    const cust = await request(app.getHttpServer())
      .get(`/api/v1/customers/${alphaCustomer1Id}`)
      .set(harness.alpha.authHeaders);
    expect(Number(cust.body.data.current_due_paisa)).toBe(85000);
  });

  // ================= 3. COLLECTION RULES & ADVANCE FLAG (INVARIANT 5) =================

  it('collects partial payment and blocks overpayment unless isAdvance=true (Invariant 5)', async () => {
    // Current due is 85,000. Try collecting 90,000 without isAdvance -> must fail
    const overpayBlocked = await request(app.getHttpServer())
      .post(`/api/v1/customers/${alphaCustomer1Id}/payments`)
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        amountPaisa: 90000,
        paymentMethod: 'CASH',
      });

    expect(overpayBlocked.status).toBe(400);
    expect(overpayBlocked.body.error.code).toBe(ApiErrorCode.INVALID_PAYMENT_SUM);

    // Collect valid partial payment of 35,000
    const partialRes = await request(app.getHttpServer())
      .post(`/api/v1/customers/${alphaCustomer1Id}/payments`)
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        amountPaisa: 35000,
        paymentMethod: 'MOBILE_MONEY',
        referenceNumber: 'BKASH-9988',
        notes: 'Partial baki collection',
      });

    expect(partialRes.status).toBe(201);
    expect(Number(partialRes.body.data.customer.current_due_paisa)).toBe(50000);
    expect(Number(partialRes.body.data.ledgerEntry.amount_paisa)).toBe(-35000);

    // Collect 60,000 with isAdvance: true on 50,000 due -> results in -10,000 (100 BDT advance)
    const advanceRes = await request(app.getHttpServer())
      .post('/api/v1/customers/payments')
      .set(harness.alpha.authHeaders)
      .send({
        customerId: alphaCustomer1Id,
        amountPaisa: 60000,
        paymentMethod: 'CASH',
        isAdvance: true,
        notes: 'Settlement + advance deposit',
      });

    expect(advanceRes.status).toBe(201);
    expect(Number(advanceRes.body.data.customer.current_due_paisa)).toBe(-10000);
    expect(advanceRes.body.data.payment.is_advance).toBe(true);

    // Subsequent payment without isAdvance on negative due (-10,000) must fail
    const zeroDuePay = await request(app.getHttpServer())
      .post(`/api/v1/customers/${alphaCustomer1Id}/payments`)
      .set(harness.alpha.authHeaders)
      .send({
        amountPaisa: 1000,
        paymentMethod: 'CASH',
      });
    expect(zeroDuePay.status).toBe(400);
    expect(zeroDuePay.body.error.code).toBe(ApiErrorCode.INVALID_PAYMENT_SUM);

    // List payments endpoint
    const listPayRes = await request(app.getHttpServer())
      .get(`/api/v1/customers/payments?customerId=${alphaCustomer1Id}`)
      .set(harness.alpha.authHeaders);
    expect(listPayRes.status).toBe(200);
    expect(listPayRes.body.data).toHaveLength(2);
  });

  // ================= 4. COMPENSATING ADJUSTMENT & APPEND-ONLY TRIGGER (INVARIANT 7) =================

  it('supports linked compensating adjustments and enforces Postgres append-only trigger', async () => {
    const ledgerBefore = await request(app.getHttpServer())
      .get(`/api/v1/customers/${alphaCustomer1Id}/ledger`)
      .set(harness.alpha.authHeaders);
    const targetEntryId = ledgerBefore.body.data[0].id;

    // Create compensating adjustment linked to parent entry
    const adjRes = await request(app.getHttpServer())
      .post(`/api/v1/customers/${alphaCustomer1Id}/adjustments`)
      .set(harness.alpha.authHeaders)
      .send({
        amountPaisa: 10000,
        parentEntryId: targetEntryId,
        notes: 'Reversing advance deposit back to zero',
      });

    expect(adjRes.status).toBe(201);
    expect(adjRes.body.data.entry.parent_entry_id).toBe(targetEntryId);
    expect(Number(adjRes.body.data.customer.current_due_paisa)).toBe(0);

    // Raw SQL UPDATE/DELETE on customer_ledger must be blocked by Postgres trigger
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE customer_ledger SET amount_paisa = 999999 WHERE id = '${targetEntryId}'`,
      ),
    ).rejects.toThrow(/append-only/);

    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM customer_ledger WHERE id = '${targetEntryId}'`),
    ).rejects.toThrow(/append-only/);
  });

  // ================= 5. DUE AGING QUERY (0-30, 31-60, 60+) & STATEMENT PDF =================

  it('calculates FIFO due aging (0-30, 31-60, 60+ days) and generates customer statement PDF', async () => {
    const asOf = new Date('2026-11-29T12:00:00Z');
    const daysAgo = (d: number) => new Date(asOf.getTime() - d * 24 * 60 * 60 * 1000);

    // Populate alphaCustomer2Id with historical ledger entries (75d, 45d, 10d, payment 5d)
    await prisma.$transaction(async (tx) => {
      await tx.customerLedger.create({
        data: {
          tenant_id: harness.alpha.tenantId,
          customer_id: alphaCustomer2Id,
          type: CustomerLedgerEntryType.SALE_DUE,
          amount_paisa: 15000n,
          balance_after_paisa: 15000n,
          reference_type: 'SALE',
          reference_id: 'OLD-INV-1',
          notes: 'Invoice 75 days ago',
          created_at: daysAgo(75),
        },
      });
      await tx.customerLedger.create({
        data: {
          tenant_id: harness.alpha.tenantId,
          customer_id: alphaCustomer2Id,
          type: CustomerLedgerEntryType.SALE_DUE,
          amount_paisa: 25000n,
          balance_after_paisa: 40000n,
          reference_type: 'SALE',
          reference_id: 'MID-INV-2',
          notes: 'Invoice 45 days ago',
          created_at: daysAgo(45),
        },
      });
      await tx.customerLedger.create({
        data: {
          tenant_id: harness.alpha.tenantId,
          customer_id: alphaCustomer2Id,
          type: CustomerLedgerEntryType.SALE_DUE,
          amount_paisa: 10000n,
          balance_after_paisa: 50000n,
          reference_type: 'SALE',
          reference_id: 'NEW-INV-3',
          notes: 'Invoice 10 days ago',
          created_at: daysAgo(10),
        },
      });
      await tx.customerLedger.create({
        data: {
          tenant_id: harness.alpha.tenantId,
          customer_id: alphaCustomer2Id,
          type: CustomerLedgerEntryType.PAYMENT,
          amount_paisa: -10000n,
          balance_after_paisa: 40000n,
          reference_type: 'CUSTOMER_PAYMENT',
          reference_id: 'PAY-OLD-1',
          notes: 'Partial payment 5 days ago',
          created_at: daysAgo(5),
        },
      });
      await tx.customer.update({
        where: { id: alphaCustomer2Id },
        data: { current_due_paisa: 40000n },
      });
    });

    // Check per-customer aging
    const agingRes = await request(app.getHttpServer())
      .get(`/api/v1/customers/${alphaCustomer2Id}/aging?asOfDate=${asOf.toISOString()}`)
      .set(harness.alpha.authHeaders);

    expect(agingRes.status).toBe(200);
    expect(agingRes.body.data.aging.days61PlusPaisa).toBe(5000); // 15,000 - 10,000 FIFO payment
    expect(agingRes.body.data.aging.days31To60Paisa).toBe(25000);
    expect(agingRes.body.data.aging.days0To30Paisa).toBe(10000);
    expect(agingRes.body.data.aging.totalDuePaisa).toBe(40000);

    // Check shop-wide aging report
    const shopAgingRes = await request(app.getHttpServer())
      .get(`/api/v1/customers/aging?asOfDate=${asOf.toISOString()}`)
      .set(harness.alpha.authHeaders);

    expect(shopAgingRes.status).toBe(200);
    expect(shopAgingRes.body.data.customerCount).toBe(1);
    expect(shopAgingRes.body.data.totalDuePaisa).toBe(40000);
    expect(shopAgingRes.body.data.totalDays61PlusPaisa).toBe(5000);
    expect(shopAgingRes.body.data.totalDays31To60Paisa).toBe(25000);
    expect(shopAgingRes.body.data.totalDays0To30Paisa).toBe(10000);

    // Check JSON statement with date filter (startDate = 50 days ago -> opening balance = 15,000)
    const startFilter = daysAgo(50).toISOString();
    const stmtJson = await request(app.getHttpServer())
      .get(
        `/api/v1/customers/${alphaCustomer2Id}/statement?startDate=${startFilter}&endDate=${asOf.toISOString()}`,
      )
      .set(harness.alpha.authHeaders);

    expect(stmtJson.status).toBe(200);
    expect(stmtJson.body.data.summary.openingBalancePaisa).toBe(15000);
    expect(stmtJson.body.data.summary.totalChargesPaisa).toBe(35000);
    expect(stmtJson.body.data.summary.totalCreditsPaisa).toBe(10000);
    expect(stmtJson.body.data.summary.closingBalancePaisa).toBe(40000);
    expect(stmtJson.body.data.entries).toHaveLength(3);

    // Check PDF statement download
    const pdfRes = await request(app.getHttpServer())
      .get(`/api/v1/customers/${alphaCustomer2Id}/statement/pdf`)
      .set(harness.alpha.authHeaders)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.headers['content-disposition']).toContain('attachment; filename="');
    expect(Buffer.isBuffer(pdfRes.body)).toBe(true);
    expect(pdfRes.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  // ================= 6. INVARIANT & CONCURRENCY TESTS =================

  it('verifies Invariant 5: customer.current_due_paisa === SUM(customer_ledger.amount_paisa)', async () => {
    const customers = await prisma.customer.findMany({
      where: { tenant_id: harness.alpha.tenantId },
    });

    for (const c of customers) {
      const agg = await prisma.customerLedger.aggregate({
        where: { tenant_id: harness.alpha.tenantId, customer_id: c.id },
        _sum: { amount_paisa: true },
      });
      const sum = agg._sum.amount_paisa ?? 0n;
      expect(c.current_due_paisa).toBe(sum);
    }
  });

  it('prevents concurrent overpayment race conditions under 10 parallel collections', async () => {
    // Create customer with 50,000 paisa due
    const custRes = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Concurrency Customer',
        openingDuePaisa: 50000,
      });
    expect(custRes.status).toBe(201);
    const cid = custRes.body.data.id;

    // Fire 10 parallel payments of 10,000 paisa each without isAdvance
    const requests = Array.from({ length: 10 }, (_, idx) =>
      request(app.getHttpServer())
        .post(`/api/v1/customers/${cid}/payments`)
        .set(harness.alpha.authHeaders)
        .send({
          amountPaisa: 10000,
          paymentMethod: 'CASH',
          notes: `Concurrent collection ${idx + 1}`,
        }),
    );

    const results = await Promise.all(requests);
    const succeeded = results.filter((r) => r.status === 201);
    const rejected = results.filter((r) => r.status === 400);

    expect(succeeded).toHaveLength(5);
    expect(rejected).toHaveLength(5);
    for (const r of rejected) {
      expect(r.body.error.code).toBe(ApiErrorCode.INVALID_PAYMENT_SUM);
    }

    // Final due must be exactly 0 and equal sum of ledger rows
    const finalCust = await prisma.customer.findUnique({ where: { id: cid } });
    const agg = await prisma.customerLedger.aggregate({
      where: { customer_id: cid },
      _sum: { amount_paisa: true },
    });
    expect(finalCust?.current_due_paisa).toBe(0n);
    expect(agg._sum.amount_paisa).toBe(0n);
  });

  // ================= 7. CROSS-TENANT ISOLATION & RBAC =================

  it('enforces strict cross-tenant isolation on all customer endpoints', async () => {
    // Beta cannot list Alpha customers
    const betaList = await request(app.getHttpServer())
      .get('/api/v1/customers')
      .set(harness.beta.authHeaders);
    expect(betaList.status).toBe(200);
    const ids = betaList.body.data.map((c: any) => c.id);
    expect(ids).toContain(betaCustomerId);
    expect(ids).not.toContain(alphaCustomer1Id);
    expect(ids).not.toContain(alphaCustomer2Id);

    // Beta gets 404 on Alpha customer endpoints
    const routes = [
      request(app.getHttpServer())
        .get(`/api/v1/customers/${alphaCustomer1Id}`)
        .set(harness.beta.authHeaders),
      request(app.getHttpServer())
        .patch(`/api/v1/customers/${alphaCustomer1Id}`)
        .set(harness.beta.authHeaders)
        .send({ name: 'Tampered' }),
      request(app.getHttpServer())
        .delete(`/api/v1/customers/${alphaCustomer1Id}`)
        .set(harness.beta.authHeaders),
      request(app.getHttpServer())
        .get(`/api/v1/customers/${alphaCustomer1Id}/ledger`)
        .set(harness.beta.authHeaders),
      request(app.getHttpServer())
        .get(`/api/v1/customers/${alphaCustomer1Id}/aging`)
        .set(harness.beta.authHeaders),
      request(app.getHttpServer())
        .get(`/api/v1/customers/${alphaCustomer1Id}/statement`)
        .set(harness.beta.authHeaders),
      request(app.getHttpServer())
        .get(`/api/v1/customers/${alphaCustomer1Id}/statement/pdf`)
        .set(harness.beta.authHeaders),
      request(app.getHttpServer())
        .post(`/api/v1/customers/${alphaCustomer1Id}/payments`)
        .set(harness.beta.authHeaders)
        .send({ amountPaisa: 1000, paymentMethod: 'CASH', isAdvance: true }),
      request(app.getHttpServer())
        .post(`/api/v1/customers/${alphaCustomer1Id}/adjustments`)
        .set(harness.beta.authHeaders)
        .send({ amountPaisa: 1000, notes: 'Cross-tenant hack' }),
    ];

    const responses = await Promise.all(routes);
    for (const r of responses) {
      expect(r.status).toBe(404);
    }
  });

  it('enforces RBAC permissions for Accountant and Storekeeper roles', async () => {
    // Storekeeper has NO customer or due permissions -> 403
    const skView = await request(app.getHttpServer())
      .get('/api/v1/customers')
      .set('Authorization', storekeeperToken);
    expect(skView.status).toBe(403);

    const skPay = await request(app.getHttpServer())
      .post(`/api/v1/customers/${alphaCustomer2Id}/payments`)
      .set('Authorization', storekeeperToken)
      .send({ amountPaisa: 1000, paymentMethod: 'CASH' });
    expect(skPay.status).toBe(403);

    // Accountant can view customers, aging, statement PDF, and collect due
    const accView = await request(app.getHttpServer())
      .get(`/api/v1/customers/${alphaCustomer2Id}/aging`)
      .set('Authorization', accountantToken);
    expect(accView.status).toBe(200);

    const accPay = await request(app.getHttpServer())
      .post(`/api/v1/customers/${alphaCustomer2Id}/payments`)
      .set('Authorization', accountantToken)
      .send({ amountPaisa: 5000, paymentMethod: 'CASH' });
    expect(accPay.status).toBe(201);

    // Accountant does NOT have CUSTOMERS_MANAGE -> 403 on create/update/delete/adjust
    const accCreate = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set('Authorization', accountantToken)
      .send({ name: 'Blocked Customer' });
    expect(accCreate.status).toBe(403);

    const accAdjust = await request(app.getHttpServer())
      .post(`/api/v1/customers/${alphaCustomer2Id}/adjustments`)
      .set('Authorization', accountantToken)
      .send({ amountPaisa: 1000, notes: 'Not permitted' });
    expect(accAdjust.status).toBe(403);
  });
});
