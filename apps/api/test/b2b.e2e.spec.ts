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

describe('Phase 23 Wholesale & B2B Documents (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;
  let prisma: PrismaService;

  let cashierHeaders: Record<string, string>;
  let unitId: string;
  let productId: string;
  let retailGroupId: string;
  let wholesaleGroupId: string;
  let dealerGroupId: string;
  let wholesaleCustomerId: string;
  let retailCustomerId: string;
  let priceListId: string;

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
    harness = await setupTenantIsolationHarness(app, `b2b-${Date.now()}`);
    const server = app.getHttpServer();

    // Ensure 0% default tenant VAT so B2B integer paisa math checks are exact
    const settingsRes = await request(server)
      .patch('/api/v1/tenants/settings')
      .set(harness.alpha.authHeaders)
      .send({ vatRatePercent: 0 });
    expect(settingsRes.status).toBe(200);

    // Create a Cashier user in Alpha to test RBAC boundaries
    const cashierRes = await request(server)
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Cashier B2B',
        email: `cashier-b2b-${Date.now()}@alpha.fake`,
        password: 'PasswordCash123!',
        role: Role.CASHIER,
        branchIds: [harness.alpha.branchId],
      });
    expect(cashierRes.status).toBe(201);

    const cashierLogin = await request(server).post('/api/v1/auth/login').send({
      tenantSlug: harness.alpha.tenantSlug,
      email: cashierRes.body.data.email,
      password: 'PasswordCash123!',
    });
    expect(cashierLogin.status).toBe(200);
    cashierHeaders = {
      Authorization: `Bearer ${cashierLogin.body.data.tokens.accessToken}`,
    };

    // Create unit + product + 30 units opening stock
    const unitRes = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Carton', code: 'ctn' });
    expect(unitRes.status).toBe(201);
    unitId = unitRes.body.data.id;

    const prodRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Bulk Cooking Oil Carton',
        sku: `B2B-OIL-${Date.now()}`,
        unitId,
        costPricePaisa: 80000,
        sellingPricePaisa: 100000, // Base 1,000.00 BDT
        vatRatePercent: 0,
        reorderLevel: 5,
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data.id;

    const openRes = await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId,
        quantity: 30,
        unitCostPaisa: 80000,
      });
    expect(openRes.status).toBe(201);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('creates Retail/Wholesale/Dealer customer groups and tiered price lists, and applies them in POS checkout', async () => {
    const server = app.getHttpServer();

    const retailRes = await request(server)
      .post('/api/v1/b2b/customer-groups')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Retail', code: 'RETAIL', defaultCreditTermsDays: 0, isDefault: true });
    expect(retailRes.status).toBe(201);
    retailGroupId = retailRes.body.data.id;

    const wholesaleRes = await request(server)
      .post('/api/v1/b2b/customer-groups')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Wholesale', code: 'WHOLESALE', defaultCreditTermsDays: 15 });
    expect(wholesaleRes.status).toBe(201);
    wholesaleGroupId = wholesaleRes.body.data.id;

    const dealerRes = await request(server)
      .post('/api/v1/b2b/customer-groups')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Dealer', code: 'DEALER', defaultCreditTermsDays: 30 });
    expect(dealerRes.status).toBe(201);
    dealerGroupId = dealerRes.body.data.id;
    expect(dealerGroupId).toBeTruthy();

    // Create tiered price list for Wholesale: qty 1+ = 950 BDT, qty 5+ = 900 BDT, qty 10+ = 850 BDT
    const plRes = await request(server)
      .post('/api/v1/b2b/price-lists')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Wholesale Tier 2026',
        customerGroupId: wholesaleGroupId,
        priority: 10,
        items: [
          { productId, minQty: 1, unitPricePaisa: 95000 },
          { productId, minQty: 5, unitPricePaisa: 90000 },
          { productId, minQty: 10, unitPricePaisa: 85000 },
        ],
      });
    expect(plRes.status).toBe(201);
    priceListId = plRes.body.data.id;

    // Create customers in Retail & Wholesale groups
    const rcRes = await request(server)
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Retail Walk Buyer',
        phone: '+8801711000001',
        customerGroupId: retailGroupId,
      });
    expect(rcRes.status).toBe(201);
    retailCustomerId = rcRes.body.data.id;

    const wcRes = await request(server)
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Dhaka Wholesale Mart',
        phone: '+8801711000002',
        email: 'buyer@dhakawholesale.fake',
        address: 'Moulvibazar, Dhaka',
        customerGroupId: wholesaleGroupId,
        creditLimitPaisa: 5000000,
      });
    expect(wcRes.status).toBe(201);
    wholesaleCustomerId = wcRes.body.data.id;

    // Price resolve check: Retail qty 6 -> 100000; Wholesale qty 6 -> 90000
    const resolveRetail = await request(server)
      .post('/api/v1/b2b/price-lists/resolve')
      .set(cashierHeaders)
      .send({ customerId: retailCustomerId, items: [{ productId, quantity: 6 }] });
    expect(resolveRetail.status).toBe(200);
    expect(resolveRetail.body.data.items[0].unitPricePaisa).toBe(100000);

    const resolveWholesale = await request(server)
      .post('/api/v1/b2b/price-lists/resolve')
      .set(cashierHeaders)
      .send({ customerId: wholesaleCustomerId, items: [{ productId, quantity: 6 }] });
    expect(resolveWholesale.status).toBe(200);
    expect(resolveWholesale.body.data.items[0].unitPricePaisa).toBe(90000);
    expect(resolveWholesale.body.data.items[0].appliedMinQty).toBe(5);

    // POS Sale for Wholesale customer with qty 5 -> picks 90000 * 5 = 450000 automatically
    const posSaleRes = await request(server)
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId: wholesaleCustomerId,
        idempotencyKey: `b2b-pos-tier-${Date.now()}`,
        items: [{ productId, quantity: 5 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 450000 }],
      });
    expect(posSaleRes.status).toBe(201);
    expect(Number(posSaleRes.body.data.total_paisa)).toBe(450000);
    expect(Number(posSaleRes.body.data.items[0].unit_price_paisa)).toBe(90000);
    // Remaining physical stock is now 30 - 5 = 25
  });

  it('supports Quotation lifecycle: create, send, public share link, PDF, expire, and convert to Sales Order', async () => {
    const server = app.getHttpServer();

    // 1. Create quotation for qty 10 -> picks 85000 tier = 850000 total
    const q1Res = await request(server)
      .post('/api/v1/b2b/quotations')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId: wholesaleCustomerId,
        creditTermsDays: 15,
        items: [{ productId, quantity: 10 }],
        notes: 'Wholesale Net 15 quote',
      });
    expect(q1Res.status).toBe(201);
    const quote1 = q1Res.body.data;
    expect(Number(quote1.total_paisa)).toBe(850000);

    // 2. Send quotation -> generates/keeps public token
    const sendRes = await request(server)
      .post(`/api/v1/b2b/quotations/${quote1.id}/send`)
      .set(harness.alpha.authHeaders)
      .send({ sendEmail: false });
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.status).toBe('SENT');
    const token = sendRes.body.data.public_token as string;
    expect(token).toBeTruthy();

    // 3. View public link WITHOUT authentication
    const pubRes = await request(server).get(`/api/v1/b2b/public/quotations/${token}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.quoteNumber).toBe(quote1.quote_number);
    expect(pubRes.body.data.totalPaisa).toBe(850000);

    // 4. Download quotation PDF
    const pdfRes = await request(server)
      .get(`/api/v1/b2b/quotations/${quote1.id}/pdf`)
      .set(harness.alpha.authHeaders);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).toString('utf8', 0, 4)).toBe('%PDF');

    // 5. Expire a second quotation and ensure conversion is rejected
    const q2Res = await request(server)
      .post('/api/v1/b2b/quotations')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId: wholesaleCustomerId,
        items: [{ productId, quantity: 2 }],
      });
    expect(q2Res.status).toBe(201);

    const expRes = await request(server)
      .post(`/api/v1/b2b/quotations/${q2Res.body.data.id}/expire`)
      .set(harness.alpha.authHeaders);
    expect(expRes.status).toBe(200);
    expect(expRes.body.data.status).toBe('EXPIRED');

    const convExpired = await request(server)
      .post(`/api/v1/b2b/quotations/${q2Res.body.data.id}/convert`)
      .set(harness.alpha.authHeaders)
      .send({});
    expect(convExpired.status).toBe(400);

    // 6. Convert quote1 to Sales Order -> reserves 10 units of stock!
    const convRes = await request(server)
      .post(`/api/v1/b2b/quotations/${quote1.id}/convert`)
      .set(harness.alpha.authHeaders)
      .send({});
    expect(convRes.status).toBe(201);
    const order = convRes.body.data;
    expect(order.status).toBe('CONFIRMED');
    expect(Number(order.items[0].reserved_quantity)).toBe(10);

    // Verify stock_levels: current = 25, reserved = 10 -> available = 15
    const level = await prisma.stockLevel.findFirst({
      where: {
        tenant_id: harness.alpha.tenantId,
        branch_id: harness.alpha.branchId,
        product_id: productId,
      },
    });
    expect(Number(level?.current_quantity)).toBe(25);
    expect(Number(level?.reserved_quantity)).toBe(10);

    // POS checkout for 16 units must FAIL because 10 of 25 are reserved (only 15 unreserved!)
    const posBlocked = await request(server)
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        idempotencyKey: `pos-blocked-reserved-${Date.now()}`,
        items: [{ productId, quantity: 16 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 1600000 }],
      });
    expect(posBlocked.status).toBe(400);
  });

  it('releases soft stock reservation when a sales order is cancelled', async () => {
    const server = app.getHttpServer();

    const orderRes = await request(server)
      .post('/api/v1/b2b/orders')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId: wholesaleCustomerId,
        items: [{ productId, quantity: 5 }],
      });
    expect(orderRes.status).toBe(201);
    const tempOrderId = orderRes.body.data.id;

    // Reserved should now be 10 (from previous order) + 5 = 15
    const levelDuring = await prisma.stockLevel.findFirst({
      where: {
        tenant_id: harness.alpha.tenantId,
        branch_id: harness.alpha.branchId,
        product_id: productId,
      },
    });
    expect(Number(levelDuring?.reserved_quantity)).toBe(15);

    const cancelRes = await request(server)
      .post(`/api/v1/b2b/orders/${tempOrderId}/cancel`)
      .set(harness.alpha.authHeaders)
      .send({ reason: 'Customer postponed order' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('CANCELLED');
    expect(Number(cancelRes.body.data.items[0].reserved_quantity)).toBe(0);

    // Reserved should return to 10
    const levelAfter = await prisma.stockLevel.findFirst({
      where: {
        tenant_id: harness.alpha.tenantId,
        branch_id: harness.alpha.branchId,
        product_id: productId,
      },
    });
    expect(Number(levelAfter?.reserved_quantity)).toBe(10);
  });

  it('dispatches partial delivery challans, blocks over-delivery (Invariant 5), invoices from challans without double-deducting stock, and feeds credit terms into due-aging', async () => {
    const server = app.getHttpServer();

    // Find the active CONFIRMED order (qty 10, price 85000, creditTermsDays 15)
    const listRes = await request(server)
      .get('/api/v1/b2b/orders?status=CONFIRMED')
      .set(harness.alpha.authHeaders);
    expect(listRes.status).toBe(200);
    const orderId = listRes.body.data[0].id as string;

    const detailRes = await request(server)
      .get(`/api/v1/b2b/orders/${orderId}`)
      .set(harness.alpha.authHeaders);
    expect(detailRes.status).toBe(200);
    const orderItemId = detailRes.body.data.items[0].id as string;

    // 1. Dispatch partial challan 1 for 4 units
    const dc1Res = await request(server)
      .post(`/api/v1/b2b/orders/${orderId}/challans`)
      .set(harness.alpha.authHeaders)
      .send({
        items: [{ salesOrderItemId: orderItemId, quantity: 4 }],
        driverName: 'Kamal',
        vehicleNumber: 'DHAKA-11-2233',
      });
    expect(dc1Res.status).toBe(201);
    const challan1 = dc1Res.body.data;
    expect(challan1.status).toBe('DISPATCHED');

    // Stock: physical 25 - 4 = 21, reserved 10 - 4 = 6
    const lvl1 = await prisma.stockLevel.findFirst({
      where: {
        tenant_id: harness.alpha.tenantId,
        branch_id: harness.alpha.branchId,
        product_id: productId,
      },
    });
    expect(Number(lvl1?.current_quantity)).toBe(21);
    expect(Number(lvl1?.reserved_quantity)).toBe(6);

    const orderMid = await request(server)
      .get(`/api/v1/b2b/orders/${orderId}`)
      .set(harness.alpha.authHeaders);
    expect(orderMid.body.data.status).toBe('PARTIALLY_DELIVERED');

    // 2. Reject over-delivery exceeding remaining 6 units (Invariant 5)
    const overDc = await request(server)
      .post(`/api/v1/b2b/orders/${orderId}/challans`)
      .set(harness.alpha.authHeaders)
      .send({ items: [{ salesOrderItemId: orderItemId, quantity: 7 }] });
    expect(overDc.status).toBe(400);

    // 3. Dispatch remaining 6 units in challan 2 -> order closes as DELIVERED
    const dc2Res = await request(server)
      .post(`/api/v1/b2b/orders/${orderId}/challans`)
      .set(harness.alpha.authHeaders)
      .send({ items: [{ salesOrderItemId: orderItemId, quantity: 6 }] });
    expect(dc2Res.status).toBe(201);
    const challan2 = dc2Res.body.data;

    const lvl2 = await prisma.stockLevel.findFirst({
      where: {
        tenant_id: harness.alpha.tenantId,
        branch_id: harness.alpha.branchId,
        product_id: productId,
      },
    });
    expect(Number(lvl2?.current_quantity)).toBe(15);
    expect(Number(lvl2?.reserved_quantity)).toBe(0);

    const orderDone = await request(server)
      .get(`/api/v1/b2b/orders/${orderId}`)
      .set(harness.alpha.authHeaders);
    expect(orderDone.body.data.status).toBe('DELIVERED');

    // Download challan PDF
    const dcPdf = await request(server)
      .get(`/api/v1/b2b/challans/${challan1.id}/pdf`)
      .set(harness.alpha.authHeaders);
    expect(dcPdf.status).toBe(200);
    expect(Buffer.from(dcPdf.body).toString('utf8', 0, 4)).toBe('%PDF');

    // 4. Partial invoice from challan 1 (bill 3 of 4 units) with Net 30 terms
    const challan1ItemId = challan1.items[0].id as string;
    const inv1Res = await request(server)
      .post('/api/v1/b2b/invoices/from-challans')
      .set(harness.alpha.authHeaders)
      .send({
        items: [{ deliveryChallanItemId: challan1ItemId, quantity: 3 }],
        creditTermsDays: 30,
      });
    expect(inv1Res.status).toBe(201);
    expect(Number(inv1Res.body.data.total_paisa)).toBe(255000); // 3 * 85000
    expect(inv1Res.body.data.is_b2b).toBe(true);
    expect(inv1Res.body.data.credit_terms_days).toBe(30);

    // Physical stock MUST still be 15 (not deducted twice!)
    const lvlAfterInv1 = await prisma.stockLevel.findFirst({
      where: {
        tenant_id: harness.alpha.tenantId,
        branch_id: harness.alpha.branchId,
        product_id: productId,
      },
    });
    expect(Number(lvlAfterInv1?.current_quantity)).toBe(15);

    const dc1AfterInv1 = await request(server)
      .get(`/api/v1/b2b/challans/${challan1.id}`)
      .set(harness.alpha.authHeaders);
    expect(dc1AfterInv1.body.data.status).toBe('PARTIALLY_INVOICED');

    // 5. Consolidated invoice of remaining challan 1 (1 unit) + all of challan 2 (6 units) = 7 * 85000 = 595000
    const inv2Res = await request(server)
      .post('/api/v1/b2b/invoices/from-challans')
      .set(harness.alpha.authHeaders)
      .send({
        challanIds: [challan1.id, challan2.id],
        creditTermsDays: 15,
      });
    expect(inv2Res.status).toBe(201);
    expect(Number(inv2Res.body.data.total_paisa)).toBe(595000);

    const dc1Final = await request(server)
      .get(`/api/v1/b2b/challans/${challan1.id}`)
      .set(harness.alpha.authHeaders);
    const dc2Final = await request(server)
      .get(`/api/v1/b2b/challans/${challan2.id}`)
      .set(harness.alpha.authHeaders);
    expect(dc1Final.body.data.status).toBe('INVOICED');
    expect(dc2Final.body.data.status).toBe('INVOICED');

    // Physical stock MUST still be 15!
    const lvlAfterInv2 = await prisma.stockLevel.findFirst({
      where: {
        tenant_id: harness.alpha.tenantId,
        branch_id: harness.alpha.branchId,
        product_id: productId,
      },
    });
    expect(Number(lvlAfterInv2?.current_quantity)).toBe(15);

    // 6. Check Customer Due Aging report: totalDue = 255000 + 595000 = 850000
    // Today both are within Net 15/30 terms -> notDueYetPaisa = 850000, overduePaisa = 0
    const agingToday = await request(server)
      .get(`/api/v1/customers/${wholesaleCustomerId}/aging`)
      .set(harness.alpha.authHeaders);
    expect(agingToday.status).toBe(200);
    expect(agingToday.body.data.aging.totalDuePaisa).toBe(850000);
    expect(agingToday.body.data.aging.notDueYetPaisa).toBe(850000);
    expect(agingToday.body.data.aging.overduePaisa).toBe(0);

    // As of +20 days: Net 15 invoice (595000) is 5 days past due, Net 30 invoice (255000) is still within terms!
    const plus20Days = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString();
    const aging20 = await request(server)
      .get(`/api/v1/customers/${wholesaleCustomerId}/aging?asOfDate=${encodeURIComponent(plus20Days)}`)
      .set(harness.alpha.authHeaders);
    expect(aging20.status).toBe(200);
    expect(aging20.body.data.aging.overduePaisa).toBe(595000);
    expect(aging20.body.data.aging.notDueYetPaisa).toBe(255000);
  });

  it('enforces RBAC and strict cross-tenant isolation across all B2B endpoints', async () => {
    const server = app.getHttpServer();

    // Cashier cannot manage customer groups, price lists, quotes, or orders
    const cashierGroup = await request(server)
      .post('/api/v1/b2b/customer-groups')
      .set(cashierHeaders)
      .send({ name: 'Hacker Group', code: 'HACK' });
    expect(cashierGroup.status).toBe(403);

    const cashierPl = await request(server)
      .post('/api/v1/b2b/price-lists')
      .set(cashierHeaders)
      .send({ name: 'Hacker List' });
    expect(cashierPl.status).toBe(403);

    // Tenant Beta cannot access Alpha's B2B records
    const betaGroup = await request(server)
      .get(`/api/v1/b2b/customer-groups/${wholesaleGroupId}`)
      .set(harness.beta.authHeaders);
    expect(betaGroup.status).toBe(404);

    const betaPl = await request(server)
      .get(`/api/v1/b2b/price-lists/${priceListId}`)
      .set(harness.beta.authHeaders);
    expect(betaPl.status).toBe(404);
  });
});
