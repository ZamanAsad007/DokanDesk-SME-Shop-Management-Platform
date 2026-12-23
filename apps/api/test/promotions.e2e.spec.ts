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
import {
  PromotionScope,
  PromotionType,
  Role,
  SalePaymentMethod,
} from '@dokandesk/shared';

describe('Phase 24 Promotions & Bundles (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;
  let prisma: PrismaService;

  let cashierHeaders: Record<string, string>;
  const managerPin = '4321';
  let unitId: string;
  let drinksCatId: string;
  let snacksCatId: string;
  let brandId: string;
  let colaProductId: string;
  let chipsProductId: string;
  let customerId: string;
  let bundleProductId: string;
  let bundleId: string;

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
    harness = await setupTenantIsolationHarness(app, `promo-${Date.now()}`);
    const server = app.getHttpServer();

    // Zero tenant VAT for clean integer paisa assertions
    const settingsRes = await request(server)
      .patch('/api/v1/tenants/settings')
      .set(harness.alpha.authHeaders)
      .send({ vatRatePercent: 0, cashierMaxDiscountPercent: 5 });
    expect(settingsRes.status).toBe(200);

    const pinRes = await request(server)
      .post(`/api/v1/users/${harness.alpha.ownerId}/manager-pin`)
      .set(harness.alpha.authHeaders)
      .send({ managerPin });
    expect(pinRes.status).toBe(201);

    // Create Cashier user
    const cashierRes = await request(server)
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Promo Cashier',
        email: `cashier-promo-${Date.now()}@alpha.fake`,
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

    // Catalog setup: unit, categories, brand, products, customer
    const unitRes = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: 'pc' });
    unitId = unitRes.body.data.id;

    const drinksRes = await request(server)
      .post('/api/v1/catalog/categories')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Drinks' });
    drinksCatId = drinksRes.body.data.id;

    const snacksRes = await request(server)
      .post('/api/v1/catalog/categories')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Snacks' });
    snacksCatId = snacksRes.body.data.id;

    const brandRes = await request(server)
      .post('/api/v1/catalog/brands')
      .set(harness.alpha.authHeaders)
      .send({ name: 'FreshCo' });
    brandId = brandRes.body.data.id;

    const colaRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Sparkling Cola',
        sku: `COLA-${Date.now()}`,
        categoryId: drinksCatId,
        brandId,
        unitId,
        costPricePaisa: 3000,
        sellingPricePaisa: 5000,
        vatRatePercent: 0,
      });
    colaProductId = colaRes.body.data.id;

    const chipsRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Crispy Chips',
        sku: `CHIPS-${Date.now()}`,
        categoryId: snacksCatId,
        unitId,
        costPricePaisa: 2000,
        sellingPricePaisa: 4000,
        vatRatePercent: 0,
      });
    chipsProductId = chipsRes.body.data.id;

    // Opening stock: 25 Cola, 15 Chips
    await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId: colaProductId,
        quantity: 25,
        unitCostPaisa: 3000,
      });

    await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId: chipsProductId,
        quantity: 15,
        unitCostPaisa: 2000,
      });

    const custRes = await request(server)
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Tariq Mahmud',
        phone: `+88017${String(Date.now()).slice(-8)}`,
      });
    customerId = custRes.body.data.id;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('enforces RBAC on promotion management and previews + applies stacked promotions at checkout', async () => {
    const server = app.getHttpServer();

    // Cashier cannot create promotions
    const cashierAttempt = await request(server)
      .post('/api/v1/promotions')
      .set(cashierHeaders)
      .send({
        name: 'Unauthorized Promo',
        type: PromotionType.PERCENTAGE_OFF,
        scope: PromotionScope.CART,
        conditions: { discountPercent: 10 },
      });
    expect(cashierAttempt.status).toBe(403);

    // Owner creates Category 20% off Drinks (stackable, priority 1)
    const drinksPromoRes = await request(server)
      .post('/api/v1/promotions')
      .set(harness.alpha.authHeaders)
      .send({
        name: '20% Off Drinks',
        code: 'DRINKS20',
        type: PromotionType.PERCENTAGE_OFF,
        scope: PromotionScope.CATEGORY,
        conditions: { categoryIds: [drinksCatId], discountPercent: 20 },
        priority: 1,
        stackable: true,
        perCustomerLimit: 1,
      });
    expect(drinksPromoRes.status).toBe(201);
    const drinksPromoId = drinksPromoRes.body.data.id as string;

    // Owner creates Min Cart 200 BDT (20,000 paisa) -> 2,000 paisa off (stackable, priority 2)
    const minCartPromoRes = await request(server)
      .post('/api/v1/promotions')
      .set(harness.alpha.authHeaders)
      .send({
        name: '20 BDT Off 200+',
        code: 'CART20',
        type: PromotionType.AMOUNT_OFF,
        scope: PromotionScope.CART,
        conditions: { discountAmountPaisa: 2000 },
        priority: 2,
        stackable: true,
        minCartPaisa: 20000,
      });
    expect(minCartPromoRes.status).toBe(201);

    // Preview cart: 4 Colas (20,000) + 1 Chips (4,000) = 24,000 gross
    // Promo 1: 20% off 20,000 = 4,000 -> remaining 20,000
    // Promo 2: 2,000 off cart -> remaining 18,000 (total promo discount = 6,000)
    const previewRes = await request(server)
      .post('/api/v1/promotions/preview')
      .set(cashierHeaders)
      .send({
        customerId,
        items: [
          { productId: colaProductId, quantity: 4 },
          { productId: chipsProductId, quantity: 1 },
        ],
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.subtotalPaisa).toBe(24000);
    expect(previewRes.body.data.totalPromoDiscountPaisa).toBe(6000);
    expect(previewRes.body.data.finalNetBeforeVatPaisa).toBe(18000);
    expect(previewRes.body.data.appliedPromotions).toHaveLength(2);

    // Cashier completes checkout WITHOUT Manager PIN even though 25% promo > 5% manual discount limit
    const checkoutRes = await request(server)
      .post('/api/v1/sales')
      .set(cashierHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        items: [
          { productId: colaProductId, quantity: 4 },
          { productId: chipsProductId, quantity: 1 },
        ],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 18000 }],
      });
    expect(checkoutRes.status).toBe(201);
    const saleId = checkoutRes.body.data.id as string;
    expect(Number(checkoutRes.body.data.promo_discount_paisa)).toBe(6000);
    expect(Number(checkoutRes.body.data.total_paisa)).toBe(18000);

    // Second preview for same customer should NOT get DRINKS20 (perCustomerLimit = 1 reached), only CART20 (2,000)
    const secondPreview = await request(server)
      .post('/api/v1/promotions/preview')
      .set(cashierHeaders)
      .send({
        customerId,
        items: [
          { productId: colaProductId, quantity: 4 },
          { productId: chipsProductId, quantity: 1 },
        ],
      });
    expect(secondPreview.status).toBe(200);
    expect(secondPreview.body.data.totalPromoDiscountPaisa).toBe(2000);

    // Voiding the first sale releases customer's DRINKS20 redemption
    const voidRes = await request(server)
      .post(`/api/v1/sales/${saleId}/void`)
      .set(harness.alpha.authHeaders)
      .send({ reason: 'Customer changed mind', managerPin });
    expect(voidRes.status).toBe(201);

    const afterVoidPreview = await request(server)
      .post('/api/v1/promotions/preview')
      .set(cashierHeaders)
      .send({
        customerId,
        items: [
          { productId: colaProductId, quantity: 4 },
          { productId: chipsProductId, quantity: 1 },
        ],
      });
    expect(afterVoidPreview.status).toBe(200);
    expect(afterVoidPreview.body.data.totalPromoDiscountPaisa).toBe(6000);

    // Deactivate those two promos so subsequent tests start cleanly
    await request(server)
      .patch(`/api/v1/promotions/${drinksPromoId}`)
      .set(harness.alpha.authHeaders)
      .send({ isActive: false });
    await request(server)
      .patch(`/api/v1/promotions/${minCartPromoRes.body.data.id}`)
      .set(harness.alpha.authHeaders)
      .send({ isActive: false });
  });

  it('creates bundles, deducts component stock on sale, and restores component stock on return and void', async () => {
    const server = app.getHttpServer();

    // Create Combo Bundle: 2 Colas + 1 Chips for 12,000 paisa (instead of 14,000)
    const bundleRes = await request(server)
      .post('/api/v1/bundles')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Movie Night Combo',
        sku: `COMBO-${Date.now()}`,
        unitId,
        sellingPricePaisa: 12000,
        items: [
          { componentProductId: colaProductId, quantity: 2 },
          { componentProductId: chipsProductId, quantity: 1 },
        ],
      });
    expect(bundleRes.status).toBe(201);
    bundleId = bundleRes.body.data.id;
    expect(bundleId).toBeTruthy();
    bundleProductId = bundleRes.body.data.productId;
    expect(bundleRes.body.data.componentTotalCostPaisa).toBe(8000); // 2*3000 + 1*2000
    expect(bundleRes.body.data.savingsPaisa).toBe(2000);

    // Reject nested bundle creation
    const nestedAttempt = await request(server)
      .post('/api/v1/bundles')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Nested Invalid Bundle',
        sku: `NEST-${Date.now()}`,
        unitId,
        sellingPricePaisa: 20000,
        items: [{ componentProductId: bundleProductId, quantity: 1 }],
      });
    expect(nestedAttempt.status).toBe(400);

    // Check bundle availability: Cola=25, Chips=15 -> min(floor(25/2)=12, floor(15/1)=15) = 12 bundles
    const availRes = await request(server)
      .get('/api/v1/bundles/availability')
      .query({ branchId: harness.alpha.branchId })
      .set(cashierHeaders);
    expect(availRes.status).toBe(200);
    const comboAvail = availRes.body.data.find((b: any) => b.productId === bundleProductId);
    expect(comboAvail.availableQuantity).toBe(12);

    // Selling 13 bundles should fail due to insufficient Cola component stock (needs 26 > 25)
    const oversellRes = await request(server)
      .post('/api/v1/sales')
      .set(cashierHeaders)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId: bundleProductId, quantity: 13 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 156000 }],
      });
    expect(oversellRes.status).toBe(400);

    // Sell 2 bundles -> 24,000 paisa -> deducts 4 Colas (25->21) & 2 Chips (15->13)
    const saleRes = await request(server)
      .post('/api/v1/sales')
      .set(cashierHeaders)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId: bundleProductId, quantity: 2 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 24000 }],
      });
    expect(saleRes.status).toBe(201);
    const bundleSaleId = saleRes.body.data.id as string;
    const bundleSaleItemId = saleRes.body.data.items[0].id as string;
    expect(saleRes.body.data.items[0].is_bundle).toBe(true);

    const levelsAfterSale = await prisma.stockLevel.findMany({
      where: {
        tenant_id: harness.alpha.tenantId,
        branch_id: harness.alpha.branchId,
        product_id: { in: [colaProductId, chipsProductId] },
      },
    });
    const stockMapAfterSale = new Map(
      levelsAfterSale.map((l) => [l.product_id, Number(l.current_quantity)]),
    );
    expect(stockMapAfterSale.get(colaProductId)).toBe(21);
    expect(stockMapAfterSale.get(chipsProductId)).toBe(13);

    // Return 1 bundle -> restores 2 Colas (21->23) & 1 Chip (13->14)
    const returnRes = await request(server)
      .post(`/api/v1/sales/${bundleSaleId}/returns`)
      .set(harness.alpha.authHeaders)
      .send({
        items: [{ saleItemId: bundleSaleItemId, quantity: 1 }],
        reason: 'Partial bundle return',
        refundMethod: 'CASH',
      });
    expect(returnRes.status).toBe(201);

    const levelsAfterReturn = await prisma.stockLevel.findMany({
      where: {
        tenant_id: harness.alpha.tenantId,
        branch_id: harness.alpha.branchId,
        product_id: { in: [colaProductId, chipsProductId] },
      },
    });
    const stockMapAfterReturn = new Map(
      levelsAfterReturn.map((l) => [l.product_id, Number(l.current_quantity)]),
    );
    expect(stockMapAfterReturn.get(colaProductId)).toBe(23);
    expect(stockMapAfterReturn.get(chipsProductId)).toBe(14);

    // Sell 1 more bundle (23->21 Cola, 14->13 Chips), then VOID it -> restores back to 23 Cola, 14 Chips
    const voidableSaleRes = await request(server)
      .post('/api/v1/sales')
      .set(cashierHeaders)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId: bundleProductId, quantity: 1 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 12000 }],
      });
    expect(voidableSaleRes.status).toBe(201);

    const voidBundleRes = await request(server)
      .post(`/api/v1/sales/${voidableSaleRes.body.data.id}/void`)
      .set(harness.alpha.authHeaders)
      .send({ reason: 'Bundle void test', managerPin });
    expect(voidBundleRes.status).toBe(201);

    const levelsAfterVoid = await prisma.stockLevel.findMany({
      where: {
        tenant_id: harness.alpha.tenantId,
        branch_id: harness.alpha.branchId,
        product_id: { in: [colaProductId, chipsProductId] },
      },
    });
    const stockMapAfterVoid = new Map(
      levelsAfterVoid.map((l) => [l.product_id, Number(l.current_quantity)]),
    );
    expect(stockMapAfterVoid.get(colaProductId)).toBe(23);
    expect(stockMapAfterVoid.get(chipsProductId)).toBe(14);
  });

  it('enforces usageLimit atomically under concurrent checkouts and reports promotion performance', async () => {
    const server = app.getHttpServer();

    // Create a Buy 2 Get 1 Free Chips promotion with usageLimit = 3
    const bogoRes = await request(server)
      .post('/api/v1/promotions')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Buy 2 Chips Get 1 Free',
        code: 'CHIPSBOGO',
        type: PromotionType.BUY_X_GET_Y,
        scope: PromotionScope.PRODUCT,
        conditions: {
          productIds: [chipsProductId],
          buyQty: 2,
          getQty: 1,
          getDiscountPercent: 100,
        },
        priority: 1,
        stackable: true,
        usageLimit: 3,
      });
    expect(bogoRes.status).toBe(201);
    const bogoId = bogoRes.body.data.id as string;

    // 3 Colas * 5,000 = 15,000? Let's test 3 Chips * 4,000 = 12,000 gross, 1 free = 8,000 net.
    // Fire 5 sequential/concurrent checkouts paying 8,000: first 3 succeed (promo applied -> total 8,000),
    // remaining 2 fail INVALID_PAYMENT_SUM because total is 12,000 once usageLimit=3 is exhausted!
    const attempts = await Promise.all(
      Array.from({ length: 5 }).map(() =>
        request(server)
          .post('/api/v1/sales')
          .set(cashierHeaders)
          .send({
            branchId: harness.alpha.branchId,
            items: [{ productId: chipsProductId, quantity: 3 }],
            payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 8000 }],
          }),
      ),
    );

    const successes = attempts.filter((r) => r.status === 201);
    const rejected = attempts.filter((r) => r.status === 400);
    expect(successes).toHaveLength(3);
    expect(rejected).toHaveLength(2);

    const redemptions = await prisma.promotionRedemption.findMany({
      where: { tenant_id: harness.alpha.tenantId, promotion_id: bogoId, status: 'APPLIED' },
    });
    expect(redemptions).toHaveLength(3);

    // Check Promotion Performance report
    const perfRes = await request(server)
      .get('/api/v1/reports/promotions/performance')
      .set(harness.alpha.authHeaders);
    expect(perfRes.status).toBe(200);
    const bogoRow = perfRes.body.data.items.find((r: any) => r.promotionId === bogoId);
    expect(bogoRow).toBeDefined();
    expect(bogoRow.redemptionsCount).toBe(3);
    expect(bogoRow.discountGivenPaisa).toBe(12000); // 3 * 4,000
    expect(bogoRow.promoGrossSalesPaisa).toBe(36000); // 3 * 12,000
    expect(bogoRow.promoNetSalesPaisa).toBe(24000); // 3 * 8,000
  });
});
