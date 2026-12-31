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
import {
  MessagingChannel,
  NotificationStatus,
  PendingCollectionStatus,
  PublicDuePaymentMethod,
  SalePaymentMethod,
} from '@dokandesk/shared';

describe('Phase 30: Customer-Facing Features, Messaging & Portal (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;

  let productId = '';
  let customerId = '';
  let saleId = '';
  let receiptToken = '';
  let receiptLinkId = '';
  let statementToken = '';
  let statementLinkId = '';
  let onlineOrderId = '';
  let pendingCollectionId = '';
  let pendingRejectId = '';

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

    harness = await setupTenantIsolationHarness(app, `p30-${Date.now()}`);
    const server = app.getHttpServer();

    const unitRes = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: `pc-${Date.now().toString().slice(-4)}` });
    expect(unitRes.status).toBe(201);

    const prodRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Customer Portal Tea Pack',
        sku: `P30-TEA-${Date.now()}`,
        unitId: unitRes.body.data.id,
        costPricePaisa: 12000,
        sellingPricePaisa: 20000,
        vatRatePercent: 5,
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data.id;

    await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId,
        quantity: 20,
        unitCostPaisa: 12000,
      })
      .expect(201);

    const custRes = await request(server)
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Nadia Rahman',
        phone: `+88017${String(Date.now()).slice(-8)}`,
        creditLimitPaisa: 100000,
      });
    expect(custRes.status).toBe(201);
    customerId = custRes.body.data.id;

    // Create a sale with 11,000 paid cash and 10,000 due (total 21,000 with 5% VAT)
    const saleRes = await request(server)
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        items: [{ productId, quantity: 1 }],
        payments: [
          { method: SalePaymentMethod.CASH, amountPaisa: 11000 },
          { method: SalePaymentMethod.DUE, amountPaisa: 10000 },
        ],
      });
    expect(saleRes.status).toBe(201);
    saleId = saleRes.body.data.id;

    const orderRes = await request(server)
      .post('/api/v1/commerce/orders')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        customerName: 'Nadia Rahman',
        customerPhone: '+8801711223344',
        deliveryAddress: 'House 12, Road 5, Dhanmondi, Dhaka',
        items: [{ productId, quantity: 1 }],
      });
    expect(orderRes.status).toBe(201);
    onlineOrderId = orderRes.body.data.id;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('issues digital receipt link, embeds QR in thermal receipt, and collects post-purchase feedback once', async () => {
    const server = app.getHttpServer();

    const thermalRes = await request(server)
      .get(`/api/v1/sales/${saleId}/receipt`)
      .set(harness.alpha.authHeaders);
    expect(thermalRes.status).toBe(200);
    expect(thermalRes.text).toContain('<svg');
    expect(thermalRes.text).toContain('Scan for digital receipt');

    const createLinkRes = await request(server)
      .post(`/api/v1/sales/${saleId}/receipt-link`)
      .set(harness.alpha.authHeaders)
      .send({ expiresInDays: 30 });
    expect(createLinkRes.status).toBe(201);
    receiptToken = createLinkRes.body.data.token;
    receiptLinkId = createLinkRes.body.data.id;
    expect(createLinkRes.body.data.qrSvg).toContain('<svg');

    const publicRes = await request(server).get(`/api/v1/public/receipts/${receiptToken}`);
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.data.invoice.totalPaisa).toBe(21000);
    expect(publicRes.body.data.feedback).toBeNull();
    expect(publicRes.body.data.invoice.maskedCustomerPhone).toContain('****');

    // Submit feedback -> 201
    const fbRes = await request(server)
      .post(`/api/v1/public/receipts/${receiptToken}/feedback`)
      .send({ rating: 5, comment: 'Fast checkout and helpful staff!' });
    expect(fbRes.status).toBe(201);
    expect(fbRes.body.data.rating).toBe(5);

    // Duplicate feedback on same sale -> 409
    const dupFb = await request(server)
      .post(`/api/v1/public/receipts/${receiptToken}/feedback`)
      .send({ rating: 4, comment: 'Second rating' });
    expect(dupFb.status).toBe(409);

    // Satisfaction report & list reflect feedback
    const reportRes = await request(server)
      .get('/api/v1/reports/satisfaction')
      .set(harness.alpha.authHeaders);
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.data.totalResponses).toBe(1);
    expect(reportRes.body.data.averageRating).toBe(5);
    expect(reportRes.body.data.positivePercent).toBe(100);

    const listFbRes = await request(server)
      .get('/api/v1/customers/feedback')
      .set(harness.alpha.authHeaders);
    expect(listFbRes.status).toBe(200);
    expect(listFbRes.body.data).toHaveLength(1);
    expect(listFbRes.body.data[0].comment).toBe('Fast checkout and helpful staff!');
  });

  it('sends SMS & WhatsApp messages and respects opt-out / opt-in lifecycle', async () => {
    const server = app.getHttpServer();

    const providersRes = await request(server)
      .get('/api/v1/notifications/providers')
      .set(harness.alpha.authHeaders);
    expect(providersRes.status).toBe(200);
    expect(providersRes.body.data.map((p: any) => p.channel)).toEqual(
      expect.arrayContaining(['SMS', 'WHATSAPP']),
    );

    // Send receipt via WhatsApp -> SENT
    const sendWaRes = await request(server)
      .post(`/api/v1/sales/${saleId}/send-receipt`)
      .set(harness.alpha.authHeaders)
      .send({ channel: MessagingChannel.WHATSAPP });
    expect(sendWaRes.status).toBe(201);
    expect(sendWaRes.body.data.skipped).toBe(false);
    expect(sendWaRes.body.data.log.channel).toBe('WHATSAPP');
    expect(sendWaRes.body.data.log.status).toBe(NotificationStatus.SENT);

    // Send order update via WhatsApp -> SENT
    const sendOrderRes = await request(server)
      .post(`/api/v1/commerce/orders/${onlineOrderId}/notify`)
      .set(harness.alpha.authHeaders)
      .send({ channel: MessagingChannel.WHATSAPP });
    expect(sendOrderRes.status).toBe(201);
    expect(sendOrderRes.body.data.log.status).toBe(NotificationStatus.SENT);

    // Record SMS opt-out for customer
    const optOutRes = await request(server)
      .post('/api/v1/notifications/opt-outs')
      .set(harness.alpha.authHeaders)
      .send({
        channel: MessagingChannel.SMS,
        customerId,
        reason: 'Customer prefers no SMS',
      });
    expect(optOutRes.status).toBe(201);
    const optOutId = optOutRes.body.data.id as string;

    // Sending due reminder via SMS is SKIPPED (not sent!)
    const skippedReminder = await request(server)
      .post(`/api/v1/customers/${customerId}/send-reminder`)
      .set(harness.alpha.authHeaders)
      .send({ channel: MessagingChannel.SMS, includeStatementLink: true });
    expect(skippedReminder.status).toBe(201);
    expect(skippedReminder.body.data.skipped).toBe(true);
    expect(skippedReminder.body.data.reason).toBe('OPTED_OUT');
    expect(skippedReminder.body.data.log.status).toBe(NotificationStatus.SKIPPED);

    // Opt customer back in -> reminder sends normally
    await request(server)
      .post(`/api/v1/notifications/opt-outs/${optOutId}/opt-in`)
      .set(harness.alpha.authHeaders)
      .expect(201);

    const sentReminder = await request(server)
      .post(`/api/v1/customers/${customerId}/send-reminder`)
      .set(harness.alpha.authHeaders)
      .send({ channel: MessagingChannel.SMS, includeStatementLink: true });
    expect(sentReminder.status).toBe(201);
    expect(sentReminder.body.data.skipped).toBe(false);
    expect(sentReminder.body.data.log.status).toBe(NotificationStatus.SENT);
    expect(sentReminder.body.data.statementUrl).toBeTruthy();
  });

  it('serves signed e-statement link, supports mock Pay My Due approval & rejection, and enforces revocation', async () => {
    const server = app.getHttpServer();

    const stmtLinkRes = await request(server)
      .post(`/api/v1/customers/${customerId}/statement-link`)
      .set(harness.alpha.authHeaders)
      .send({ expiresInDays: 30 });
    expect(stmtLinkRes.status).toBe(201);
    statementToken = stmtLinkRes.body.data.token;
    statementLinkId = stmtLinkRes.body.data.id;

    const publicStmt = await request(server).get(`/api/v1/public/statements/${statementToken}`);
    expect(publicStmt.status).toBe(200);
    expect(publicStmt.body.data.customer.currentDuePaisa).toBe(10000);
    expect(publicStmt.body.data.customer.maskedPhone).toContain('****');

    // Toggle WhatsApp opt-out via public portal
    const portalOptOut = await request(server)
      .post(`/api/v1/public/statements/${statementToken}/opt-out`)
      .send({ channel: MessagingChannel.WHATSAPP, optedOut: true });
    expect(portalOptOut.status).toBe(201);

    // Over-due Pay My Due attempt rejected
    await request(server)
      .post(`/api/v1/public/statements/${statementToken}/pay-due`)
      .send({
        amountPaisa: 25000,
        paymentMethod: PublicDuePaymentMethod.MOBILE_MONEY,
        providerName: 'bKash (Mock)',
        payerReference: 'TRX-OVER',
      })
      .expect(400);

    // Valid Pay My Due submission creates PENDING request WITHOUT modifying due balance yet
    const payReq1 = await request(server)
      .post(`/api/v1/public/statements/${statementToken}/pay-due`)
      .send({
        amountPaisa: 6000,
        paymentMethod: PublicDuePaymentMethod.MOBILE_MONEY,
        providerName: 'bKash (Mock)',
        payerReference: 'TRX-BKASH-101',
        notes: 'Partial payment via bKash',
      });
    expect(payReq1.status).toBe(201);
    expect(payReq1.body.data.status).toBe(PendingCollectionStatus.PENDING);
    pendingCollectionId = payReq1.body.data.id;

    const payReq2 = await request(server)
      .post(`/api/v1/public/statements/${statementToken}/pay-due`)
      .send({
        amountPaisa: 4000,
        paymentMethod: PublicDuePaymentMethod.BANK,
        providerName: 'Bank Transfer (Mock)',
        payerReference: 'TRX-BANK-202',
      });
    expect(payReq2.status).toBe(201);
    pendingRejectId = payReq2.body.data.id;

    // Customer due must still be 10,000 before shop approval
    const custBefore = await request(server)
      .get(`/api/v1/customers/${customerId}`)
      .set(harness.alpha.authHeaders);
    expect(Number(custBefore.body.data.current_due_paisa)).toBe(10000);

    // Approve request 1 -> creates CustomerPayment and reduces due from 10,000 to 4,000
    const approveRes = await request(server)
      .post(`/api/v1/customers/pending-collections/${pendingCollectionId}/approve`)
      .set(harness.alpha.authHeaders)
      .send({ branchId: harness.alpha.branchId, reviewNotes: 'Verified mock bKash TRX' });
    expect(approveRes.status).toBe(201);
    expect(approveRes.body.data.request.status).toBe(PendingCollectionStatus.APPROVED);
    expect(Number(approveRes.body.data.customer.current_due_paisa)).toBe(4000);

    // Double approve must fail with 409 Conflict
    await request(server)
      .post(`/api/v1/customers/pending-collections/${pendingCollectionId}/approve`)
      .set(harness.alpha.authHeaders)
      .send({ reviewNotes: 'Double approve attempt' })
      .expect(409);

    // Reject request 2 -> leaves due at 4,000
    const rejectRes = await request(server)
      .post(`/api/v1/customers/pending-collections/${pendingRejectId}/reject`)
      .set(harness.alpha.authHeaders)
      .send({ reviewNotes: 'Bank reference not matched' });
    expect(rejectRes.status).toBe(201);
    expect(rejectRes.body.data.status).toBe(PendingCollectionStatus.REJECTED);

    const custAfter = await request(server)
      .get(`/api/v1/customers/${customerId}`)
      .set(harness.alpha.authHeaders);
    expect(Number(custAfter.body.data.current_due_paisa)).toBe(4000);

    // Revoke receipt & statement links -> public routes return 404
    await request(server)
      .post(`/api/v1/sales/${saleId}/receipt-links/${receiptLinkId}/revoke`)
      .set(harness.alpha.authHeaders)
      .expect(201);
    await request(server).get(`/api/v1/public/receipts/${receiptToken}`).expect(404);

    await request(server)
      .post(`/api/v1/customers/${customerId}/statement-links/${statementLinkId}/revoke`)
      .set(harness.alpha.authHeaders)
      .expect(201);
    await request(server).get(`/api/v1/public/statements/${statementToken}`).expect(404);
  });

  it('enforces strict cross-tenant isolation on all Phase 30 routes', async () => {
    const server = app.getHttpServer();
    const beta = harness.beta.authHeaders;

    await request(server).get(`/api/v1/customers/${customerId}/statement-links`).set(beta).expect(404);
    await request(server)
      .post(`/api/v1/customers/${customerId}/statement-link`)
      .set(beta)
      .send({ expiresInDays: 7 })
      .expect(404);
    await request(server)
      .post(`/api/v1/customers/${customerId}/send-reminder`)
      .set(beta)
      .send({ channel: MessagingChannel.SMS })
      .expect(404);
    await request(server)
      .post(`/api/v1/customers/pending-collections/${pendingCollectionId}/approve`)
      .set(beta)
      .send({})
      .expect(404);
    await request(server)
      .post(`/api/v1/sales/${saleId}/send-receipt`)
      .set(beta)
      .send({ channel: MessagingChannel.SMS })
      .expect(404);
    await request(server)
      .post(`/api/v1/commerce/orders/${onlineOrderId}/notify`)
      .set(beta)
      .send({ channel: MessagingChannel.WHATSAPP })
      .expect(404);

    // Beta list routes must not contain Alpha feedback or pending collections
    const betaFeedback = await request(server).get('/api/v1/customers/feedback').set(beta);
    expect(betaFeedback.status).toBe(200);
    expect(betaFeedback.body.data).toHaveLength(0);

    const betaPending = await request(server)
      .get('/api/v1/customers/pending-collections')
      .set(beta);
    expect(betaPending.status).toBe(200);
    expect(betaPending.body.data).toHaveLength(0);

    const betaOptOuts = await request(server).get('/api/v1/notifications/opt-outs').set(beta);
    expect(betaOptOuts.status).toBe(200);
    expect(betaOptOuts.body.data.items).toHaveLength(0);
  });
});
