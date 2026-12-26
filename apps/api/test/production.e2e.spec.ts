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
  ProductionOrderStatus,
  Role,
  WastageReason,
  WastageType,
} from '@dokandesk/shared';

describe('Phase 26 Production & Recipes (BOM) (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;
  let prisma: PrismaService;

  let cashierHeaders: Record<string, string>;
  let accountantHeaders: Record<string, string>;
  let unitKgId: string;
  let unitPcId: string;
  let flourId: string;
  let sugarId: string;
  let breadId: string;
  let recipeId: string;

  const suffix = Date.now().toString().slice(-6);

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
    harness = await setupTenantIsolationHarness(app, `prod-${Date.now()}`);
    const server = app.getHttpServer();

    // Create Cashier & Accountant for RBAC verification
    const cashierRes = await request(server)
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Prod Cashier',
        email: `cashier-prod-${Date.now()}@alpha.fake`,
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

    const accRes = await request(server)
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Prod Accountant',
        email: `acc-prod-${Date.now()}@alpha.fake`,
        password: 'PasswordAcc123!',
        role: Role.ACCOUNTANT,
        branchIds: [harness.alpha.branchId],
      });
    expect(accRes.status).toBe(201);

    const accLogin = await request(server).post('/api/v1/auth/login').send({
      tenantSlug: harness.alpha.tenantSlug,
      email: accRes.body.data.email,
      password: 'PasswordAcc123!',
    });
    expect(accLogin.status).toBe(200);
    accountantHeaders = {
      Authorization: `Bearer ${accLogin.body.data.tokens.accessToken}`,
    };

    // Units & Products
    const kgRes = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Kilogram', code: 'kg' });
    expect(kgRes.status).toBe(201);
    unitKgId = kgRes.body.data.id;

    const pcRes = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: 'pc' });
    expect(pcRes.status).toBe(201);
    unitPcId = pcRes.body.data.id;

    const flourRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Wheat Flour',
        sku: `FLR-${suffix}`,
        unitId: unitKgId,
        costPricePaisa: 6_000, // 60 BDT / kg
        sellingPricePaisa: 7_500,
      });
    expect(flourRes.status).toBe(201);
    flourId = flourRes.body.data.id;

    const sugarRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Refined Sugar',
        sku: `SGR-${suffix}`,
        unitId: unitKgId,
        costPricePaisa: 12_000, // 120 BDT / kg
        sellingPricePaisa: 14_000,
      });
    expect(sugarRes.status).toBe(201);
    sugarId = sugarRes.body.data.id;

    const breadRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Artisan Milk Bread',
        sku: `BRD-${suffix}`,
        unitId: unitPcId,
        costPricePaisa: 2_000, // initial cost 20 BDT / pc
        sellingPricePaisa: 6_000,
      });
    expect(breadRes.status).toBe(201);
    breadId = breadRes.body.data.id;

    // Opening stock: 20 kg flour @ 6,000, 1 kg sugar @ 12,000 (deliberately low initially), 10 bread @ 2,000
    const openFlour = await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId: flourId,
        quantity: 20,
        unitCostPaisa: 6_000,
      });
    expect(openFlour.status).toBe(201);

    const openSugar = await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId: sugarId,
        quantity: 1,
        unitCostPaisa: 12_000,
      });
    expect(openSugar.status).toBe(201);

    const openBread = await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId: breadId,
        quantity: 10,
        unitCostPaisa: 2_000,
      });
    expect(openBread.status).toBe(201);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('creates BOM recipe, enforces RBAC, and rolls back atomically on insufficient raw stock', async () => {
    const server = app.getHttpServer();

    // Cashier cannot create recipes
    const deniedCashier = await request(server)
      .post('/api/v1/production/recipes')
      .set(cashierHeaders)
      .send({
        finishedProductId: breadId,
        name: 'Forbidden Recipe',
        expectedYieldQty: 10,
        items: [{ rawProductId: flourId, quantity: 5 }],
      });
    expect(deniedCashier.status).toBe(403);

    // Self-referential recipe rejected
    const selfRef = await request(server)
      .post('/api/v1/production/recipes')
      .set(harness.alpha.authHeaders)
      .send({
        finishedProductId: breadId,
        name: 'Self Ref',
        expectedYieldQty: 10,
        items: [{ rawProductId: breadId, quantity: 2 }],
      });
    expect(selfRef.status).toBe(400);

    // Create recipe: 5 kg flour (30,000) + 2 kg sugar (24,000) + 6,000 overhead = 60,000 for 20 loaves (3,000/loaf)
    const recipeRes = await request(server)
      .post('/api/v1/production/recipes')
      .set(harness.alpha.authHeaders)
      .send({
        finishedProductId: breadId,
        code: `RCP-BRD-${suffix}`,
        name: 'Artisan Milk Bread Batch',
        expectedYieldQty: 20,
        defaultAdditionalCostPaisa: 6_000,
        items: [
          { rawProductId: flourId, quantity: 5, wastagePercent: 0 },
          { rawProductId: sugarId, quantity: 2, wastagePercent: 0 },
        ],
      });
    expect(recipeRes.status).toBe(201);
    recipeId = recipeRes.body.data.id;
    expect(recipeRes.body.data.estimated_material_cost_paisa).toBe(54_000);
    expect(recipeRes.body.data.estimated_total_cost_paisa).toBe(60_000);
    expect(recipeRes.body.data.estimated_unit_cost_paisa).toBe(3_000);

    // Accountant can view recipes but cannot create production orders
    const accRead = await request(server)
      .get('/api/v1/production/recipes')
      .set(accountantHeaders);
    expect(accRead.status).toBe(200);
    expect(accRead.body.data.items.length).toBeGreaterThanOrEqual(1);

    const accCreateOrder = await request(server)
      .post('/api/v1/production/orders')
      .set(accountantHeaders)
      .send({ branchId: harness.alpha.branchId, recipeId });
    expect(accCreateOrder.status).toBe(403);

    // Create production order for 20 loaves (needs 5 kg flour & 2 kg sugar; sugar only has 1 kg!)
    const orderRes = await request(server)
      .post('/api/v1/production/orders')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        recipeId,
        plannedOutputQty: 20,
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.id;
    expect(orderRes.body.data.status).toBe(ProductionOrderStatus.DRAFT);

    // Attempt to complete: flour (20 >= 5) succeeds first, sugar (1 < 2) fails -> entire txn rolls back
    const failComplete = await request(server)
      .post(`/api/v1/production/orders/${orderId}/complete`)
      .set(harness.alpha.authHeaders)
      .send({ actualOutputQty: 20 });
    expect(failComplete.status).toBe(400);
    expect(failComplete.body.error.code).toBe('NEGATIVE_STOCK_NOT_ALLOWED');

    // Verify atomic rollback: flour is still 20, sugar is still 1, bread is still 10, order is still DRAFT
    const [flourLevel, sugarLevel, breadLevel, orderAfterFail] = await Promise.all([
      prisma.stockLevel.findFirstOrThrow({
        where: { tenant_id: harness.alpha.tenantId, product_id: flourId },
      }),
      prisma.stockLevel.findFirstOrThrow({
        where: { tenant_id: harness.alpha.tenantId, product_id: sugarId },
      }),
      prisma.stockLevel.findFirstOrThrow({
        where: { tenant_id: harness.alpha.tenantId, product_id: breadId },
      }),
      prisma.productionOrder.findUniqueOrThrow({ where: { id: orderId } }),
    ]);

    expect(Number(flourLevel.current_quantity)).toBe(20);
    expect(Number(sugarLevel.current_quantity)).toBe(1);
    expect(Number(breadLevel.current_quantity)).toBe(10);
    expect(orderAfterFail.status).toBe(ProductionOrderStatus.DRAFT);
  });

  it('completes production atomically, rolls cost into weighted-average cost, tracks wastage, and generates yield variance report', async () => {
    const server = app.getHttpServer();

    // Top up sugar by +10 kg (total 11 kg) so batches can proceed
    const addSugar = await request(server)
      .post('/api/v1/inventory/adjustments')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId: sugarId,
        quantityDelta: 10,
        reason: 'Restock sugar for bakery',
      });
    expect(addSugar.status).toBe(201);

    // Order 1: start (DRAFT -> IN_PROGRESS) then cancel -> reverses raw material consumption
    const cancelOrderCreate = await request(server)
      .post('/api/v1/production/orders')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        recipeId,
        plannedOutputQty: 20,
      });
    expect(cancelOrderCreate.status).toBe(201);
    const cancelOrderId = cancelOrderCreate.body.data.id;

    const startRes = await request(server)
      .post(`/api/v1/production/orders/${cancelOrderId}/start`)
      .set(harness.alpha.authHeaders);
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.status).toBe(ProductionOrderStatus.IN_PROGRESS);

    // While started: flour = 20 - 5 = 15, sugar = 11 - 2 = 9
    const midFlour = await prisma.stockLevel.findFirstOrThrow({
      where: { tenant_id: harness.alpha.tenantId, product_id: flourId },
    });
    expect(Number(midFlour.current_quantity)).toBe(15);

    const cancelRes = await request(server)
      .post(`/api/v1/production/orders/${cancelOrderId}/cancel`)
      .set(harness.alpha.authHeaders)
      .send({ reason: 'Oven maintenance' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe(ProductionOrderStatus.CANCELLED);

    const restoredFlour = await prisma.stockLevel.findFirstOrThrow({
      where: { tenant_id: harness.alpha.tenantId, product_id: flourId },
    });
    expect(Number(restoredFlour.current_quantity)).toBe(20);

    // Order 2: Scaled batch (plannedOutputQty = 10 -> 2.5 kg flour, 1 kg sugar, 3,000 overhead)
    // Actual output: 10 loaves, raw material consumed: 2.5 kg flour (15,000) + 1 kg sugar (12,000) + 13,000 overhead = 40,000 total -> 4,000 / loaf
    // Existing bread stock: 10 loaves @ 2,000 paisa -> new WAC = (10*2000 + 10*4000)/20 = 3,000 paisa!
    const batch2Create = await request(server)
      .post('/api/v1/production/orders')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        recipeId,
        plannedOutputQty: 10,
      });
    expect(batch2Create.status).toBe(201);
    const batch2Id = batch2Create.body.data.id;
    expect(batch2Create.body.data.items.find((i: any) => i.raw_product_id === flourId).planned_qty).toBe(2.5);
    expect(batch2Create.body.data.items.find((i: any) => i.raw_product_id === sugarId).planned_qty).toBe(1);

    const batch2Complete = await request(server)
      .post(`/api/v1/production/orders/${batch2Id}/complete`)
      .set(harness.alpha.authHeaders)
      .send({
        actualOutputQty: 10,
        additionalCostPaisa: 13_000,
      });
    expect(batch2Complete.status).toBe(200);
    expect(batch2Complete.body.data.status).toBe(ProductionOrderStatus.COMPLETED);
    expect(batch2Complete.body.data.raw_material_cost_paisa).toBe(27_000);
    expect(batch2Complete.body.data.total_cost_paisa).toBe(40_000);
    expect(batch2Complete.body.data.unit_cost_paisa).toBe(4_000);
    expect(batch2Complete.body.data.previous_product_cost_paisa).toBe(2_000);
    expect(batch2Complete.body.data.new_product_cost_paisa).toBe(3_000);

    const breadAfterBatch2 = await prisma.product.findUniqueOrThrow({ where: { id: breadId } });
    expect(Number(breadAfterBatch2.cost_price)).toBe(3_000);

    // Order 3: Batch with wastage! Planned 20 loaves (5kg flour, 2kg sugar, 6,000 overhead = 60,000)
    // Actual output: 15 good loaves, 5 loaves wasted (OVERCOOKED) -> unit cost = 60,000 / 15 = 4,000 paisa
    // Existing bread stock: 20 @ 3,000 + 15 @ 4,000 -> (60,000 + 60,000)/35 = 3428.57 -> 3,429 paisa
    const batch3Create = await request(server)
      .post('/api/v1/production/orders')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        recipeId,
        plannedOutputQty: 20,
      });
    expect(batch3Create.status).toBe(201);
    const batch3Id = batch3Create.body.data.id;

    const batch3Complete = await request(server)
      .post(`/api/v1/production/orders/${batch3Id}/complete`)
      .set(harness.alpha.authHeaders)
      .send({
        actualOutputQty: 15,
        wastageEntries: [
          {
            wastageType: WastageType.FINISHED_GOOD,
            productId: breadId,
            quantity: 5,
            reason: WastageReason.OVERCOOKED,
            notes: 'Top rack scorched',
          },
          {
            wastageType: WastageType.RAW_MATERIAL,
            productId: flourId,
            quantity: 0.5,
            reason: WastageReason.SPILLAGE,
            notes: 'Bag torn while mixing',
          },
        ],
      });
    expect(batch3Complete.status).toBe(200);
    expect(batch3Complete.body.data.unit_cost_paisa).toBe(4_000);
    expect(batch3Complete.body.data.wastage_output_qty).toBe(5);
    expect(batch3Complete.body.data.yield_variance_qty).toBe(-5);
    expect(batch3Complete.body.data.yield_rate_percent).toBe(75);
    expect(batch3Complete.body.data.new_product_cost_paisa).toBe(3_429);

    // Verify stock balances:
    // Flour: 20 - 2.5 - 5 = 12.5
    // Sugar: 11 - 1 - 2 = 8
    // Bread: 10 + 10 + 15 = 35
    const [flourBal, sugarBal, breadBal, priceHistories] = await Promise.all([
      prisma.stockLevel.findFirstOrThrow({
        where: { tenant_id: harness.alpha.tenantId, product_id: flourId },
      }),
      prisma.stockLevel.findFirstOrThrow({
        where: { tenant_id: harness.alpha.tenantId, product_id: sugarId },
      }),
      prisma.stockLevel.findFirstOrThrow({
        where: { tenant_id: harness.alpha.tenantId, product_id: breadId },
      }),
      prisma.priceHistory.findMany({
        where: { tenant_id: harness.alpha.tenantId, product_id: breadId },
        orderBy: { created_at: 'asc' },
      }),
    ]);

    expect(Number(flourBal.current_quantity)).toBe(12.5);
    expect(Number(sugarBal.current_quantity)).toBe(8);
    expect(Number(breadBal.current_quantity)).toBe(35);
    expect(priceHistories.length).toBeGreaterThanOrEqual(2);

    // Wastage logs & Yield Variance Report
    const wastageList = await request(server)
      .get('/api/v1/production/wastage')
      .set(harness.alpha.authHeaders);
    expect(wastageList.status).toBe(200);
    expect(wastageList.body.data.items.length).toBe(2);

    const yieldRes = await request(server)
      .get('/api/v1/reports/production/yield-variance')
      .set(harness.alpha.authHeaders);
    expect(yieldRes.status).toBe(200);
    expect(yieldRes.body.data.summary.totalOrders).toBe(2);
    expect(yieldRes.body.data.summary.totalPlannedOutputQty).toBe(30);
    expect(yieldRes.body.data.summary.totalActualOutputQty).toBe(25);
    expect(yieldRes.body.data.summary.totalWastageOutputQty).toBe(5);
    expect(yieldRes.body.data.summary.totalYieldVarianceQty).toBe(-5);
    expect(yieldRes.body.data.summary.averageYieldRatePercent).toBe(83.33);
    expect(yieldRes.body.data.summary.totalProductionCostPaisa).toBe(100_000);
  });
});
