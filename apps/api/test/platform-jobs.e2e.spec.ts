import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import JSZip from 'jszip';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import {
  setupTenantIsolationHarness,
  type TenantIsolationHarness,
} from './harness/tenant-isolation.harness.js';
import { ApiErrorCode, JobType, PlanCode, ReconciliationStatus, Role } from '@dokandesk/shared';

describe('Platform, Jobs, Notifications, Audit, Backup & Super-Admin (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let harness: TenantIsolationHarness;
  let unitId: string;
  let productId: string;
  let customerId: string;
  let superAdminHeaders: { Authorization: string; 'x-tenant-id': string };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ||
      'postgresql://dokandesk_user:e2260c5397b9d5a33fdb9752@localhost:5432/dokandesk_dev?schema=public';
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
    harness = await setupTenantIsolationHarness(app, `p13-${Date.now()}`);

    // Seed unit, product (low stock), opening stock, customer with due, and a sale in Alpha
    const unitRes = await request(app.getHttpServer())
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: 'pcs' });
    expect(unitRes.status).toBe(201);
    unitId = unitRes.body.data.id;

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Aarong Milk 1L',
        sku: 'MILK-1L',
        unitId,
        costPricePaisa: 7500,
        sellingPricePaisa: 9500,
        reorderLevel: 10,
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data.id;

    // Add opening stock of 5 (below reorderLevel 10 => low stock!)
    const openingRes = await request(app.getHttpServer())
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId,
        quantity: 5,
        unitCostPaisa: 7500,
      });
    expect(openingRes.status).toBe(201);

    const custRes = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Karim Traders',
        phone: '+8801712345678',
        creditLimitPaisa: 1000000,
        openingDuePaisa: 50000,
      });
    expect(custRes.status).toBe(201);
    customerId = custRes.body.data.id;

    // Complete a cash sale
    const saleRes = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId, quantity: 1 }],
        payments: [{ method: 'CASH', amountPaisa: 10213 }],
        idempotencyKey: `p13-sale-${Date.now()}`,
      });
    expect(saleRes.status).toBe(201);

    // Promote Beta owner to super-admin for super-admin console tests
    await prisma.user.update({
      where: { id: harness.beta.ownerId },
      data: { is_super_admin: true },
    });

    const betaLogin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email: harness.beta.ownerEmail,
      password: 'PasswordBeta123!',
      tenantSlug: harness.beta.tenantSlug,
    });
    expect(betaLogin.status).toBe(200);
    expect(betaLogin.body.data.user.isSuperAdmin).toBe(true);

    superAdminHeaders = {
      Authorization: `Bearer ${betaLogin.body.data.tokens.accessToken}`,
      'x-tenant-id': harness.beta.tenantId,
    };
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('1. Scheduled Jobs & Notifications', () => {
    it('runs daily summary email, low-stock digest, and due reminder SMS with masked phones', async () => {
      const summaryRes = await request(app.getHttpServer())
        .post('/api/v1/jobs/run')
        .set(harness.alpha.authHeaders)
        .send({ jobType: JobType.DAILY_SUMMARY_EMAIL });
      expect(summaryRes.status).toBe(200);
      expect(summaryRes.body.data.emailsSent).toBeGreaterThanOrEqual(1);

      const digestRes = await request(app.getHttpServer())
        .post('/api/v1/jobs/run')
        .set(harness.alpha.authHeaders)
        .send({ jobType: JobType.LOW_STOCK_DIGEST });
      expect(digestRes.status).toBe(200);
      expect(digestRes.body.data.tenantsWithLowStock).toBe(1);
      expect(digestRes.body.data.emailsSent).toBeGreaterThanOrEqual(1);

      const smsRes = await request(app.getHttpServer())
        .post('/api/v1/jobs/run')
        .set(harness.alpha.authHeaders)
        .send({ jobType: JobType.DUE_REMINDERS, minDueDays: 0 });
      expect(smsRes.status).toBe(200);
      expect(smsRes.body.data.remindersSent).toBe(1);

      const logsRes = await request(app.getHttpServer())
        .get('/api/v1/notifications/logs')
        .set(harness.alpha.authHeaders);
      expect(logsRes.status).toBe(200);
      expect(logsRes.body.data.items.length).toBeGreaterThanOrEqual(3);

      const smsLog = logsRes.body.data.items.find((l: any) => l.channel === 'SMS');
      expect(smsLog).toBeDefined();
      // Full phone number must never appear in notification log
      expect(smsLog.recipient).not.toContain('1712345678');
      expect(smsLog.recipient).toContain('****');
    });

    it('runs reconciliation and detects healthy state vs artificial ledger drift', async () => {
      const healthyRes = await request(app.getHttpServer())
        .post('/api/v1/jobs/run')
        .set(harness.alpha.authHeaders)
        .send({ jobType: JobType.RECONCILIATION });

      expect(healthyRes.status).toBe(200);
      const run = healthyRes.body.data.runs[0];
      expect(run.status).toBe(ReconciliationStatus.HEALTHY);
      expect(run.stockDiscrepancies).toBe(0);
      expect(run.customerDiscrepancies).toBe(0);
      expect(run.supplierDiscrepancies).toBe(0);
      expect(run.accountDiscrepancies).toBe(0);

      // Simulate cached drift on customer due balance and confirm reconciliation flags it
      await prisma.customer.update({
        where: { id: customerId },
        data: { current_due_paisa: 99999n },
      });

      const driftRes = await request(app.getHttpServer())
        .post('/api/v1/jobs/run')
        .set(harness.alpha.authHeaders)
        .send({ jobType: JobType.RECONCILIATION });
      expect(driftRes.status).toBe(200);
      expect(driftRes.body.data.runs[0].status).toBe(ReconciliationStatus.DISCREPANCY_FOUND);
      expect(driftRes.body.data.runs[0].customerDiscrepancies).toBe(1);

      // Restore cached balance so subsequent checks stay consistent
      await prisma.customer.update({
        where: { id: customerId },
        data: { current_due_paisa: 50000n },
      });

      const historyRes = await request(app.getHttpServer())
        .get('/api/v1/jobs/reconciliations')
        .set(harness.alpha.authHeaders);
      expect(historyRes.status).toBe(200);
      expect(historyRes.body.data.items.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('2. Audit Log Viewer & Tenant Data Backup ZIP', () => {
    it('lists tenant-scoped audit logs and enforces AUDIT_VIEW permission', async () => {
      const auditRes = await request(app.getHttpServer())
        .get('/api/v1/platform/audit-logs')
        .set(harness.alpha.authHeaders)
        .query({ search: 'REGISTER_SHOP' });

      expect(auditRes.status).toBe(200);
      expect(auditRes.body.data.items.length).toBeGreaterThanOrEqual(1);
      for (const item of auditRes.body.data.items) {
        expect(item.tenantId).toBe(harness.alpha.tenantId);
      }

      // Create cashier without AUDIT_VIEW
      const cashierEmail = `cashier-p13-${Date.now()}@alpha.com`;
      await request(app.getHttpServer())
        .post('/api/v1/users')
        .set(harness.alpha.authHeaders)
        .send({
          name: 'Cashier P13',
          email: cashierEmail,
          password: 'PasswordCashier123!',
          role: Role.CASHIER,
        });

      const cashierLogin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
        email: cashierEmail,
        password: 'PasswordCashier123!',
        tenantSlug: harness.alpha.tenantSlug,
      });

      const forbiddenAudit = await request(app.getHttpServer())
        .get('/api/v1/platform/audit-logs')
        .set('Authorization', `Bearer ${cashierLogin.body.data.tokens.accessToken}`);
      expect(forbiddenAudit.status).toBe(403);
    });

    it('exports a valid tenant backup ZIP without password hashes', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/platform/backup')
        .set(harness.alpha.authHeaders)
        .buffer(true)
        .parse((resStream, callback) => {
          const chunks: Buffer[] = [];
          resStream.on('data', (chunk: Buffer) => chunks.push(chunk));
          resStream.on('end', () => callback(null, Buffer.concat(chunks)));
        });

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/zip');

      const zip = await JSZip.loadAsync(res.body);
      expect(zip.file('manifest.json')).toBeTruthy();
      expect(zip.file('products.json')).toBeTruthy();
      expect(zip.file('users.json')).toBeTruthy();

      const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
      expect(manifest.tenant.id).toBe(harness.alpha.tenantId);
      expect(manifest.counts.products).toBeGreaterThanOrEqual(1);

      const usersJson = await zip.file('users.json')!.async('string');
      expect(usersJson).not.toContain('password_hash');
      expect(usersJson).not.toContain('manager_pin_hash');
    });
  });

  describe('3. Super-Admin, Plan Limits, Feature Flags & Tenant Suspension', () => {
    it('blocks non-super-admin users from super-admin endpoints', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/super-admin/tenants')
        .set(harness.alpha.authHeaders);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe(ApiErrorCode.FORBIDDEN);
    });

    it('allows super-admin to view overview, manage plans, enforce limits & feature flags, and suspend/activate tenants', async () => {
      const overviewRes = await request(app.getHttpServer())
        .get('/api/v1/super-admin/overview')
        .set(superAdminHeaders);
      expect(overviewRes.status).toBe(200);
      expect(overviewRes.body.data.totalTenants).toBeGreaterThanOrEqual(2);
      expect(overviewRes.body.data.plans.length).toBeGreaterThanOrEqual(4);

      const freePlan = overviewRes.body.data.plans.find((p: any) => p.code === PlanCode.FREE);
      const starterPlan = overviewRes.body.data.plans.find((p: any) => p.code === PlanCode.STARTER);
      expect(freePlan).toBeDefined();
      expect(starterPlan).toBeDefined();

      // Switch Alpha to FREE plan (maxBranches: 1, backupExport: false, dueReminders: false)
      const assignRes = await request(app.getHttpServer())
        .patch(`/api/v1/super-admin/tenants/${harness.alpha.tenantId}/plan`)
        .set(superAdminHeaders)
        .send({ planId: freePlan.id });
      expect(assignRes.status).toBe(200);
      expect(assignRes.body.data.plan.code).toBe(PlanCode.FREE);

      // Multi-branch should now be blocked by plan feature flag
      const branchRes = await request(app.getHttpServer())
        .post('/api/v1/branches')
        .set(harness.alpha.authHeaders)
        .send({ name: 'Second Branch', code: 'SEC-1' });
      expect(branchRes.status).toBe(403);
      expect(branchRes.body.error.code).toBe(ApiErrorCode.FEATURE_NOT_ENABLED);

      // Backup export should be blocked by plan feature flag
      const backupBlocked = await request(app.getHttpServer())
        .get('/api/v1/platform/backup')
        .set(harness.alpha.authHeaders);
      expect(backupBlocked.status).toBe(403);
      expect(backupBlocked.body.error.code).toBe(ApiErrorCode.FEATURE_NOT_ENABLED);

      // Due reminders job should be blocked by plan feature flag
      const dueBlocked = await request(app.getHttpServer())
        .post('/api/v1/jobs/run')
        .set(harness.alpha.authHeaders)
        .send({ jobType: JobType.DUE_REMINDERS });
      expect(dueBlocked.status).toBe(403);
      expect(dueBlocked.body.error.code).toBe(ApiErrorCode.FEATURE_NOT_ENABLED);

      // Create custom restricted plan with maxProducts = 1 to verify maxProducts limit
      const customPlanRes = await request(app.getHttpServer())
        .post('/api/v1/super-admin/plans')
        .set(superAdminHeaders)
        .send({
          code: `TINY_${Date.now().toString().slice(-6)}`,
          name: 'Tiny Test Plan',
          maxBranches: 1,
          maxUsers: 2,
          maxProducts: 1,
        });
      expect(customPlanRes.status).toBe(201);

      await request(app.getHttpServer())
        .patch(`/api/v1/super-admin/tenants/${harness.alpha.tenantId}/plan`)
        .set(superAdminHeaders)
        .send({ planId: customPlanRes.body.data.id });

      const prodLimitRes = await request(app.getHttpServer())
        .post('/api/v1/catalog/products')
        .set(harness.alpha.authHeaders)
        .send({
          name: 'Blocked Product',
          sku: 'BLOCKED-1',
          unitId,
          costPricePaisa: 1000,
          sellingPricePaisa: 1200,
        });
      expect(prodLimitRes.status).toBe(403);
      expect(prodLimitRes.body.error.code).toBe(ApiErrorCode.PLAN_LIMIT_EXCEEDED);

      // Suspend Alpha -> existing token immediately rejected with TENANT_SUSPENDED
      const suspendRes = await request(app.getHttpServer())
        .patch(`/api/v1/super-admin/tenants/${harness.alpha.tenantId}/status`)
        .set(superAdminHeaders)
        .send({ status: 'SUSPENDED', reason: 'Non-payment test' });
      expect(suspendRes.status).toBe(200);
      expect(suspendRes.body.data.status).toBe('SUSPENDED');

      const blockedWhileSuspended = await request(app.getHttpServer())
        .get('/api/v1/tenants/settings')
        .set(harness.alpha.authHeaders);
      expect(blockedWhileSuspended.status).toBe(403);
      expect(blockedWhileSuspended.body.error.code).toBe(ApiErrorCode.TENANT_SUSPENDED);

      // Reactivate Alpha -> access restored
      const activateRes = await request(app.getHttpServer())
        .patch(`/api/v1/super-admin/tenants/${harness.alpha.tenantId}/status`)
        .set(superAdminHeaders)
        .send({ status: 'ACTIVE' });
      expect(activateRes.status).toBe(200);
      expect(activateRes.body.data.status).toBe('ACTIVE');

      const restoredRes = await request(app.getHttpServer())
        .get('/api/v1/tenants/settings')
        .set(harness.alpha.authHeaders);
      expect(restoredRes.status).toBe(200);
    });
  });
});
