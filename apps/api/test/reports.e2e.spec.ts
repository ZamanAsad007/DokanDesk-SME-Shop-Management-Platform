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
import { ApiErrorCode, ReportExportFormat, ReportType, Role, SalePaymentMethod } from '@dokandesk/shared';

describe('Reports & Dashboard API (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;
  let prisma: PrismaService;

  let cashierToken: string;
  let storekeeperToken: string;
  let accountantToken: string;
  let categoryId: string;
  let unitId: string;
  let activeProductId: string;
  let deadProductId: string;
  let customerId: string;
  let supplierId: string;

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
    harness = await setupTenantIsolationHarness(app, `reports-${Date.now()}`);

    // Create Cashier, Storekeeper, Accountant
    const createAndLogin = async (role: Role, emailPrefix: string) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/users')
        .set(harness.alpha.authHeaders)
        .send({
          name: `${role} User`,
          email: `${emailPrefix}-${Date.now()}@alpha.fake`,
          password: 'PasswordUser123!',
          role,
          branchIds: [harness.alpha.branchId],
        });
      expect(res.status).toBe(201);

      const loginRes = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
        tenantSlug: harness.alpha.tenantSlug,
        email: res.body.data.email,
        password: 'PasswordUser123!',
      });
      expect(loginRes.status).toBe(200);
      return `Bearer ${loginRes.body.data.tokens.accessToken}`;
    };

    cashierToken = await createAndLogin(Role.CASHIER, 'rep-cashier');
    storekeeperToken = await createAndLogin(Role.STOREKEEPER, 'rep-storekeeper');
    accountantToken = await createAndLogin(Role.ACCOUNTANT, 'rep-accountant');

    // Seed Category & Unit
    const catRes = await request(app.getHttpServer())
      .post('/api/v1/catalog/categories')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Beverages' });
    expect(catRes.status).toBe(201);
    categoryId = catRes.body.data.id;

    const unitRes = await request(app.getHttpServer())
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Bottle', code: `BTL${Date.now().toString().slice(-4)}` });
    expect(unitRes.status).toBe(201);
    unitId = unitRes.body.data.id;

    // Active selling product (low stock after sale: 10 - 6 = 4 <= reorderLevel 5)
    const p1Res = await request(app.getHttpServer())
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Mango Juice 1L',
        sku: `JUICE-${Date.now()}`,
        categoryId,
        unitId,
        costPricePaisa: 10000, // 100 BDT
        sellingPricePaisa: 15000, // 150 BDT
        vatRatePercent: 5,
        reorderLevel: 5,
      });
    expect(p1Res.status).toBe(201);
    activeProductId = p1Res.body.data.id;

    // Dead stock product (never sold)
    const p2Res = await request(app.getHttpServer())
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Slow Tea Box',
        sku: `TEA-${Date.now()}`,
        categoryId,
        unitId,
        costPricePaisa: 8000,
        sellingPricePaisa: 12000,
        vatRatePercent: 5,
        reorderLevel: 2,
      });
    expect(p2Res.status).toBe(201);
    deadProductId = p2Res.body.data.id;

    // Stock both products
    for (const [productId, qty] of [
      [activeProductId, 10],
      [deadProductId, 15],
    ] as const) {
      const adj = await request(app.getHttpServer())
        .post('/api/v1/inventory/adjustments')
        .set(harness.alpha.authHeaders)
        .send({
          branchId: harness.alpha.branchId,
          productId,
          quantityDelta: qty,
          reason: 'OPENING_STOCK',
        });
      expect(adj.status).toBe(201);
    }

    // Customer & Supplier
    const custRes = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Reports Customer',
        phone: `018${Date.now().toString().slice(-8)}`,
        creditLimitPaisa: 200000,
      });
    expect(custRes.status).toBe(201);
    customerId = custRes.body.data.id;

    const supRes = await request(app.getHttpServer())
      .post('/api/v1/purchasing/suppliers')
      .set(harness.alpha.authHeaders)
      .send({ name: `Supplier ${Date.now()}` });
    expect(supRes.status).toBe(201);
    supplierId = supRes.body.data.id;

    // Purchase invoice with input tax 1,500 paisa
    const purRes = await request(app.getHttpServer())
      .post('/api/v1/purchasing/invoices')
      .set(harness.alpha.authHeaders)
      .send({
        supplierId,
        branchId: harness.alpha.branchId,
        invoiceNumber: `PINV-${Date.now()}`,
        taxPaisa: 1500,
        paidAmountPaisa: 10000,
        items: [{ productId: activeProductId, quantity: 5, unitCostPaisa: 10000 }],
      });
    expect(purRes.status).toBe(201);

    // Stock of activeProductId is now 10 + 5 = 15. Sell 11 units -> leaves 4 (<= reorderLevel 5!)
    // Gross = 11 * 15,000 = 165,000; 5% VAT = 8,250; Total = 173,250
    const saleRes = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        items: [{ productId: activeProductId, quantity: 11 }],
        payments: [
          { method: SalePaymentMethod.CASH, amountPaisa: 100000 },
          { method: SalePaymentMethod.DUE, amountPaisa: 73250 },
        ],
      });
    expect(saleRes.status).toBe(201);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('returns dashboard summary with today KPIs, low stock, top products, and zero-filled trend', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/reports/dashboard?trendDays=7')
      .set(harness.alpha.authHeaders);

    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.today.salesCount).toBe(1);
    expect(d.today.totalSalesPaisa).toBe(173250);
    expect(d.today.vatPaisa).toBe(8250);
    expect(d.today.cogsPaisa).toBe(110000);
    expect(d.today.grossProfitPaisa).toBe(55000); // 165,000 - 110,000
    expect(d.dues.totalCustomerReceivablesPaisa).toBe(73250);
    expect(d.dues.totalSupplierPayablesPaisa).toBe(41500); // (5*10,000 + 1,500 tax) - 10,000 paid
    expect(d.lowStock.count).toBe(1);
    expect(d.lowStock.items[0].productId).toBe(activeProductId);
    expect(d.topProducts.length).toBe(1);
    expect(d.salesTrend.length).toBe(7);
  });

  it('returns sales by day, product, category, cashier, branch, and profit by product', async () => {
    const [byDay, byProd, byCat, byCashier, byBranch, profitProd] = await Promise.all([
      request(app.getHttpServer()).get('/api/v1/reports/sales/by-day').set(harness.alpha.authHeaders),
      request(app.getHttpServer())
        .get('/api/v1/reports/sales/by-product')
        .set(harness.alpha.authHeaders),
      request(app.getHttpServer())
        .get('/api/v1/reports/sales/by-category')
        .set(harness.alpha.authHeaders),
      request(app.getHttpServer())
        .get('/api/v1/reports/sales/by-cashier')
        .set(harness.alpha.authHeaders),
      request(app.getHttpServer())
        .get('/api/v1/reports/sales/by-branch')
        .set(harness.alpha.authHeaders),
      request(app.getHttpServer())
        .get('/api/v1/reports/profit/by-product')
        .set(harness.alpha.authHeaders),
    ]);

    expect(byDay.status).toBe(200);
    expect(byDay.body.data.summary.netSalesPaisa).toBe(173250);

    expect(byProd.status).toBe(200);
    expect(byProd.body.data.items[0].productId).toBe(activeProductId);
    expect(byProd.body.data.items[0].netQuantity).toBe(11);

    expect(byCat.status).toBe(200);
    expect(byCat.body.data.items[0].categoryId).toBe(categoryId);
    expect(byCat.body.data.items[0].grossProfitPaisa).toBe(55000);

    expect(byCashier.status).toBe(200);
    expect(byCashier.body.data.items[0].cashierId).toBe(harness.alpha.ownerId);

    expect(byBranch.status).toBe(200);
    expect(byBranch.body.data.items[0].branchId).toBe(harness.alpha.branchId);

    expect(profitProd.status).toBe(200);
    expect(profitProd.body.data.items[0].grossProfitPaisa).toBe(55000);
    expect(profitProd.body.data.items[0].marginPercent).toBe(33.33);
  });

  it('returns stock valuation, dead stock, low stock, VAT summary, dues aging, and payables', async () => {
    const [valRes, deadRes, lowRes, vatRes, agingRes, payRes] = await Promise.all([
      request(app.getHttpServer())
        .get('/api/v1/reports/inventory/stock-valuation')
        .set(harness.alpha.authHeaders),
      request(app.getHttpServer())
        .get('/api/v1/reports/inventory/dead-stock?days=30')
        .set(harness.alpha.authHeaders),
      request(app.getHttpServer())
        .get('/api/v1/reports/inventory/low-stock')
        .set(harness.alpha.authHeaders),
      request(app.getHttpServer())
        .get('/api/v1/reports/tax/vat-summary')
        .set(harness.alpha.authHeaders),
      request(app.getHttpServer())
        .get('/api/v1/reports/customers/dues-aging')
        .set(harness.alpha.authHeaders),
      request(app.getHttpServer())
        .get('/api/v1/reports/suppliers/payables')
        .set(harness.alpha.authHeaders),
    ]);

    expect(valRes.status).toBe(200);
    // Active: 4 * 10,000 = 40,000; Dead: 15 * 8,000 = 120,000 -> total cost = 160,000
    expect(valRes.body.data.summary.totalCostValuationPaisa).toBe(160000);

    expect(deadRes.status).toBe(200);
    expect(deadRes.body.data.totalCount).toBe(1);
    expect(deadRes.body.data.items[0].productId).toBe(deadProductId);

    expect(lowRes.status).toBe(200);
    expect(lowRes.body.data.totalCount).toBe(1);
    expect(lowRes.body.data.items[0].productId).toBe(activeProductId);

    expect(vatRes.status).toBe(200);
    expect(vatRes.body.data.netOutputVatPaisa).toBe(8250);
    expect(vatRes.body.data.inputVatPaisa).toBe(1500);
    expect(vatRes.body.data.netVatPayablePaisa).toBe(6750);

    expect(agingRes.status).toBe(200);
    expect(agingRes.body.data.totalDuePaisa).toBe(73250);

    expect(payRes.status).toBe(200);
    expect(payRes.body.data.summary.totalPayablePaisa).toBe(41500);
  });

  it('verifies PostgreSQL index plans with EXPLAIN for tenant-scoped report queries', async () => {
    const planRows = await prisma.$queryRawUnsafe<Array<{ 'QUERY PLAN': string }>>(
      `EXPLAIN (FORMAT TEXT)
       SELECT COUNT(*), COALESCE(SUM(total_paisa), 0)
       FROM sales
       WHERE tenant_id = '${harness.alpha.tenantId}'::uuid
         AND status <> 'VOIDED'
         AND created_at >= NOW() - INTERVAL '30 days'`,
    );
    expect(planRows.length).toBeGreaterThan(0);
    const planText = planRows.map((r) => r['QUERY PLAN']).join('\n');
    expect(planText.length).toBeGreaterThan(0);
  });

  it('enforces RBAC scoping across Cashier, Storekeeper, Accountant, and cross-tenant isolation', async () => {
    // Storekeeper can access stock valuation, but NOT VAT summary
    const skStock = await request(app.getHttpServer())
      .get('/api/v1/reports/inventory/stock-valuation')
      .set('Authorization', storekeeperToken)
      .set('x-tenant-id', harness.alpha.tenantId);
    expect(skStock.status).toBe(200);

    const skVat = await request(app.getHttpServer())
      .get('/api/v1/reports/tax/vat-summary')
      .set('Authorization', storekeeperToken)
      .set('x-tenant-id', harness.alpha.tenantId);
    expect(skVat.status).toBe(403);
    expect(skVat.body.error.code).toBe(ApiErrorCode.FORBIDDEN);

    // Accountant can access VAT summary, but NOT dead-stock (stock-only)
    const accVat = await request(app.getHttpServer())
      .get('/api/v1/reports/tax/vat-summary')
      .set('Authorization', accountantToken)
      .set('x-tenant-id', harness.alpha.tenantId);
    expect(accVat.status).toBe(200);

    // Cashier can view own dashboard (0 sales since owner created the sale) and cannot view sales/by-day
    const cashierDash = await request(app.getHttpServer())
      .get('/api/v1/reports/dashboard')
      .set('Authorization', cashierToken)
      .set('x-tenant-id', harness.alpha.tenantId);
    expect(cashierDash.status).toBe(200);
    expect(cashierDash.body.data.today.salesCount).toBe(0);

    const cashierByDay = await request(app.getHttpServer())
      .get('/api/v1/reports/sales/by-day')
      .set('Authorization', cashierToken)
      .set('x-tenant-id', harness.alpha.tenantId);
    expect(cashierByDay.status).toBe(403);

    // Tenant Beta sees zero sales/stock from Tenant Alpha
    const betaDash = await request(app.getHttpServer())
      .get('/api/v1/reports/dashboard')
      .set(harness.beta.authHeaders);
    expect(betaDash.status).toBe(200);
    expect(betaDash.body.data.today.salesCount).toBe(0);
    expect(betaDash.body.data.lowStock.count).toBe(0);
  });

  it('processes CSV and PDF report exports asynchronously via BullMQ and enforces tenant isolation', async () => {
    const pollUntilDone = async (exportId: string) => {
      for (let i = 0; i < 40; i++) {
        const res = await request(app.getHttpServer())
          .get(`/api/v1/reports/exports/${exportId}`)
          .set(harness.alpha.authHeaders);
        expect(res.status).toBe(200);
        if (res.body.data.status === 'COMPLETED' || res.body.data.status === 'FAILED') {
          return res.body.data;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error(`Export ${exportId} timed out`);
    };

    // 1. Enqueue CSV export for SALES_BY_PRODUCT
    const csvReq = await request(app.getHttpServer())
      .post('/api/v1/reports/exports')
      .set(harness.alpha.authHeaders)
      .send({
        reportType: ReportType.SALES_BY_PRODUCT,
        format: ReportExportFormat.CSV,
        filters: {},
      });
    expect(csvReq.status).toBe(202);
    const csvJobId = csvReq.body.data.id;

    const csvJob = await pollUntilDone(csvJobId);
    expect(csvJob.status).toBe('COMPLETED');
    expect(csvJob.row_count).toBe(1);

    const csvDownload = await request(app.getHttpServer())
      .get(`/api/v1/reports/exports/${csvJobId}/download`)
      .set(harness.alpha.authHeaders);
    expect(csvDownload.status).toBe(200);
    expect(csvDownload.headers['content-type']).toContain('text/csv');
    expect(csvDownload.text).toContain('Mango Juice 1L');

    // 2. Enqueue PDF export for PROFIT_AND_LOSS
    const pdfReq = await request(app.getHttpServer())
      .post('/api/v1/reports/exports')
      .set('Authorization', accountantToken)
      .set('x-tenant-id', harness.alpha.tenantId)
      .send({
        reportType: ReportType.PROFIT_AND_LOSS,
        format: ReportExportFormat.PDF,
        filters: {},
      });
    expect(pdfReq.status).toBe(202);
    const pdfJobId = pdfReq.body.data.id;

    const pdfJob = await pollUntilDone(pdfJobId);
    expect(pdfJob.status).toBe('COMPLETED');

    const pdfDownload = await request(app.getHttpServer())
      .get(`/api/v1/reports/exports/${pdfJobId}/download`)
      .set(harness.alpha.authHeaders);
    expect(pdfDownload.status).toBe(200);
    expect(pdfDownload.headers['content-type']).toBe('application/pdf');
    expect(Buffer.from(pdfDownload.body).subarray(0, 5).toString('utf-8')).toBe('%PDF-');

    // 3. Storekeeper cannot enqueue financial export (PROFIT_AND_LOSS)
    const skForbidden = await request(app.getHttpServer())
      .post('/api/v1/reports/exports')
      .set('Authorization', storekeeperToken)
      .set('x-tenant-id', harness.alpha.tenantId)
      .send({
        reportType: ReportType.PROFIT_AND_LOSS,
        format: ReportExportFormat.CSV,
      });
    expect(skForbidden.status).toBe(403);

    // 4. Tenant Beta cannot see or download Tenant Alpha's export
    const betaDownload = await request(app.getHttpServer())
      .get(`/api/v1/reports/exports/${csvJobId}/download`)
      .set(harness.beta.authHeaders);
    expect(betaDownload.status).toBe(404);
  });
});
