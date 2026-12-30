import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import {
  setupTenantIsolationHarness,
  type TenantIsolationHarness,
} from './harness/tenant-isolation.harness.js';
import {
  CodDisputeStatus,
  CodStatus,
  CourierProviderCode,
  JournalEntrySource,
  MoneyAccountType,
  OnlineOrderSource,
  OnlineOrderStatus,
  Role,
  ShipmentStatus,
} from '@dokandesk/shared';

describe('Social Commerce, Public Catalog, Couriers, RTO & COD Reconciliation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let harness: TenantIsolationHarness;

  let unitId: string;
  let categoryId: string;
  let productId: string;
  let bankAccountId: string;

  let publicOrderId: string;
  let publicOrderToken: string;
  let deliveredShipmentId: string;
  let rtoOrderId: string;
  let rtoShipmentId: string;
  let mismatchShipmentId: string;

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
    harness = await setupTenantIsolationHarness(app, `p29-${Date.now()}`);
    const server = app.getHttpServer();

    const unitRes = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: 'PCS' });
    expect(unitRes.status).toBe(201);
    unitId = unitRes.body.data.id;

    const catRes = await request(server)
      .post('/api/v1/catalog/categories')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Apparel' });
    expect(catRes.status).toBe(201);
    categoryId = catRes.body.data.id;

    const prodRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Premium Cotton Panjabi',
        sku: `PNJ-${Date.now()}`,
        unitId,
        categoryId,
        costPricePaisa: 60_000,
        sellingPricePaisa: 100_000,
        vatRatePercent: 0,
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data.id;

    const stockRes = await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId,
        quantity: 20,
        unitCostPaisa: 60_000,
      });
    expect(stockRes.status).toBe(201);

    const bankRes = await request(server)
      .post('/api/v1/accounts/money-accounts')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Courier Settlement Bank',
        type: MoneyAccountType.BANK,
        openingBalancePaisa: 0,
      });
    expect(bankRes.status).toBe(201);
    bankAccountId = bankRes.body.data.id;
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('serves public catalog without leaking cost prices and blocks honeypot bots', async () => {
    const server = app.getHttpServer();

    const catalogRes = await request(server)
      .get(`/api/v1/public/catalog/${harness.alpha.tenantSlug}`)
      .query({ search: 'Panjabi' });
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.body.data.shop.slug).toBe(harness.alpha.tenantSlug);
    expect(catalogRes.body.data.items.length).toBe(1);
    const item = catalogRes.body.data.items[0];
    expect(item.name).toBe('Premium Cotton Panjabi');
    expect(item.sellingPricePaisa).toBe(100_000);
    expect(item.availableQty).toBe(20);
    expect(item.cost_price).toBeUndefined();
    expect(item.costPricePaisa).toBeUndefined();

    // Honeypot bot attempt rejected
    const botRes = await request(server)
      .post(`/api/v1/public/catalog/${harness.alpha.tenantSlug}/orders`)
      .send({
        customerName: 'Spam Bot',
        customerPhone: '01700000099',
        deliveryAddress: 'Bot Street 123',
        website: 'https://spam-links.example',
        items: [{ productId, quantity: 1 }],
      });
    expect(botRes.status).toBe(400);

    // Valid public order request
    const orderRes = await request(server)
      .post(`/api/v1/public/catalog/${harness.alpha.tenantSlug}/orders`)
      .send({
        customerName: 'Tariq Mahmud',
        customerPhone: '01700000001',
        deliveryAddress: 'Road 7, Block C, Mirpur, Dhaka',
        deliveryArea: 'Dhaka North',
        notes: 'Deliver after 5 PM',
        items: [{ productId, quantity: 2 }],
      });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.data.orderNumber).toMatch(/^ONL-/);
    expect(orderRes.body.data.vatPaisa).toBe(15_000);
    expect(orderRes.body.data.totalPaisa).toBe(215_000);
    publicOrderToken = orderRes.body.data.publicToken;

    // Public order status check masks phone number and has no PII in URL
    const statusRes = await request(server).get(`/api/v1/public/orders/${publicOrderToken}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.status).toBe(OnlineOrderStatus.PENDING);
    expect(statusRes.body.data.maskedPhone).not.toBe('01700000001');
  });

  it('manages online orders inbox: confirm, edit, convert to invoice, and cancel', async () => {
    const server = app.getHttpServer();

    const listRes = await request(server)
      .get('/api/v1/commerce/orders')
      .set(harness.alpha.authHeaders);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.length).toBe(1);
    publicOrderId = listRes.body.data[0].id;

    // Confirm
    const confirmRes = await request(server)
      .post(`/api/v1/commerce/orders/${publicOrderId}/confirm`)
      .set(harness.alpha.authHeaders);
    expect(confirmRes.status).toBe(201);
    expect(confirmRes.body.data.status).toBe(OnlineOrderStatus.CONFIRMED);

    // Edit delivery charge & quantity
    const editRes = await request(server)
      .patch(`/api/v1/commerce/orders/${publicOrderId}`)
      .set(harness.alpha.authHeaders)
      .send({
        deliveryChargePaisa: 6_000,
        items: [{ productId, quantity: 2 }],
      });
    expect(editRes.status).toBe(200);
    expect(Number(editRes.body.data.delivery_charge_paisa)).toBe(6_000);
    expect(Number(editRes.body.data.total_paisa)).toBe(221_000);

    // Convert to invoice (COD default -> DUE)
    const invRes = await request(server)
      .post(`/api/v1/commerce/orders/${publicOrderId}/convert-to-invoice`)
      .set(harness.alpha.authHeaders)
      .send({});
    expect(invRes.status).toBe(201);
    expect(invRes.body.data.status).toBe(OnlineOrderStatus.INVOICED);
    expect(invRes.body.data.sale_id).toBeTruthy();
    expect(Number(invRes.body.data.sale.due_paisa)).toBe(221_000);

    // Verify stock deducted from 20 -> 18
    const stockCheck = await prisma.stockLevel.findFirst({
      where: { tenant_id: harness.alpha.tenantId, branch_id: harness.alpha.branchId, product_id: productId },
    });
    expect(Number(stockCheck?.current_quantity)).toBe(18);

    // Create manual Facebook order and cancel it
    const fbRes = await request(server)
      .post('/api/v1/commerce/orders')
      .set(harness.alpha.authHeaders)
      .send({
        source: OnlineOrderSource.FACEBOOK,
        customerName: 'Nadia Islam',
        customerPhone: '01700000002',
        deliveryAddress: 'Chattogram',
        items: [{ productId, quantity: 1 }],
      });
    expect(fbRes.status).toBe(201);
    const fbOrderId = fbRes.body.data.id;

    const cancelRes = await request(server)
      .post(`/api/v1/commerce/orders/${fbOrderId}/cancel`)
      .set(harness.alpha.authHeaders)
      .send({ reason: 'Customer changed mind' });
    expect(cancelRes.status).toBe(201);
    expect(cancelRes.body.data.status).toBe(OnlineOrderStatus.CANCELLED);

    const convertCancelled = await request(server)
      .post(`/api/v1/commerce/orders/${fbOrderId}/convert-to-invoice`)
      .set(harness.alpha.authHeaders)
      .send({});
    expect(convertCancelled.status).toBe(409);
  });

  it('creates courier shipment, validates signed webhooks, and tracks delivery lifecycle', async () => {
    const server = app.getHttpServer();

    // Configure Steadfast mock with webhook secret
    const webhookSecret = 'test-courier-webhook-secret';
    const cfgRes = await request(server)
      .post('/api/v1/commerce/providers/config')
      .set(harness.alpha.authHeaders)
      .send({
        providerCode: CourierProviderCode.STEADFAST_MOCK,
        displayName: 'Steadfast Express',
        isActive: true,
        defaultChargePaisa: 6_000,
        webhookSecret,
      });
    expect(cfgRes.status).toBe(201);

    const shipRes = await request(server)
      .post('/api/v1/commerce/shipments')
      .set(harness.alpha.authHeaders)
      .send({
        onlineOrderId: publicOrderId,
        providerCode: CourierProviderCode.STEADFAST_MOCK,
      });
    expect(shipRes.status).toBe(201);
    deliveredShipmentId = shipRes.body.data.id;
    const trackingCode = shipRes.body.data.tracking_code;
    expect(shipRes.body.data.status).toBe(ShipmentStatus.PENDING);
    expect(shipRes.body.data.cod_status).toBe(CodStatus.PENDING_COLLECTION);
    expect(Number(shipRes.body.data.cod_expected_paisa)).toBe(221_000);

    // Invalid webhook signature rejected
    const badSigPayload = { trackingCode, status: 'picked' };
    const badSigRes = await request(server)
      .post(`/api/v1/commerce/webhooks/courier/${CourierProviderCode.STEADFAST_MOCK}`)
      .set('x-webhook-signature', 'invalid-sig')
      .send(badSigPayload);
    expect(badSigRes.status).toBe(401);

    // Signed webhook advances PENDING -> PICKED
    const bodyStr = JSON.stringify(badSigPayload);
    const sig = createHmac('sha256', webhookSecret).update(bodyStr).digest('hex');
    const pickedRes = await request(server)
      .post(`/api/v1/commerce/webhooks/courier/${CourierProviderCode.STEADFAST_MOCK}`)
      .set('x-webhook-signature', sig)
      .send(badSigPayload);
    expect(pickedRes.status).toBe(201);
    expect(pickedRes.body.data.status).toBe(ShipmentStatus.PICKED);

    // Simulate IN_TRANSIT -> DELIVERED
    const transitRes = await request(server)
      .post(`/api/v1/commerce/shipments/${deliveredShipmentId}/simulate-webhook`)
      .set(harness.alpha.authHeaders)
      .send({ status: ShipmentStatus.IN_TRANSIT });
    expect(transitRes.status).toBe(201);
    expect(transitRes.body.data.status).toBe(ShipmentStatus.IN_TRANSIT);

    const deliverRes = await request(server)
      .post(`/api/v1/commerce/shipments/${deliveredShipmentId}/simulate-webhook`)
      .set(harness.alpha.authHeaders)
      .send({ status: ShipmentStatus.DELIVERED, codCollectedPaisa: 221_000 });
    expect(deliverRes.status).toBe(201);
    expect(deliverRes.body.data.status).toBe(ShipmentStatus.DELIVERED);
    expect(deliverRes.body.data.cod_status).toBe(CodStatus.COLLECTED);
    expect(Number(deliverRes.body.data.cod_collected_paisa)).toBe(221_000);
    expect(deliverRes.body.data.events.length).toBe(4);
  });

  it('restocks inventory and reverses accounting on Return-to-Origin (RTO) idempotently', async () => {
    const server = app.getHttpServer();

    const orderRes = await request(server)
      .post('/api/v1/commerce/orders')
      .set(harness.alpha.authHeaders)
      .send({
        source: OnlineOrderSource.WHATSAPP,
        customerName: 'RTO Test Buyer',
        customerPhone: '01700000003',
        deliveryAddress: 'Sylhet',
        items: [{ productId, quantity: 3 }],
      });
    expect(orderRes.status).toBe(201);
    rtoOrderId = orderRes.body.data.id;

    const invRes = await request(server)
      .post(`/api/v1/commerce/orders/${rtoOrderId}/convert-to-invoice`)
      .set(harness.alpha.authHeaders)
      .send({});
    expect(invRes.status).toBe(201);

    // Stock: 18 -> 15
    let stockLevel = await prisma.stockLevel.findFirst({
      where: { tenant_id: harness.alpha.tenantId, branch_id: harness.alpha.branchId, product_id: productId },
    });
    expect(Number(stockLevel?.current_quantity)).toBe(15);

    const shipRes = await request(server)
      .post('/api/v1/commerce/shipments')
      .set(harness.alpha.authHeaders)
      .send({
        onlineOrderId: rtoOrderId,
        providerCode: CourierProviderCode.PATHAO_MOCK,
      });
    expect(shipRes.status).toBe(201);
    rtoShipmentId = shipRes.body.data.id;

    await request(server)
      .post(`/api/v1/commerce/shipments/${rtoShipmentId}/simulate-webhook`)
      .set(harness.alpha.authHeaders)
      .send({ status: ShipmentStatus.IN_TRANSIT });

    const rtoRes = await request(server)
      .post(`/api/v1/commerce/shipments/${rtoShipmentId}/simulate-webhook`)
      .set(harness.alpha.authHeaders)
      .send({ status: ShipmentStatus.RETURNED, notes: 'Customer unreachable' });
    expect(rtoRes.status).toBe(201);
    expect(rtoRes.body.data.status).toBe(ShipmentStatus.RETURNED);
    expect(rtoRes.body.data.cod_status).toBe(CodStatus.CANCELLED);
    expect(rtoRes.body.data.rto_restocked_at).toBeTruthy();
    expect(rtoRes.body.data.rto_sale_return_id).toBeTruthy();
    expect(rtoRes.body.data.sale.status).toBe('RETURNED');

    // Stock restored back 15 -> 18
    stockLevel = await prisma.stockLevel.findFirst({
      where: { tenant_id: harness.alpha.tenantId, branch_id: harness.alpha.branchId, product_id: productId },
    });
    expect(Number(stockLevel?.current_quantity)).toBe(18);

    // Duplicate RETURNED event does NOT restock twice
    const dupRtoRes = await request(server)
      .post(`/api/v1/commerce/shipments/${rtoShipmentId}/simulate-webhook`)
      .set(harness.alpha.authHeaders)
      .send({ status: ShipmentStatus.RETURNED });
    expect(dupRtoRes.status).toBe(201);

    stockLevel = await prisma.stockLevel.findFirst({
      where: { tenant_id: harness.alpha.tenantId, branch_id: harness.alpha.branchId, product_id: productId },
    });
    expect(Number(stockLevel?.current_quantity)).toBe(18);
  });

  it('tracks COD remittance into MoneyAccount, posts balanced journal, and manages disputes', async () => {
    const server = app.getHttpServer();

    // 1. Record COD remittance for deliveredShipmentId (221,000 gross - 6,000 fee = 215,000 net)
    const remitRes = await request(server)
      .post('/api/v1/commerce/cod/remittances')
      .set(harness.alpha.authHeaders)
      .send({
        providerCode: CourierProviderCode.STEADFAST_MOCK,
        moneyAccountId: bankAccountId,
        referenceNumber: 'SF-PAYOUT-001',
        items: [
          {
            shipmentId: deliveredShipmentId,
            remittedPaisa: 221_000,
            courierFeePaisa: 6_000,
          },
        ],
      });
    expect(remitRes.status).toBe(201);
    expect(Number(remitRes.body.data.gross_cod_paisa)).toBe(221_000);
    expect(Number(remitRes.body.data.courier_fee_paisa)).toBe(6_000);
    expect(Number(remitRes.body.data.net_received_paisa)).toBe(215_000);

    // Verify Bank MoneyAccount balance increased by 215,000
    const acct = await prisma.moneyAccount.findUnique({ where: { id: bankAccountId } });
    expect(Number(acct?.current_balance_paisa)).toBe(215_000);

    // Verify balanced COD_REMITTANCE journal entry posted
    const journal = await prisma.journalEntry.findFirst({
      where: {
        tenant_id: harness.alpha.tenantId,
        source: JournalEntrySource.COD_REMITTANCE,
        reference_id: remitRes.body.data.id,
      },
      include: { lines: true },
    });
    expect(journal).toBeTruthy();
    const debitSum = journal!.lines.reduce((s, l) => s + Number(l.debit_paisa), 0);
    const creditSum = journal!.lines.reduce((s, l) => s + Number(l.credit_paisa), 0);
    expect(debitSum).toBe(221_000);
    expect(creditSum).toBe(221_000);

    // 2. Short-collection mismatch triggers auto-dispute and appears in reconciliation view
    const o3Res = await request(server)
      .post('/api/v1/commerce/orders')
      .set(harness.alpha.authHeaders)
      .send({
        source: OnlineOrderSource.INSTAGRAM,
        customerName: 'Dispute Buyer',
        customerPhone: '01700000004',
        deliveryAddress: 'Khulna',
        items: [{ productId, quantity: 1 }],
      });
    expect(o3Res.status).toBe(201);
    await request(server)
      .post(`/api/v1/commerce/orders/${o3Res.body.data.id}/convert-to-invoice`)
      .set(harness.alpha.authHeaders)
      .send({});

    const s3Res = await request(server)
      .post('/api/v1/commerce/shipments')
      .set(harness.alpha.authHeaders)
      .send({
        onlineOrderId: o3Res.body.data.id,
        providerCode: CourierProviderCode.SELF_DELIVERY,
      });
    expect(s3Res.status).toBe(201);
    mismatchShipmentId = s3Res.body.data.id;

    // Delivered with 95,000 instead of expected 100,000 -> auto-flagged DISPUTED
    const shortDeliverRes = await request(server)
      .post(`/api/v1/commerce/shipments/${mismatchShipmentId}/simulate-webhook`)
      .set(harness.alpha.authHeaders)
      .send({ status: ShipmentStatus.DELIVERED, codCollectedPaisa: 95_000 });
    expect(shortDeliverRes.status).toBe(201);
    expect(shortDeliverRes.body.data.cod_status).toBe(CodStatus.DISPUTED);
    expect(shortDeliverRes.body.data.dispute_status).toBe(CodDisputeStatus.OPEN);

    const reconMismatchRes = await request(server)
      .get('/api/v1/commerce/cod/reconciliation')
      .set(harness.alpha.authHeaders)
      .query({ onlyMismatches: 'true' });
    expect(reconMismatchRes.status).toBe(200);
    expect(reconMismatchRes.body.data.items.length).toBe(1);
    expect(reconMismatchRes.body.data.items[0].id).toBe(mismatchShipmentId);
    expect(reconMismatchRes.body.data.summary.openDisputesCount).toBe(1);

    // Resolve dispute (expected was 107,500 including 7.5% VAT)
    const resolveRes = await request(server)
      .post(`/api/v1/commerce/shipments/${mismatchShipmentId}/dispute/resolve`)
      .set(harness.alpha.authHeaders)
      .send({
        resolution: 'Rider deposited missing 125 BDT',
        adjustedCollectedPaisa: 107_500,
      });
    expect(resolveRes.status).toBe(201);
    expect(resolveRes.body.data.dispute_status).toBe(CodDisputeStatus.RESOLVED);
    expect(resolveRes.body.data.cod_status).toBe(CodStatus.COLLECTED);
  });

  it('enforces RBAC permissions and public order rate limiting', async () => {
    const server = app.getHttpServer();

    // Create a Storekeeper user who cannot reconcile COD
    const skEmail = `sk-p29-${Date.now()}@alpha.test`;
    const skPassword = 'StaffPassword123!';
    const createUserRes = await request(server)
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Storekeeper User',
        email: skEmail,
        password: skPassword,
        role: Role.STOREKEEPER,
        branchIds: [harness.alpha.branchId],
      });
    expect(createUserRes.status).toBe(201);

    const loginRes = await request(server).post('/api/v1/auth/login').send({
      email: skEmail,
      password: skPassword,
      tenantSlug: harness.alpha.tenantSlug,
    });
    expect(loginRes.status).toBe(200);
    const skHeaders = { Authorization: `Bearer ${loginRes.body.data.tokens.accessToken}` };

    const deniedRemit = await request(server)
      .post('/api/v1/commerce/cod/remittances')
      .set(skHeaders)
      .send({
        providerCode: CourierProviderCode.SELF_DELIVERY,
        moneyAccountId: bankAccountId,
        items: [{ shipmentId: mismatchShipmentId, remittedPaisa: 100_000, courierFeePaisa: 0 }],
      });
    expect(deniedRemit.status).toBe(403);

    // Rate limit check on public order endpoint (limit 15 per 60s)
    let got429 = false;
    for (let i = 0; i < 20; i++) {
      const r = await request(server)
        .post(`/api/v1/public/catalog/${harness.alpha.tenantSlug}/orders`)
        .send({
          customerName: `Burst Buyer ${i}`,
          customerPhone: '01700000099',
          deliveryAddress: 'Dhaka',
          items: [{ productId, quantity: 1 }],
        });
      if (r.status === 429) {
        got429 = true;
        break;
      }
    }
    expect(got429).toBe(true);
  });
});
