import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import JSZip from 'jszip';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { TotpService } from '../src/auth/services/totp.service.js';
import {
  setupTenantIsolationHarness,
  TenantIsolationHarness,
} from './harness/tenant-isolation.harness.js';
import {
  ApprovalActionType,
  ApprovalRequestStatus,
  ApprovalThresholdOperator,
  Role,
  SalePaymentMethod,
} from '@dokandesk/shared';

describe('Phase 33: Security+, 2FA, Sessions, Maker-Checker Approvals & Audit Diffs (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let totpService: TotpService;
  let harness: TenantIsolationHarness;

  let managerId: string;
  let managerEmail: string;
  let managerHeaders: { Authorization: string; 'x-tenant-id': string };
  let cashierEmail: string;
  let cashierHeaders: { Authorization: string; 'x-tenant-id': string };
  let unitId: string;
  let productId: string;
  let cashAccountId: string;
  let expenseCategoryId: string;

  const managerPassword = 'PasswordManager123!';
  const cashierPassword = 'PasswordCashier123!';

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
    process.env.SUPER_ADMIN_EMAILS = 'superadmin-p33@dokandesk.test';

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
    totpService = app.get(TotpService);

    const suffix = `p33-${Date.now()}`;
    harness = await setupTenantIsolationHarness(app, suffix);
    const server = app.getHttpServer();

    // Update owner to also act as super-admin email? Let's keep owner normal and test super-admin separately if needed.
    managerEmail = `manager-${suffix}@alpha.test`;
    const mgrCreate = await request(server)
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Manager',
        email: managerEmail,
        password: managerPassword,
        role: Role.MANAGER,
        branchIds: [harness.alpha.branchId],
        managerPin: '4321',
      });
    expect(mgrCreate.status).toBe(201);
    managerId = mgrCreate.body.data.id;

    const mgrLogin = await request(server).post('/api/v1/auth/login').send({
      email: managerEmail,
      password: managerPassword,
      tenantSlug: harness.alpha.tenantSlug,
    });
    expect(mgrLogin.status).toBe(200);
    managerHeaders = {
      Authorization: `Bearer ${mgrLogin.body.data.tokens.accessToken}`,
      'x-tenant-id': harness.alpha.tenantId,
    };

    cashierEmail = `cashier-${suffix}@alpha.test`;
    const cashCreate = await request(server)
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Cashier',
        email: cashierEmail,
        password: cashierPassword,
        role: Role.CASHIER,
        branchIds: [harness.alpha.branchId],
      });
    expect(cashCreate.status).toBe(201);

    const cashLogin = await request(server).post('/api/v1/auth/login').send({
      email: cashierEmail,
      password: cashierPassword,
      tenantSlug: harness.alpha.tenantSlug,
    });
    expect(cashLogin.status).toBe(200);
    cashierHeaders = {
      Authorization: `Bearer ${cashLogin.body.data.tokens.accessToken}`,
      'x-tenant-id': harness.alpha.tenantId,
    };

    // Seed unit, product, opening stock, money account, expense category
    const unitRes = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: 'pcs' });
    expect(unitRes.status).toBe(201);
    unitId = unitRes.body.data.id;

    const prodRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Security Test Phone',
        sku: `P33-${Date.now()}`,
        unitId,
        costPricePaisa: 100000,
        sellingPricePaisa: 150000,
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data.id;

    const openStockRes = await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId,
        quantity: 50,
        unitCostPaisa: 100000,
      });
    expect(openStockRes.status).toBe(201);

    const accountsRes = await request(server)
      .get('/api/v1/accounts/money-accounts')
      .set(harness.alpha.authHeaders);
    expect(accountsRes.status).toBe(200);
    cashAccountId = accountsRes.body.data.accounts.find((a: any) => a.type === 'CASH').id;

    const seedBalanceRes = await request(server)
      .post(`/api/v1/accounts/money-accounts/${cashAccountId}/transactions`)
      .set(harness.alpha.authHeaders)
      .send({
        type: 'DEPOSIT',
        amountPaisa: 500000,
        notes: 'Initial cash float',
      });
    expect(seedBalanceRes.status).toBe(201);

    const expCatRes = await request(server)
      .post('/api/v1/accounts/expense-categories')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Utilities' });
    expect(expCatRes.status).toBe(201);
    expenseCategoryId = expCatRes.body.data.id;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  // ================= 1. TOTP 2FA & BYPASS PREVENTION =================

  describe('TOTP 2FA & Recovery Codes', () => {
    let managerTotpSecret: string;
    let recoveryCodes: string[] = [];

    it('blocks Cashier from TOTP setup while allowing Manager setup with encrypted secret', async () => {
      const server = app.getHttpServer();

      const cashierSetup = await request(server)
        .post('/api/v1/auth/2fa/setup')
        .set(cashierHeaders);
      expect(cashierSetup.status).toBe(403);

      const setupRes = await request(server)
        .post('/api/v1/auth/2fa/setup')
        .set(managerHeaders);
      expect(setupRes.status).toBe(200);
      expect(setupRes.body.data.secret).toBeTruthy();
      expect(setupRes.body.data.otpauthUri).toContain('otpauth://totp/');
      expect(setupRes.body.data.qrSvg).toContain('<svg');
      managerTotpSecret = setupRes.body.data.secret;

      // Verify secret stored encrypted in DB (not plaintext)
      const dbUser = await prisma.user.findUnique({ where: { id: managerId } });
      expect(dbUser?.totp_enabled).toBe(false);
      expect(dbUser?.totp_pending_secret_encrypted).toBeTruthy();
      expect(dbUser?.totp_pending_secret_encrypted).not.toContain(managerTotpSecret);

      // Wrong code fails verification
      const badVerify = await request(server)
        .post('/api/v1/auth/2fa/verify-setup')
        .set(managerHeaders)
        .send({ code: '000000' });
      expect(badVerify.status).toBe(400);

      // Valid TOTP activates 2FA and returns 8 one-time recovery codes
      const validCode = totpService.generateTotpCode(managerTotpSecret);
      const okVerify = await request(server)
        .post('/api/v1/auth/2fa/verify-setup')
        .set(managerHeaders)
        .send({ code: validCode });
      expect(okVerify.status).toBe(200);
      expect(okVerify.body.data.enabled).toBe(true);
      expect(okVerify.body.data.recoveryCodes).toHaveLength(8);
      recoveryCodes = okVerify.body.data.recoveryCodes;

      // Status endpoint does NOT re-expose secret or recovery codes
      const statusRes = await request(server)
        .get('/api/v1/auth/2fa/status')
        .set(managerHeaders);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.enabled).toBe(true);
      expect(statusRes.body.data.remainingRecoveryCodesCount).toBe(8);
      expect(statusRes.body.data.secret).toBeUndefined();
      expect(statusRes.body.data.recoveryCodes).toBeUndefined();
    });

    it('issues 2FA challenge on login, blocks bypass attempts, and accepts TOTP & single-use recovery code', async () => {
      const server = app.getHttpServer();

      // 1. Login with password yields challengeToken only (no access/refresh tokens)
      const loginRes = await request(server).post('/api/v1/auth/login').send({
        email: managerEmail,
        password: managerPassword,
        tenantSlug: harness.alpha.tenantSlug,
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data.requiresTwoFactor).toBe(true);
      expect(loginRes.body.data.tokens).toBeUndefined();
      const challengeToken = loginRes.body.data.challengeToken;
      expect(challengeToken).toBeTruthy();

      // 2. 2FA bypass attempt: using challengeToken as Bearer token MUST fail (401)
      const bypassMe = await request(server)
        .get('/api/v1/auth/me')
        .set({
          Authorization: `Bearer ${challengeToken}`,
          'x-tenant-id': harness.alpha.tenantId,
        });
      expect(bypassMe.status).toBe(401);

      const bypassProducts = await request(server)
        .get('/api/v1/catalog/products')
        .set({
          Authorization: `Bearer ${challengeToken}`,
          'x-tenant-id': harness.alpha.tenantId,
        });
      expect(bypassProducts.status).toBe(401);

      // 3. Invalid TOTP code fails 2FA verification
      const bad2fa = await request(server)
        .post('/api/v1/auth/2fa/verify-login')
        .send({ challengeToken, code: '999999' });
      expect(bad2fa.status).toBe(401);

      // 4. Valid TOTP completes login
      const totpCode = totpService.generateTotpCode(managerTotpSecret);
      const ok2fa = await request(server)
        .post('/api/v1/auth/2fa/verify-login')
        .send({ challengeToken, code: totpCode });
      expect(ok2fa.status).toBe(200);
      expect(ok2fa.body.data.requiresTwoFactor).toBe(false);
      expect(ok2fa.body.data.tokens.accessToken).toBeTruthy();

      // 5. Replaying same challengeToken fails (single-use)
      const replayChallenge = await request(server)
        .post('/api/v1/auth/2fa/verify-login')
        .send({ challengeToken, code: totpCode });
      expect(replayChallenge.status).toBe(401);

      // 6. Login again and verify using a single-use recovery code
      const login2 = await request(server).post('/api/v1/auth/login').send({
        email: managerEmail,
        password: managerPassword,
        tenantSlug: harness.alpha.tenantSlug,
      });
      expect(login2.status).toBe(200);
      const challenge2 = login2.body.data.challengeToken;

      const recRes = await request(server)
        .post('/api/v1/auth/2fa/verify-login')
        .send({ challengeToken: challenge2, code: recoveryCodes[0] });
      expect(recRes.status).toBe(200);
      expect(recRes.body.data.tokens.accessToken).toBeTruthy();

      const statusAfterRec = await request(server)
        .get('/api/v1/auth/2fa/status')
        .set(managerHeaders);
      expect(statusAfterRec.body.data.remainingRecoveryCodesCount).toBe(7);

      // 7. Reusing the same recovery code fails
      const login3 = await request(server).post('/api/v1/auth/login').send({
        email: managerEmail,
        password: managerPassword,
        tenantSlug: harness.alpha.tenantSlug,
      });
      const reuseRec = await request(server)
        .post('/api/v1/auth/2fa/verify-login')
        .send({ challengeToken: login3.body.data.challengeToken, code: recoveryCodes[0] });
      expect(reuseRec.status).toBe(401);
    });
  });

  // ================= 2. SESSIONS & REFRESH TOKEN REUSE DETECTION =================

  describe('Active Sessions & Refresh Token Reuse Detection', () => {
    it('lists sessions, supports remote logout, and revokes entire session on refresh token reuse', async () => {
      const server = app.getHttpServer();

      // Login Device A and Device B as Cashier
      const devA = await request(server)
        .post('/api/v1/auth/login')
        .set('x-device-name', 'POS Counter A')
        .send({
          email: cashierEmail,
          password: cashierPassword,
          tenantSlug: harness.alpha.tenantSlug,
        });
      expect(devA.status).toBe(200);
      const devAToken = devA.body.data.tokens.accessToken;
      const devARefresh1 = devA.body.data.tokens.refreshToken;
      const devASessionId = devA.body.data.sessionId;

      const devB = await request(server)
        .post('/api/v1/auth/login')
        .set('x-device-name', 'Handheld B')
        .send({
          email: cashierEmail,
          password: cashierPassword,
          tenantSlug: harness.alpha.tenantSlug,
        });
      expect(devB.status).toBe(200);
      const devBToken = devB.body.data.tokens.accessToken;
      const devBSessionId = devB.body.data.sessionId;

      // List sessions from Device A
      const sessionsRes = await request(server)
        .get('/api/v1/auth/sessions')
        .set({ Authorization: `Bearer ${devAToken}`, 'x-tenant-id': harness.alpha.tenantId });
      expect(sessionsRes.status).toBe(200);
      const activeSessions = sessionsRes.body.data.filter((s: any) => s.isActive);
      expect(activeSessions.length).toBeGreaterThanOrEqual(2);
      expect(activeSessions.find((s: any) => s.id === devASessionId)?.isCurrent).toBe(true);
      expect(activeSessions.find((s: any) => s.id === devBSessionId)?.deviceName).toBe(
        'Handheld B',
      );

      // Remote logout Device B from Device A
      const remoteLogout = await request(server)
        .delete(`/api/v1/auth/sessions/${devBSessionId}`)
        .set({ Authorization: `Bearer ${devAToken}`, 'x-tenant-id': harness.alpha.tenantId });
      expect(remoteLogout.status).toBe(200);

      // Device B's access token is immediately rejected by JwtAuthGuard
      const devBCheck = await request(server)
        .get('/api/v1/auth/me')
        .set({ Authorization: `Bearer ${devBToken}`, 'x-tenant-id': harness.alpha.tenantId });
      expect(devBCheck.status).toBe(401);

      // Refresh rotation on Device A: rt1 -> rt2
      const refreshOk = await request(server)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: devARefresh1 });
      expect(refreshOk.status).toBe(200);
      const devARefresh2 = refreshOk.body.data.refreshToken;
      const devAToken2 = refreshOk.body.data.accessToken;

      // Attacker replays rotated rt1 -> REUSE DETECTED!
      const reuseRes = await request(server)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: devARefresh1 });
      expect(reuseRes.status).toBe(401);
      expect(reuseRes.body.error.message.toLowerCase()).toContain('reuse');

      // Legitimate rt2 and Device A's access token must BOTH be revoked now!
      const rt2AfterReuse = await request(server)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: devARefresh2 });
      expect(rt2AfterReuse.status).toBe(401);

      const at2AfterReuse = await request(server)
        .get('/api/v1/auth/me')
        .set({ Authorization: `Bearer ${devAToken2}`, 'x-tenant-id': harness.alpha.tenantId });
      expect(at2AfterReuse.status).toBe(401);

      // Verify audit log captured REFRESH_TOKEN_REUSE_DETECTED
      const reuseAudit = await prisma.auditLog.findFirst({
        where: {
          tenant_id: harness.alpha.tenantId,
          action: 'REFRESH_TOKEN_REUSE_DETECTED',
        },
      });
      expect(reuseAudit).toBeTruthy();
    });
  });

  // ================= 3. MAKER-CHECKER APPROVALS & INBOX =================

  describe('Maker-Checker Approvals, Self-Approval Block & Double-Approve No-Op', () => {
    it('configures rules, blocks self-approval, executes exactly once on approve, and treats double-approve as no-op', async () => {
      const server = app.getHttpServer();

      // Create configurable approval rules for all 4 domains
      const stockRuleRes = await request(server)
        .post('/api/v1/approvals/rules')
        .set(harness.alpha.authHeaders)
        .send({
          name: 'Stock Adjustment > 5 units',
          actionType: ApprovalActionType.STOCK_ADJUSTMENT,
          thresholdValue: 5,
          thresholdOperator: ApprovalThresholdOperator.GT,
          approverRoles: [Role.OWNER, Role.MANAGER],
        });
      expect(stockRuleRes.status).toBe(201);

      const expRuleRes = await request(server)
        .post('/api/v1/approvals/rules')
        .set(harness.alpha.authHeaders)
        .send({
          name: 'Expense > 500 BDT',
          actionType: ApprovalActionType.EXPENSE,
          thresholdValue: 50000,
          thresholdOperator: ApprovalThresholdOperator.GT,
          approverRoles: [Role.OWNER, Role.MANAGER, Role.ACCOUNTANT],
        });
      expect(expRuleRes.status).toBe(201);

      const priceRuleRes = await request(server)
        .post('/api/v1/approvals/rules')
        .set(harness.alpha.authHeaders)
        .send({
          name: 'Price Change > 10%',
          actionType: ApprovalActionType.PRICE_CHANGE,
          thresholdValue: 10,
          thresholdOperator: ApprovalThresholdOperator.GT,
          approverRoles: [Role.OWNER, Role.MANAGER],
        });
      expect(priceRuleRes.status).toBe(201);

      const discountRuleRes = await request(server)
        .post('/api/v1/approvals/rules')
        .set(harness.alpha.authHeaders)
        .send({
          name: 'Discount Override > 15%',
          actionType: ApprovalActionType.DISCOUNT_OVERRIDE,
          thresholdValue: 15,
          thresholdOperator: ApprovalThresholdOperator.GT,
          approverRoles: [Role.OWNER, Role.MANAGER],
        });
      expect(discountRuleRes.status).toBe(201);

      // A. STOCK_ADJUSTMENT over threshold (Owner submits +10 -> PENDING_APPROVAL)
      const adjRes = await request(server)
        .post('/api/v1/inventory/adjustments')
        .set(harness.alpha.authHeaders)
        .send({
          branchId: harness.alpha.branchId,
          productId,
          quantityDelta: 10,
          reason: 'Physical recount',
        });
      expect(adjRes.status).toBe(201);
      expect(adjRes.body.data.requiresApproval).toBe(true);
      expect(adjRes.body.data.status).toBe('PENDING_APPROVAL');
      const stockReqId = adjRes.body.data.approvalRequest.id;

      // Stock level is still 50 (not 60) before approval
      const levelBefore = await request(server)
        .get(`/api/v1/inventory/levels/${harness.alpha.branchId}/${productId}`)
        .set(harness.alpha.authHeaders);
      expect(Number(levelBefore.body.data.current_quantity)).toBe(50);

      // Manager sees unread notification in inbox
      const mgrNotifs = await request(server)
        .get('/api/v1/approvals/notifications?unreadOnly=true')
        .set(managerHeaders);
      expect(mgrNotifs.status).toBe(200);
      expect(mgrNotifs.body.data.unreadCount).toBeGreaterThanOrEqual(1);
      expect(
        mgrNotifs.body.data.items.some((n: any) => n.approvalRequestId === stockReqId),
      ).toBe(true);

      // SELF-APPROVAL BLOCKED: Owner cannot approve own request
      const selfApprove = await request(server)
        .post(`/api/v1/approvals/requests/${stockReqId}/approve`)
        .set(harness.alpha.authHeaders)
        .send({ note: 'Trying to self-approve' });
      expect(selfApprove.status).toBe(403);

      // Cashier cannot approve (missing APPROVALS_REVIEW permission)
      const cashierApprove = await request(server)
        .post(`/api/v1/approvals/requests/${stockReqId}/approve`)
        .set(cashierHeaders)
        .send({ note: 'Unauthorized' });
      expect(cashierApprove.status).toBe(403);

      // Manager approves -> executes ONCE (50 -> 60)
      const mgrApprove = await request(server)
        .post(`/api/v1/approvals/requests/${stockReqId}/approve`)
        .set(managerHeaders)
        .send({ note: 'Verified recount sheet' });
      expect(mgrApprove.status).toBe(200);
      expect(mgrApprove.body.data.executed).toBe(true);
      expect(mgrApprove.body.data.alreadyProcessed).toBe(false);
      expect(mgrApprove.body.data.request.status).toBe(ApprovalRequestStatus.APPROVED);

      const levelAfter1 = await request(server)
        .get(`/api/v1/inventory/levels/${harness.alpha.branchId}/${productId}`)
        .set(harness.alpha.authHeaders);
      expect(Number(levelAfter1.body.data.current_quantity)).toBe(60);

      // DOUBLE-APPROVE IS A NO-OP: second approve returns alreadyProcessed=true, executed=false, stock remains 60
      const doubleApprove = await request(server)
        .post(`/api/v1/approvals/requests/${stockReqId}/approve`)
        .set(managerHeaders)
        .send({ note: 'Second click' });
      expect(doubleApprove.status).toBe(200);
      expect(doubleApprove.body.data.alreadyProcessed).toBe(true);
      expect(doubleApprove.body.data.executed).toBe(false);

      const levelAfter2 = await request(server)
        .get(`/api/v1/inventory/levels/${harness.alpha.branchId}/${productId}`)
        .set(harness.alpha.authHeaders);
      expect(Number(levelAfter2.body.data.current_quantity)).toBe(60);

      // B. EXPENSE over threshold (Manager submits 100,000 paisa -> Owner approves -> debited once)
      const expRes = await request(server)
        .post('/api/v1/accounts/expenses')
        .set(managerHeaders)
        .send({
          categoryId: expenseCategoryId,
          moneyAccountId: cashAccountId,
          title: 'Generator Repair',
          amountPaisa: 100000,
        });
      expect(expRes.status).toBe(201);
      expect(expRes.body.data.requiresApproval).toBe(true);
      const expReqId = expRes.body.data.approvalRequest.id;

      // Account balance still 500,000 before approval
      const accBefore = await request(server)
        .get(`/api/v1/accounts/money-accounts/${cashAccountId}`)
        .set(harness.alpha.authHeaders);
      expect(Number(accBefore.body.data.current_balance_paisa)).toBe(500000);

      const expApprove = await request(server)
        .post(`/api/v1/approvals/requests/${expReqId}/approve`)
        .set(harness.alpha.authHeaders)
        .send({ note: 'Approved repair bill' });
      expect(expApprove.status).toBe(200);
      expect(expApprove.body.data.executed).toBe(true);

      const accAfter = await request(server)
        .get(`/api/v1/accounts/money-accounts/${cashAccountId}`)
        .set(harness.alpha.authHeaders);
      expect(Number(accAfter.body.data.current_balance_paisa)).toBe(400000);

      // C. PRICE_CHANGE over 10% (Manager proposes +50% -> Owner rejects; then Manager proposes +20% -> Owner approves)
      const priceReqRes = await request(server)
        .patch(`/api/v1/catalog/products/${productId}`)
        .set(managerHeaders)
        .send({
          sellingPricePaisa: 225000,
          priceChangeReason: 'Too steep',
        });
      expect(priceReqRes.status).toBe(200);
      expect(priceReqRes.body.data.requiresApproval).toBe(true);
      const rejectedPriceReqId = priceReqRes.body.data.approvalRequest.id;

      const rejectRes = await request(server)
        .post(`/api/v1/approvals/requests/${rejectedPriceReqId}/reject`)
        .set(harness.alpha.authHeaders)
        .send({ note: 'Too high' });
      expect(rejectRes.status).toBe(200);
      expect(rejectRes.body.data.status).toBe(ApprovalRequestStatus.REJECTED);

      // Approving a rejected request fails
      const approveRejected = await request(server)
        .post(`/api/v1/approvals/requests/${rejectedPriceReqId}/approve`)
        .set(harness.alpha.authHeaders)
        .send({});
      expect(approveRejected.status).toBe(400);

      // D. DISCOUNT_OVERRIDE > 15% (Cashier checks out with 20% discount -> Manager approves -> sale created once)
      const checkoutRes = await request(server)
        .post('/api/v1/sales')
        .set(cashierHeaders)
        .send({
          branchId: harness.alpha.branchId,
          items: [{ productId, quantity: 1 }],
          orderDiscountPercent: 20,
          payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 129000 }],
          notes: 'VIP bulk buyer discount',
        });
      expect(checkoutRes.status).toBe(201);
      expect(checkoutRes.body.data.requiresApproval).toBe(true);
      const saleReqId = checkoutRes.body.data.approvalRequest.id;

      // Stock still 60 before approval
      const stockPreSale = await request(server)
        .get(`/api/v1/inventory/levels/${harness.alpha.branchId}/${productId}`)
        .set(harness.alpha.authHeaders);
      expect(Number(stockPreSale.body.data.current_quantity)).toBe(60);

      const saleApprove = await request(server)
        .post(`/api/v1/approvals/requests/${saleReqId}/approve`)
        .set(managerHeaders)
        .send({ note: 'Approved VIP discount' });
      expect(saleApprove.status).toBe(200);
      expect(saleApprove.body.data.executed).toBe(true);
      expect(saleApprove.body.data.request.executionResult.invoiceNumber).toBeTruthy();

      const stockPostSale = await request(server)
        .get(`/api/v1/inventory/levels/${harness.alpha.branchId}/${productId}`)
        .set(harness.alpha.authHeaders);
      expect(Number(stockPostSale.body.data.current_quantity)).toBe(59);
    });
  });

  // ================= 4. AUDIT DIFFS, EXPORT, RETENTION & DELETION FLOW =================

  describe('Field-Level Audit Diffs, Audit Export, Retention & Deletion Flow', () => {
    it('records field-level before/after diffs and exports audit logs as CSV and JSON', async () => {
      const server = app.getHttpServer();

      const updateRes = await request(server)
        .patch('/api/v1/tenants/settings')
        .set(harness.alpha.authHeaders)
        .send({
          vatRatePercent: 10,
          requireOpenShift: true,
        });
      expect(updateRes.status).toBe(200);

      const logsRes = await request(server)
        .get('/api/v1/platform/audit-logs?action=UPDATE_TENANT_SETTINGS')
        .set(harness.alpha.authHeaders);
      expect(logsRes.status).toBe(200);
      const latest = logsRes.body.data.items[0];
      expect(latest).toBeTruthy();
      expect(Array.isArray(latest.diffs)).toBe(true);
      const vatDiff = latest.diffs.find((d: any) => d.field === 'vatRatePercent');
      expect(vatDiff).toEqual({
        field: 'vatRatePercent',
        before: 7.5,
        after: 10,
        changeType: 'MODIFIED',
      });

      const detailRes = await request(server)
        .get(`/api/v1/platform/audit-logs/${latest.id}`)
        .set(harness.alpha.authHeaders);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.diffs.length).toBeGreaterThanOrEqual(2);

      const csvExport = await request(server)
        .get('/api/v1/platform/audit-logs/export?format=csv')
        .set(harness.alpha.authHeaders);
      expect(csvExport.status).toBe(200);
      expect(csvExport.headers['content-type']).toContain('text/csv');
      expect(csvExport.text).toContain('changedFields');
      expect(csvExport.text).toContain('UPDATE_TENANT_SETTINGS');

      const jsonExport = await request(server)
        .get('/api/v1/platform/audit-logs/export?format=json')
        .set(harness.alpha.authHeaders);
      expect(jsonExport.status).toBe(200);
      const parsedJson = JSON.parse(jsonExport.text);
      expect(Array.isArray(parsedJson.items)).toBe(true);
      expect(parsedJson.items[0].diffs).toBeDefined();
    });

    it('manages data retention settings, tenant data export, and tenant deletion request lifecycle', async () => {
      const server = app.getHttpServer();

      // Update retention settings
      const retPatch = await request(server)
        .patch('/api/v1/platform/retention')
        .set(harness.alpha.authHeaders)
        .send({
          auditLogRetentionDays: 730,
          notificationLogRetentionDays: 60,
          sessionRetentionDays: 14,
        });
      expect(retPatch.status).toBe(200);
      expect(retPatch.body.data.auditLogRetentionDays).toBe(730);
      expect(retPatch.body.data.sessionRetentionDays).toBe(14);

      // Run retention cleanup (append-only audit_logs remain untouched)
      const auditCountBefore = await prisma.auditLog.count({
        where: { tenant_id: harness.alpha.tenantId },
      });
      const retRun = await request(server)
        .post('/api/v1/platform/retention/run')
        .set(harness.alpha.authHeaders);
      expect(retRun.status).toBe(200);
      expect(retRun.body.data.deletedCounts).toBeDefined();
      const auditCountAfter = await prisma.auditLog.count({
        where: { tenant_id: harness.alpha.tenantId },
      });
      expect(auditCountAfter).toBeGreaterThanOrEqual(auditCountBefore);

      // Data portability export ZIP
      const zipRes = await request(server)
        .get('/api/v1/platform/data-export')
        .set(harness.alpha.authHeaders)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(zipRes.status).toBe(200);
      const zip = await JSZip.loadAsync(zipRes.body);
      expect(zip.file('manifest.json')).toBeTruthy();
      expect(zip.file('approval_rules.json')).toBeTruthy();
      expect(zip.file('approval_requests.json')).toBeTruthy();

      // Deletion request: wrong confirmation phrase fails
      const badPhrase = await request(server)
        .post('/api/v1/platform/deletion-requests')
        .set(harness.alpha.authHeaders)
        .send({
          reason: 'Closing business',
          confirmationPhrase: 'WRONG PHRASE',
          gracePeriodDays: 14,
        });
      expect(badPhrase.status).toBe(400);

      // Non-owner (Manager) blocked
      const mgrDel = await request(server)
        .post('/api/v1/platform/deletion-requests')
        .set(managerHeaders)
        .send({
          reason: 'Closing business',
          confirmationPhrase: `DELETE ${harness.alpha.tenantSlug}`,
          gracePeriodDays: 14,
        });
      expect(mgrDel.status).toBe(403);

      // Owner creates deletion request
      const delCreate = await request(server)
        .post('/api/v1/platform/deletion-requests')
        .set(harness.alpha.authHeaders)
        .send({
          reason: 'Consolidating shop branches',
          confirmationPhrase: `DELETE ${harness.alpha.tenantSlug}`,
          gracePeriodDays: 14,
        });
      expect(delCreate.status).toBe(201);
      expect(delCreate.body.data.status).toBe('SCHEDULED');
      const delReqId = delCreate.body.data.id;

      // Cancel deletion request
      const delCancel = await request(server)
        .post(`/api/v1/platform/deletion-requests/${delReqId}/cancel`)
        .set(harness.alpha.authHeaders)
        .send({ reason: 'Changed mind' });
      expect(delCancel.status).toBe(200);
      expect(delCancel.body.data.status).toBe('CANCELLED');
    });
  });
});
