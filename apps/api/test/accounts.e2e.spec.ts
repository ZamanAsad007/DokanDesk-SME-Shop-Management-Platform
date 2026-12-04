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
  AccountTransactionType,
  ApiErrorCode,
  MoneyAccountType,
  Role,
  SalePaymentMethod,
} from '@dokandesk/shared';

describe('Accounts, Expenses, Cash Book, Day Book & Simple P&L (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;
  let prisma: PrismaService;

  let cashierToken: string;
  let accountantToken: string;
  let cashAccountId: string;
  let bankAccountId: string;
  let rentCategoryId: string;
  let expenseId: string;
  let attachmentId: string;
  let unitId: string;
  let productId: string;
  let customerId: string;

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
    harness = await setupTenantIsolationHarness(app, `accounts-${Date.now()}`);

    // Create Cashier and Accountant in Tenant Alpha
    const cashierRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Accounts Test Cashier',
        email: `acc-cashier-${Date.now()}@alpha.fake`,
        password: 'PasswordCashier123!',
        role: Role.CASHIER,
        branchIds: [harness.alpha.branchId],
      });
    expect(cashierRes.status).toBe(201);

    const cashierLogin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      tenantSlug: harness.alpha.tenantSlug,
      email: cashierRes.body.data.email,
      password: 'PasswordCashier123!',
    });
    expect(cashierLogin.status).toBe(200);
    cashierToken = `Bearer ${cashierLogin.body.data.tokens.accessToken}`;

    const accRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Shop Accountant',
        email: `acc-accountant-${Date.now()}@alpha.fake`,
        password: 'PasswordAccountant123!',
        role: Role.ACCOUNTANT,
        branchIds: [harness.alpha.branchId],
      });
    expect(accRes.status).toBe(201);

    const accLogin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      tenantSlug: harness.alpha.tenantSlug,
      email: accRes.body.data.email,
      password: 'PasswordAccountant123!',
    });
    expect(accLogin.status).toBe(200);
    accountantToken = `Bearer ${accLogin.body.data.tokens.accessToken}`;

    // Seed Unit, Product (with stock), and Customer for P&L / Sales integration
    const unitRes = await request(app.getHttpServer())
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: `PCS${Date.now().toString().slice(-4)}` });
    expect(unitRes.status).toBe(201);
    unitId = unitRes.body.data.id;

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Premium Cooking Oil 1L',
        sku: `OIL-${Date.now()}`,
        unitId,
        costPricePaisa: 12000, // 120.00 BDT
        sellingPricePaisa: 18000, // 180.00 BDT
        vatRatePercent: 5,
        reorderLevel: 5,
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data.id;

    const adjRes = await request(app.getHttpServer())
      .post('/api/v1/inventory/adjustments')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId,
        quantityDelta: 50,
        reason: 'OPENING_STOCK',
        notes: 'Initial stock for P&L test',
      });
    expect(adjRes.status).toBe(201);

    const custRes = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Baki Customer',
        phone: `017${Date.now().toString().slice(-8)}`,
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

  it('provisions default accounts and supports custom account creation, deposits, withdrawals & transfers', async () => {
    // List provisions default Cash, Bank, Mobile Money
    const listRes = await request(app.getHttpServer())
      .get('/api/v1/accounts/money-accounts')
      .set(harness.alpha.authHeaders);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data.accounts.length).toBeGreaterThanOrEqual(3);
    const defaultCash = listRes.body.data.accounts.find(
      (a: any) => a.type === MoneyAccountType.CASH && a.is_default,
    );
    expect(defaultCash).toBeDefined();
    cashAccountId = defaultCash.id;

    // Create dedicated Bank account with opening balance 50,000 paisa
    const createBankRes = await request(app.getHttpServer())
      .post('/api/v1/accounts/money-accounts')
      .set('Authorization', accountantToken)
      .set('x-tenant-id', harness.alpha.tenantId)
      .send({
        name: 'BRAC Bank Operating',
        type: MoneyAccountType.BANK,
        provider: 'BRAC Bank',
        accountNumber: '1234567890',
        openingBalancePaisa: 50000,
        isDefault: false,
      });
    expect(createBankRes.status).toBe(201);
    bankAccountId = createBankRes.body.data.id;
    expect(createBankRes.body.data.current_balance_paisa).toBe(50000);

    // Deposit 100,000 paisa into Cash in Hand
    const depositRes = await request(app.getHttpServer())
      .post(`/api/v1/accounts/money-accounts/${cashAccountId}/transactions`)
      .set(harness.alpha.authHeaders)
      .send({
        type: AccountTransactionType.DEPOSIT,
        amountPaisa: 100000,
        notes: 'Owner capital injection',
      });
    expect(depositRes.status).toBe(201);
    expect(depositRes.body.data.balance_after_paisa).toBe(100000);

    // Reject withdrawal exceeding balance
    const overWithdrawRes = await request(app.getHttpServer())
      .post(`/api/v1/accounts/money-accounts/${cashAccountId}/transactions`)
      .set(harness.alpha.authHeaders)
      .send({
        type: AccountTransactionType.WITHDRAWAL,
        amountPaisa: 250000,
        notes: 'Excessive withdrawal',
      });
    expect(overWithdrawRes.status).toBe(400);

    // Transfer 30,000 paisa from Cash in Hand -> BRAC Bank
    const transferRes = await request(app.getHttpServer())
      .post('/api/v1/accounts/money-accounts/transfer')
      .set(harness.alpha.authHeaders)
      .send({
        fromAccountId: cashAccountId,
        toAccountId: bankAccountId,
        amountPaisa: 30000,
        notes: 'Daily bank deposit',
      });
    expect(transferRes.status).toBe(201);
    expect(transferRes.body.data.outTransaction.balance_after_paisa).toBe(70000);
    expect(transferRes.body.data.inTransaction.balance_after_paisa).toBe(80000);
  });

  it('prevents balance drift under 10 concurrent deposits into the same money account', async () => {
    const beforeRes = await request(app.getHttpServer())
      .get(`/api/v1/accounts/money-accounts/${bankAccountId}`)
      .set(harness.alpha.authHeaders);
    const startBal = beforeRes.body.data.current_balance_paisa;

    const results = await Promise.all(
      Array.from({ length: 10 }).map((_, idx) =>
        request(app.getHttpServer())
          .post(`/api/v1/accounts/money-accounts/${bankAccountId}/transactions`)
          .set(harness.alpha.authHeaders)
          .send({
            type: AccountTransactionType.DEPOSIT,
            amountPaisa: 1000,
            notes: `Concurrent deposit #${idx + 1}`,
          }),
      ),
    );

    expect(results.every((r) => r.status === 201)).toBe(true);

    const afterRes = await request(app.getHttpServer())
      .get(`/api/v1/accounts/money-accounts/${bankAccountId}`)
      .set(harness.alpha.authHeaders);
    expect(afterRes.body.data.current_balance_paisa).toBe(startBal + 10000);
  });

  it('enforces strictly append-only account_transactions in PostgreSQL', async () => {
    const txRow = await prisma.accountTransaction.findFirst({
      where: { tenant_id: harness.alpha.tenantId },
    });
    expect(txRow).toBeDefined();

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE account_transactions SET amount_paisa = 999999 WHERE id = '${txRow!.id}'::uuid`,
      ),
    ).rejects.toThrow(/append-only/i);

    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM account_transactions WHERE id = '${txRow!.id}'::uuid`,
      ),
    ).rejects.toThrow(/append-only/i);
  });

  it('manages expense categories, expenses, attachments, and compensating void reversals', async () => {
    // Create category
    const catRes = await request(app.getHttpServer())
      .post('/api/v1/accounts/expense-categories')
      .set('Authorization', accountantToken)
      .set('x-tenant-id', harness.alpha.tenantId)
      .send({ name: 'Shop Rent', description: 'Monthly branch rent' });
    expect(catRes.status).toBe(201);
    rentCategoryId = catRes.body.data.id;

    // Create posted expense (15,000 paisa from Cash in Hand)
    const expRes = await request(app.getHttpServer())
      .post('/api/v1/accounts/expenses')
      .set('Authorization', accountantToken)
      .set('x-tenant-id', harness.alpha.tenantId)
      .send({
        categoryId: rentCategoryId,
        moneyAccountId: cashAccountId,
        branchId: harness.alpha.branchId,
        title: 'December Shop Rent',
        amountPaisa: 15000,
        vendorName: 'Dhaka Properties Ltd',
      });
    expect(expRes.status).toBe(201);
    expenseId = expRes.body.data.id;
    expect(expRes.body.data.status).toBe('POSTED');

    // Cash balance decreased from 70,000 -> 55,000
    const cashAfterExp = await request(app.getHttpServer())
      .get(`/api/v1/accounts/money-accounts/${cashAccountId}`)
      .set(harness.alpha.authHeaders);
    expect(cashAfterExp.body.data.current_balance_paisa).toBe(55000);

    // Upload valid PNG attachment
    const pngBase64 = Buffer.from('fake-png-bytes-for-receipt').toString('base64');
    const attRes = await request(app.getHttpServer())
      .post(`/api/v1/accounts/expenses/${expenseId}/attachments`)
      .set(harness.alpha.authHeaders)
      .send({
        filename: 'rent-receipt.png',
        mimetype: 'image/png',
        base64Data: pngBase64,
      });
    expect(attRes.status).toBe(201);
    attachmentId = attRes.body.data.id;

    // Download attachment
    const dlRes = await request(app.getHttpServer())
      .get(`/api/v1/accounts/expenses/${expenseId}/attachments/${attachmentId}/download`)
      .set(harness.alpha.authHeaders);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['content-type']).toContain('image/png');

    // Reject disallowed attachment MIME type
    const badAttRes = await request(app.getHttpServer())
      .post(`/api/v1/accounts/expenses/${expenseId}/attachments`)
      .set(harness.alpha.authHeaders)
      .send({
        filename: 'script.sh',
        mimetype: 'application/x-sh',
        base64Data: pngBase64,
      });
    expect(badAttRes.status).toBe(400);

    // Create a second expense and void it to verify compensating reversal
    const exp2Res = await request(app.getHttpServer())
      .post('/api/v1/accounts/expenses')
      .set(harness.alpha.authHeaders)
      .send({
        categoryId: rentCategoryId,
        moneyAccountId: cashAccountId,
        title: 'Mistaken Duplicate Expense',
        amountPaisa: 5000,
      });
    expect(exp2Res.status).toBe(201);
    const exp2Id = exp2Res.body.data.id;

    const voidRes = await request(app.getHttpServer())
      .post(`/api/v1/accounts/expenses/${exp2Id}/void`)
      .set(harness.alpha.authHeaders)
      .send({ reason: 'Entered twice by mistake' });
    expect(voidRes.status).toBe(201);
    expect(voidRes.body.data.status).toBe('VOIDED');

    // Cash balance restored back to 55,000
    const cashAfterVoid = await request(app.getHttpServer())
      .get(`/api/v1/accounts/money-accounts/${cashAccountId}`)
      .set(harness.alpha.authHeaders);
    expect(cashAfterVoid.body.data.current_balance_paisa).toBe(55000);
  });

  it('integrates POS sales and customer due collections into Cash Book, Day Book, and Simple P&L', async () => {
    // Sell 2 units of Oil (sellingPrice 18,000 * 2 = 36,000; 5% VAT = 1,800; total = 37,800; cost 12,000 * 2 = 24,000)
    // Split payment: 20,000 CASH + 17,800 DUE
    const saleRes = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        items: [{ productId, quantity: 2 }],
        payments: [
          { method: SalePaymentMethod.CASH, amountPaisa: 20000 },
          { method: SalePaymentMethod.DUE, amountPaisa: 17800 },
        ],
      });
    expect(saleRes.status).toBe(201);

    // Collect 6,000 paisa due via CASH
    const collectRes = await request(app.getHttpServer())
      .post(`/api/v1/customers/${customerId}/payments`)
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        amountPaisa: 6000,
        paymentMethod: 'CASH',
      });
    expect(collectRes.status).toBe(201);

    // Cash in Hand should now be 55,000 + 20,000 + 6,000 = 81,000
    const cashBookRes = await request(app.getHttpServer())
      .get('/api/v1/accounts/cash-book')
      .set(harness.alpha.authHeaders);
    expect(cashBookRes.status).toBe(200);
    expect(cashBookRes.body.data.summary.closingBalancePaisa).toBe(81000);

    // Day Book
    const todayStr = new Date().toISOString().slice(0, 10);
    const dayBookRes = await request(app.getHttpServer())
      .get(`/api/v1/accounts/day-book?date=${todayStr}`)
      .set(harness.alpha.authHeaders);
    expect(dayBookRes.status).toBe(200);
    expect(dayBookRes.body.data.sales.totalPaisa).toBe(37800);
    expect(dayBookRes.body.data.sales.vatPaisa).toBe(1800);
    expect(dayBookRes.body.data.customerCollections.totalPaisa).toBe(6000);
    expect(dayBookRes.body.data.expenses.totalPaisa).toBe(15000);

    // Simple P&L:
    // Revenue (excl. VAT) = 36,000; VAT = 1,800; COGS = 24,000; Gross Profit = 12,000; Posted Expenses = 15,000; Net Profit = -3,000
    const pnlRes = await request(app.getHttpServer())
      .get('/api/v1/accounts/pnl')
      .set(harness.alpha.authHeaders);
    expect(pnlRes.status).toBe(200);
    expect(pnlRes.body.data.grossSalesPaisa).toBe(36000);
    expect(pnlRes.body.data.netRevenuePaisa).toBe(36000);
    expect(pnlRes.body.data.vatCollectedPaisa).toBe(1800);
    expect(pnlRes.body.data.cogsPaisa).toBe(24000);
    expect(pnlRes.body.data.grossProfitPaisa).toBe(12000);
    expect(pnlRes.body.data.expensesPaisa).toBe(15000);
    expect(pnlRes.body.data.netProfitPaisa).toBe(-3000);

    // Receivables/Payables summary: customer remaining due = 17,800 - 6,000 = 11,800
    const rpRes = await request(app.getHttpServer())
      .get('/api/v1/accounts/receivables-payables')
      .set(harness.alpha.authHeaders);
    expect(rpRes.status).toBe(200);
    expect(rpRes.body.data.totalCustomerReceivablesPaisa).toBe(11800);
  });

  it('enforces RBAC and strict cross-tenant isolation across accounts and expenses', async () => {
    // Cashier cannot view accounts or create expenses
    const cashierAccounts = await request(app.getHttpServer())
      .get('/api/v1/accounts/money-accounts')
      .set('Authorization', cashierToken)
      .set('x-tenant-id', harness.alpha.tenantId);
    expect(cashierAccounts.status).toBe(403);
    expect(cashierAccounts.body.error.code).toBe(ApiErrorCode.FORBIDDEN);

    const cashierPnl = await request(app.getHttpServer())
      .get('/api/v1/accounts/pnl')
      .set('Authorization', cashierToken)
      .set('x-tenant-id', harness.alpha.tenantId);
    expect(cashierPnl.status).toBe(403);

    // Tenant Beta cannot access Tenant Alpha's money account, expense, or attachment
    const betaGetAccount = await request(app.getHttpServer())
      .get(`/api/v1/accounts/money-accounts/${cashAccountId}`)
      .set(harness.beta.authHeaders);
    expect(betaGetAccount.status).toBe(404);

    const betaGetExpense = await request(app.getHttpServer())
      .get(`/api/v1/accounts/expenses/${expenseId}`)
      .set(harness.beta.authHeaders);
    expect(betaGetExpense.status).toBe(404);

    const betaDownloadAtt = await request(app.getHttpServer())
      .get(`/api/v1/accounts/expenses/${expenseId}/attachments/${attachmentId}/download`)
      .set(harness.beta.authHeaders);
    expect(betaDownloadAtt.status).toBe(404);
  });
});
