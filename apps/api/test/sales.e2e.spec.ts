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
import { ApiErrorCode, Role, SalePaymentMethod } from '@dokandesk/shared';

describe('Sales Engine, Concurrency, Returns, Voids & Shifts (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;
  let prisma: PrismaService;

  let unitPcsId: string;
  let product1Id: string;
  let product2Id: string;
  let limitedProductId: string;
  let alphaBranch2Id: string;
  let customerId: string;
  let cashierId: string;
  let cashierToken: string;
  let storekeeperToken: string;
  const managerPin = '4321';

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
    harness = await setupTenantIsolationHarness(app, `sales-${Date.now()}`);

    // Configure Owner Manager PIN
    const pinRes = await request(app.getHttpServer())
      .post(`/api/v1/users/${harness.alpha.ownerId}/manager-pin`)
      .set(harness.alpha.authHeaders)
      .send({ managerPin });
    expect(pinRes.status).toBe(201);

    // Create second branch for isolated concurrency testing (200 parallel checkouts)
    const b2Res = await request(app.getHttpServer())
      .post('/api/v1/branches')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Concurrency Branch',
        code: `CONC${Date.now().toString().slice(-4)}`,
        address: 'Dhaka',
      });
    expect(b2Res.status).toBe(201);
    alphaBranch2Id = b2Res.body.data.id;

    // Create Cashier assigned to main branch & Branch 2
    const cashierRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'POS Cashier',
        email: `cashier-${Date.now()}@alpha.fake`,
        password: 'PasswordCashier123!',
        role: Role.CASHIER,
        branchIds: [harness.alpha.branchId, alphaBranch2Id],
      });
    expect(cashierRes.status).toBe(201);
    cashierId = cashierRes.body.data.id;

    const cashierLogin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      tenantSlug: harness.alpha.tenantSlug,
      email: cashierRes.body.data.email,
      password: 'PasswordCashier123!',
    });
    expect(cashierLogin.status).toBe(200);
    cashierToken = `Bearer ${cashierLogin.body.data.tokens.accessToken}`;

    // Create Storekeeper
    const skRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'POS Storekeeper',
        email: `sk-${Date.now()}@alpha.fake`,
        password: 'PasswordStore123!',
        role: Role.STOREKEEPER,
        branchIds: [harness.alpha.branchId],
      });
    expect(skRes.status).toBe(201);

    const skLogin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      tenantSlug: harness.alpha.tenantSlug,
      email: skRes.body.data.email,
      password: 'PasswordStore123!',
    });
    expect(skLogin.status).toBe(200);
    storekeeperToken = `Bearer ${skLogin.body.data.tokens.accessToken}`;

    // Create unit & products
    const unitRes = await request(app.getHttpServer())
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Pieces', code: `pcs-${Date.now()}` });
    unitPcsId = unitRes.body.data.id;

    const p1 = await request(app.getHttpServer())
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Miniket Rice 5kg',
        sku: `MINIKET-${Date.now()}`,
        unitId: unitPcsId,
        costPricePaisa: 30000,
        sellingPricePaisa: 40000, // 400 BDT
        vatRatePercent: 5,
      });
    expect(p1.status).toBe(201);
    product1Id = p1.body.data.id;

    const p2 = await request(app.getHttpServer())
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Mustard Oil 1L',
        sku: `OIL-${Date.now()}`,
        unitId: unitPcsId,
        costPricePaisa: 15000,
        sellingPricePaisa: 20000, // 200 BDT (falls back to tenant VAT 7.5%)
      });
    expect(p2.status).toBe(201);
    product2Id = p2.body.data.id;

    const pLim = await request(app.getHttpServer())
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Limited Edition Tea',
        sku: `TEA-LIM-${Date.now()}`,
        unitId: unitPcsId,
        costPricePaisa: 8000,
        sellingPricePaisa: 10000,
      });
    expect(pLim.status).toBe(201);
    limitedProductId = pLim.body.data.id;

    // Load opening stock on main branch (100 units each)
    for (const pid of [product1Id, product2Id]) {
      const stockRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/opening')
        .set(harness.alpha.authHeaders)
        .send({
          branchId: harness.alpha.branchId,
          productId: pid,
          quantity: 100,
          unitCostPaisa: 10000,
        });
      expect(stockRes.status).toBe(201);
    }

    // Load exact 30 units of limitedProductId on alphaBranch2Id for 200-parallel checkout test
    const limStockRes = await request(app.getHttpServer())
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: alphaBranch2Id,
        productId: limitedProductId,
        quantity: 30,
        unitCostPaisa: 8000,
      });
    expect(limStockRes.status).toBe(201);

    // Create customer with credit limit 100,000 paisa (1,000 BDT)
    const custRes = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'POS Credit Buyer',
        phone: `+88017${Date.now().toString().slice(-8)}`,
        creditLimitPaisa: 100000,
      });
    expect(custRes.status).toBe(201);
    customerId = custRes.body.data.id;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  // ================= 1. SERVER-SIDE PRICING, SPLIT PAYMENTS & DUE =================

  let primarySaleId: string;

  it('executes transactional checkout with server-side pricing, VAT, split payments, and due', async () => {
    // Line 1: 2 x 40,000 = 80,000 - 4,000 line disc = 76,000; VAT 5% = 3,800 -> 79,800
    // Line 2: 1 x 20,000 = 20,000; tenant VAT 7.5% = 1,500 -> 21,500
    // Total = 101,300
    // Split payment: 50,000 CASH + 21,300 MOBILE_MONEY + 30,000 DUE = 101,300
    const res = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        items: [
          { productId: product1Id, quantity: 2, discountPaisa: 4000 },
          { productId: product2Id, quantity: 1 },
        ],
        payments: [
          { method: SalePaymentMethod.CASH, amountPaisa: 50000 },
          {
            method: SalePaymentMethod.MOBILE_MONEY,
            amountPaisa: 21300,
            referenceNumber: 'BKASH-101',
          },
          { method: SalePaymentMethod.DUE, amountPaisa: 30000 },
        ],
        tenderedCashPaisa: 55000,
      });

    expect(res.status).toBe(201);
    const sale = res.body.data;
    primarySaleId = sale.id;

    expect(sale.invoice_number).toBe('MAIN-000001');
    expect(Number(sale.subtotal_paisa)).toBe(100000);
    expect(Number(sale.discount_paisa)).toBe(4000);
    expect(Number(sale.vat_paisa)).toBe(5300);
    expect(Number(sale.total_paisa)).toBe(101300);
    expect(Number(sale.paid_paisa)).toBe(71300);
    expect(Number(sale.due_paisa)).toBe(30000);
    expect(Number(sale.change_paisa)).toBe(5000);
    expect(sale.items).toHaveLength(2);
    expect(sale.payments).toHaveLength(3);

    // Verify Invariant 3 & 4
    expect(
      Number(sale.subtotal_paisa) - Number(sale.discount_paisa) + Number(sale.vat_paisa),
    ).toBe(Number(sale.total_paisa));
    const paymentSum = sale.payments.reduce((s: number, p: any) => s + Number(p.amount_paisa), 0);
    expect(paymentSum).toBe(Number(sale.total_paisa));

    // Verify stock deducted
    const stock1 = await request(app.getHttpServer())
      .get(`/api/v1/inventory/levels/${harness.alpha.branchId}/${product1Id}`)
      .set(harness.alpha.authHeaders);
    expect(Number(stock1.body.data.current_quantity)).toBe(98);

    // Verify customer due ledger updated
    const cust = await request(app.getHttpServer())
      .get(`/api/v1/customers/${customerId}`)
      .set(harness.alpha.authHeaders);
    expect(Number(cust.body.data.current_due_paisa)).toBe(30000);
  });

  it('rejects mismatched payment sums, over-credit-limit due, and cashier over-discount without PIN', async () => {
    // 1. Payment sum mismatch -> INVALID_PAYMENT_SUM
    const badPay = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId: product2Id, quantity: 1 }], // 20,000 + 7.5% VAT = 21,500
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 20000 }],
      });
    expect(badPay.status).toBe(400);
    expect(badPay.body.error.code).toBe(ApiErrorCode.INVALID_PAYMENT_SUM);

    // 2. Cashier discount 25% (> 10% limit) without Manager PIN -> 403 FORBIDDEN
    const blockedDisc = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId: product2Id, quantity: 1, discountPercent: 25 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 16125 }],
      });
    expect(blockedDisc.status).toBe(403);

    // 3. Cashier discount 25% WITH valid Manager PIN -> 201
    // 20,000 - 5,000 = 15,000 + 7.5% VAT (1,125) = 16,125
    const approvedDisc = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId: product2Id, quantity: 1, discountPercent: 25 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 16125 }],
        managerPin,
      });
    expect(approvedDisc.status).toBe(201);
    expect(approvedDisc.body.data.discount_approved_by).toBe(harness.alpha.ownerId);

    // 4. Customer credit limit exceeded (current due 30k, limit 100k, trying 80k due -> 110k > 100k)
    const overLimit = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        items: [{ productId: product1Id, quantity: 2 }], // 84,000
        payments: [
          { method: SalePaymentMethod.CASH, amountPaisa: 4000 },
          { method: SalePaymentMethod.DUE, amountPaisa: 80000 },
        ],
      });
    expect(overLimit.status).toBe(400);
    expect(overLimit.body.error.code).toBe(ApiErrorCode.CREDIT_LIMIT_EXCEEDED);
  });

  // ================= 2. IDEMPOTENCY KEYS (10x PARALLEL) =================

  it('creates exactly one sale when same idempotency key is submitted 10 times concurrently', async () => {
    const idemKey = `idem-${Date.now()}`;
    const payload = {
      branchId: harness.alpha.branchId,
      idempotencyKey: idemKey,
      items: [{ productId: product2Id, quantity: 1 }],
      payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 21500 }],
    };

    const stockBeforeRes = await request(app.getHttpServer())
      .get(`/api/v1/inventory/levels/${harness.alpha.branchId}/${product2Id}`)
      .set(harness.alpha.authHeaders);
    const stockBefore = Number(stockBeforeRes.body.data.current_quantity);

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app.getHttpServer())
          .post('/api/v1/sales')
          .set('Authorization', cashierToken)
          .send(payload),
      ),
    );

    for (const r of results) {
      expect(r.status).toBe(201);
    }

    const uniqueSaleIds = new Set(results.map((r) => r.body.data.id));
    expect(uniqueSaleIds.size).toBe(1);

    // Stock only deducted once
    const stockAfterRes = await request(app.getHttpServer())
      .get(`/api/v1/inventory/levels/${harness.alpha.branchId}/${product2Id}`)
      .set(harness.alpha.authHeaders);
    expect(Number(stockAfterRes.body.data.current_quantity)).toBe(stockBefore - 1);

    // Same idempotency key with DIFFERENT payload -> 409 IDEMPOTENCY_CONFLICT
    const conflictRes = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        idempotencyKey: idemKey,
        items: [{ productId: product2Id, quantity: 2 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 43000 }],
      });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe(ApiErrorCode.IDEMPOTENCY_CONFLICT);
  });

  // ================= 3. HELD CARTS, RECEIPT HTML & A4 PDF =================

  it('supports holding carts, resuming on checkout, 80mm receipt HTML, and A4 PDF', async () => {
    const holdRes = await request(app.getHttpServer())
      .post('/api/v1/sales/held-carts')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        referenceNote: 'Table 4 waiting for wallet',
        items: [{ productId: product2Id, quantity: 1 }],
      });
    expect(holdRes.status).toBe(201);
    const heldCartId = holdRes.body.data.id;

    const listHeld = await request(app.getHttpServer())
      .get('/api/v1/sales/held-carts')
      .set('Authorization', cashierToken);
    expect(listHeld.status).toBe(200);
    expect(listHeld.body.data.some((c: any) => c.id === heldCartId)).toBe(true);

    // Checkout referencing heldCartId -> automatically removes held cart
    const checkoutRes = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        heldCartId,
        items: [{ productId: product2Id, quantity: 1 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 21500 }],
      });
    expect(checkoutRes.status).toBe(201);

    const checkHeldGone = await request(app.getHttpServer())
      .get(`/api/v1/sales/held-carts/${heldCartId}`)
      .set('Authorization', cashierToken);
    expect(checkHeldGone.status).toBe(404);

    // 80mm Receipt HTML (includes QR code for signed digital receipt)
    const receiptRes = await request(app.getHttpServer())
      .get(`/api/v1/sales/${primarySaleId}/receipt`)
      .set('Authorization', cashierToken);
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.headers['content-type']).toContain('text/html');
    expect(receiptRes.text).toContain('MAIN-000001');
    expect(receiptRes.text).toContain('80mm');
    expect(receiptRes.text).toContain('<svg');
    expect(receiptRes.text).toContain('Scan for digital receipt');

    // Signed Digital Receipt Link lifecycle: create -> public view -> tamper reject -> list -> revoke -> 404
    const linkRes = await request(app.getHttpServer())
      .post(`/api/v1/sales/${primarySaleId}/receipt-link`)
      .set('Authorization', cashierToken)
      .send({ expiresInDays: 14 });
    expect(linkRes.status).toBe(201);
    expect(linkRes.body.data.token).toBeTruthy();
    expect(linkRes.body.data.qrSvg).toContain('<svg');
    const linkId = linkRes.body.data.id as string;
    const token = linkRes.body.data.token as string;

    const publicReceipt = await request(app.getHttpServer()).get(
      `/api/v1/public/receipts/${token}`,
    );
    expect(publicReceipt.status).toBe(200);
    expect(publicReceipt.body.data.invoice.invoiceNumber).toBe('MAIN-000001');
    expect(publicReceipt.body.data.invoice.items.length).toBeGreaterThan(0);
    expect(publicReceipt.body.data.invoice.unitCostPaisa).toBeUndefined();

    // Tampered token rejected
    const tamperedToken = `${token.slice(0, -2)}aa`;
    await request(app.getHttpServer())
      .get(`/api/v1/public/receipts/${tamperedToken}`)
      .expect(404);

    const listLinksRes = await request(app.getHttpServer())
      .get(`/api/v1/sales/${primarySaleId}/receipt-links`)
      .set('Authorization', cashierToken);
    expect(listLinksRes.status).toBe(200);
    expect(listLinksRes.body.data.some((l: any) => l.id === linkId && l.isActive)).toBe(true);

    // Revoke link -> public endpoint rejects
    await request(app.getHttpServer())
      .post(`/api/v1/sales/${primarySaleId}/receipt-links/${linkId}/revoke`)
      .set('Authorization', cashierToken)
      .expect(201);

    await request(app.getHttpServer())
      .get(`/api/v1/public/receipts/${token}`)
      .expect(404);

    // A4 PDF Invoice
    const pdfRes = await request(app.getHttpServer())
      .get(`/api/v1/sales/${primarySaleId}/pdf`)
      .set('Authorization', cashierToken)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  // ================= 4. RETURNS & VOIDS WITH MANAGER PIN =================

  it('processes partial return restoring stock and reversing customer due', async () => {
    const saleDetail = await request(app.getHttpServer())
      .get(`/api/v1/sales/${primarySaleId}`)
      .set(harness.alpha.authHeaders);
    const item2 = saleDetail.body.data.items.find((i: any) => i.product_id === product2Id);

    const stockBeforeRes = await request(app.getHttpServer())
      .get(`/api/v1/inventory/levels/${harness.alpha.branchId}/${product2Id}`)
      .set(harness.alpha.authHeaders);
    const stockBefore = Number(stockBeforeRes.body.data.current_quantity);

    // Return product2 (total 21,500 paisa) -> AUTO reverses 21,500 from customer due (30,000 -> 8,500)
    const returnRes = await request(app.getHttpServer())
      .post(`/api/v1/sales/${primarySaleId}/returns`)
      .set('Authorization', cashierToken)
      .send({
        items: [{ saleItemId: item2.id, quantity: 1 }],
        reason: 'Customer changed mind',
        refundMethod: 'AUTO',
      });

    expect(returnRes.status).toBe(201);
    expect(Number(returnRes.body.data.total_paisa)).toBe(21500);
    expect(Number(returnRes.body.data.due_reversed_paisa)).toBe(21500);

    // Returning same item again must be rejected
    const overReturn = await request(app.getHttpServer())
      .post(`/api/v1/sales/${primarySaleId}/returns`)
      .set('Authorization', cashierToken)
      .send({
        items: [{ saleItemId: item2.id, quantity: 1 }],
        reason: 'Duplicate return attempt',
      });
    expect(overReturn.status).toBe(400);

    // Verify stock restored by +1
    const stockAfterRes = await request(app.getHttpServer())
      .get(`/api/v1/inventory/levels/${harness.alpha.branchId}/${product2Id}`)
      .set(harness.alpha.authHeaders);
    expect(Number(stockAfterRes.body.data.current_quantity)).toBe(stockBefore + 1);

    // Verify customer due reduced from 30,000 to 8,500
    const cust = await request(app.getHttpServer())
      .get(`/api/v1/customers/${customerId}`)
      .set(harness.alpha.authHeaders);
    expect(Number(cust.body.data.current_due_paisa)).toBe(8500);
  });

  it('voids a sale with Manager PIN, restores stock & reverses due, and blocks cashier void', async () => {
    // Create a credit sale to void
    const saleRes = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        items: [{ productId: product2Id, quantity: 2 }], // 43,000
        payments: [{ method: SalePaymentMethod.DUE, amountPaisa: 43000 }],
      });
    expect(saleRes.status).toBe(201);
    const voidTargetId = saleRes.body.data.id;

    // Cashier cannot void -> 403
    const cashierVoid = await request(app.getHttpServer())
      .post(`/api/v1/sales/${voidTargetId}/void`)
      .set('Authorization', cashierToken)
      .send({ reason: 'Wrong entry', managerPin });
    expect(cashierVoid.status).toBe(403);

    // Owner with wrong Manager PIN -> 403
    const wrongPinVoid = await request(app.getHttpServer())
      .post(`/api/v1/sales/${voidTargetId}/void`)
      .set(harness.alpha.authHeaders)
      .send({ reason: 'Wrong entry', managerPin: '9999' });
    expect(wrongPinVoid.status).toBe(403);

    // Owner with valid Manager PIN -> 201 VOIDED
    const validVoid = await request(app.getHttpServer())
      .post(`/api/v1/sales/${voidTargetId}/void`)
      .set(harness.alpha.authHeaders)
      .send({ reason: 'Mistaken billing', managerPin });
    expect(validVoid.status).toBe(201);
    expect(validVoid.body.data.status).toBe('VOIDED');
    expect(validVoid.body.data.void_approved_by).toBe(harness.alpha.ownerId);

    // Re-voiding fails with INVOICE_ALREADY_VOIDED
    const secondVoid = await request(app.getHttpServer())
      .post(`/api/v1/sales/${voidTargetId}/void`)
      .set(harness.alpha.authHeaders)
      .send({ reason: 'Retry', managerPin });
    expect(secondVoid.status).toBe(400);
    expect(secondVoid.body.error.code).toBe(ApiErrorCode.INVOICE_ALREADY_VOIDED);

    // Customer due returned back to 8,500
    const cust = await request(app.getHttpServer())
      .get(`/api/v1/customers/${customerId}`)
      .set(harness.alpha.authHeaders);
    expect(Number(cust.body.data.current_due_paisa)).toBe(8500);
  });

  // ================= 5. 200 PARALLEL CHECKOUTS CONCURRENCY TEST =================

  it(
    'handles 200 parallel checkouts of 30 limited-stock units with zero oversell and gap-free invoice numbers',
    async () => {
      // Branch 2 starts with 30 units of limitedProductId (selling price 10,000 + 7.5% VAT = 10,750)
      const requests = Array.from({ length: 200 }, (_, idx) =>
        request(app.getHttpServer())
          .post('/api/v1/sales')
          .set('Authorization', cashierToken)
          .send({
            branchId: alphaBranch2Id,
            idempotencyKey: `conc-${Date.now()}-${idx}`,
            items: [{ productId: limitedProductId, quantity: 1 }],
            payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 10750 }],
          }),
      );

      const responses = await Promise.all(requests);
      const succeeded = responses.filter((r) => r.status === 201);
      const rejected = responses.filter((r) => r.status === 400);

      expect(succeeded).toHaveLength(30);
      expect(rejected).toHaveLength(170);

      for (const r of rejected) {
        expect(r.body.error.code).toBe(ApiErrorCode.NEGATIVE_STOCK_NOT_ALLOWED);
      }

      // Verify zero oversell and stock level == sum of movements == 0
      const levelRes = await request(app.getHttpServer())
        .get(`/api/v1/inventory/levels/${alphaBranch2Id}/${limitedProductId}`)
        .set(harness.alpha.authHeaders);
      expect(Number(levelRes.body.data.current_quantity)).toBe(0);

      const movementAgg = await prisma.stockMovement.aggregate({
        where: {
          tenant_id: harness.alpha.tenantId,
          branch_id: alphaBranch2Id,
          product_id: limitedProductId,
        },
        _sum: { quantity: true },
      });
      expect(Number(movementAgg._sum.quantity)).toBe(0);

      // Verify all 30 invoice numbers on Branch 2 are unique and strictly gap-free (000001..000030)
      const salesInBranch2 = await prisma.sale.findMany({
        where: { tenant_id: harness.alpha.tenantId, branch_id: alphaBranch2Id },
        orderBy: { invoice_number: 'asc' },
        select: { invoice_number: true },
      });
      expect(salesInBranch2).toHaveLength(30);

      const seqNumbers = salesInBranch2.map((s) =>
        Number(s.invoice_number.split('-').pop()),
      );
      expect(seqNumbers).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    },
    60000,
  );

  // ================= 6. SHIFTS (P1) & Z REPORT =================

  it('enforces open shift when enabled, tracks cash movements, variance, and Z report', async () => {
    // Enable requireOpenShift for Tenant Alpha
    await request(app.getHttpServer())
      .patch('/api/v1/tenants/settings')
      .set(harness.alpha.authHeaders)
      .send({ requireOpenShift: true });

    // Checkout without an open shift -> SHIFT_NOT_OPEN
    const blockedSale = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId: product2Id, quantity: 1 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 21500 }],
      });
    expect(blockedSale.status).toBe(400);
    expect(blockedSale.body.error.code).toBe(ApiErrorCode.SHIFT_NOT_OPEN);

    // Cashier opens shift with 50,000 paisa float
    const openRes = await request(app.getHttpServer())
      .post('/api/v1/sales/shifts/open')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        openingFloatPaisa: 50000,
      });
    expect(openRes.status).toBe(201);
    const shiftId = openRes.body.data.id;

    // Duplicate open shift for same cashier/branch fails
    const dupShift = await request(app.getHttpServer())
      .post('/api/v1/sales/shifts/open')
      .set('Authorization', cashierToken)
      .send({ branchId: harness.alpha.branchId, openingFloatPaisa: 10000 });
    expect(dupShift.status).toBe(409);
    expect(dupShift.body.error.code).toBe(ApiErrorCode.SHIFT_ALREADY_OPEN);

    // Record cash-in +10,000 and cash-out -5,000
    await request(app.getHttpServer())
      .post(`/api/v1/sales/shifts/${shiftId}/cash-movements`)
      .set('Authorization', cashierToken)
      .send({ type: 'CASH_IN', amountPaisa: 10000, reason: 'Extra change' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/sales/shifts/${shiftId}/cash-movements`)
      .set('Authorization', cashierToken)
      .send({ type: 'CASH_OUT', amountPaisa: 5000, reason: 'Tea expense' })
      .expect(201);

    // Cashier completes cash sale of 21,500 inside the open shift
    const shiftSale = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', cashierToken)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId: product2Id, quantity: 1 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 21500 }],
      });
    expect(shiftSale.status).toBe(201);
    expect(shiftSale.body.data.shift_id).toBe(shiftId);

    // Expected cash = 50,000 + 21,500 + 10,000 - 5,000 = 76,500
    // Counted cash = 76,000 -> Variance = -500
    const closeRes = await request(app.getHttpServer())
      .post(`/api/v1/sales/shifts/${shiftId}/close`)
      .set('Authorization', cashierToken)
      .send({ countedCashPaisa: 76000 });
    expect(closeRes.status).toBe(201);
    expect(Number(closeRes.body.data.shift.expected_cash_paisa)).toBe(76500);
    expect(Number(closeRes.body.data.shift.variance_paisa)).toBe(-500);
    expect(closeRes.body.data.zReport.salesCount).toBe(1);
    expect(closeRes.body.data.zReport.paymentBreakdown.CASH).toBe(21500);

    // Verify Z-report endpoint directly
    const zRes = await request(app.getHttpServer())
      .get(`/api/v1/sales/shifts/${shiftId}/z-report`)
      .set('Authorization', cashierToken);
    expect(zRes.status).toBe(200);
    expect(zRes.body.data.expectedCashPaisa).toBe(76500);

    // Disable requireOpenShift back
    await request(app.getHttpServer())
      .patch('/api/v1/tenants/settings')
      .set(harness.alpha.authHeaders)
      .send({ requireOpenShift: false });
  });

  // ================= 7. CROSS-TENANT ISOLATION & RBAC =================

  it('enforces strict cross-tenant isolation and RBAC on sales routes', async () => {
    // Storekeeper cannot create or view sales
    await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', storekeeperToken)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId: product2Id, quantity: 1 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 21500 }],
      })
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/sales/${primarySaleId}`)
      .set('Authorization', storekeeperToken)
      .expect(403);

    // Tenant Beta gets 404 on Tenant Alpha sale routes
    const betaChecks = [
      request(app.getHttpServer())
        .get(`/api/v1/sales/${primarySaleId}`)
        .set(harness.beta.authHeaders),
      request(app.getHttpServer())
        .get(`/api/v1/sales/${primarySaleId}/receipt`)
        .set(harness.beta.authHeaders),
      request(app.getHttpServer())
        .get(`/api/v1/sales/${primarySaleId}/pdf`)
        .set(harness.beta.authHeaders),
      request(app.getHttpServer())
        .post(`/api/v1/sales/${primarySaleId}/void`)
        .set(harness.beta.authHeaders)
        .send({ reason: 'Cross tenant', managerPin }),
      request(app.getHttpServer())
        .get(`/api/v1/sales/${primarySaleId}/receipt-links`)
        .set(harness.beta.authHeaders),
      request(app.getHttpServer())
        .post(`/api/v1/sales/${primarySaleId}/receipt-link`)
        .set(harness.beta.authHeaders)
        .send({ expiresInDays: 7 }),
    ];

    const betaResponses = await Promise.all(betaChecks);
    for (const r of betaResponses) {
      expect(r.status).toBe(404);
    }

    // Tenant Beta list sales does not contain Alpha's sales
    const betaList = await request(app.getHttpServer())
      .get('/api/v1/sales')
      .set(harness.beta.authHeaders);
    expect(betaList.status).toBe(200);
    expect(betaList.body.data).toHaveLength(0);
    expect(cashierId).toBeDefined();
  });
});
