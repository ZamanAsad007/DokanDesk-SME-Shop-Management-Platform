import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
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
  ApiErrorCode,
  ChartAccountType,
  JobType,
  JournalEntrySource,
  JournalEntryStatus,
  ReconciliationStatus,
  Role,
  SalePaymentMethod,
} from '@dokandesk/shared';

describe('Double-Entry Accounting, Auto-Posting, Periods, Reports & Bank Reconciliation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let harness: TenantIsolationHarness;

  let cashierHeaders: { Authorization: string };
  let managerHeaders: { Authorization: string };
  let accountantHeaders: { Authorization: string };

  let unitId: string;
  let productId: string;
  let supplierId: string;
  let customerId: string;
  let cashAccountId: string;
  let bankAccountId: string;
  let expenseCategoryId: string;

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
    harness = await setupTenantIsolationHarness(app, `p28-${Date.now()}`);
    const server = app.getHttpServer();

    // Create Cashier, Manager, Accountant staff users in Alpha
    const createAndLogin = async (emailPrefix: string, role: Role, pin?: string) => {
      const email = `${emailPrefix}-${Date.now()}@alpha.test`;
      const password = 'StaffPassword123!';
      const createRes = await request(server)
        .post('/api/v1/users')
        .set(harness.alpha.authHeaders)
        .send({
          name: `${role} User`,
          email,
          password,
          role,
          branchIds: [harness.alpha.branchId],
          ...(pin ? { managerPin: pin } : {}),
        });
      expect(createRes.status).toBe(201);

      const loginRes = await request(server).post('/api/v1/auth/login').send({
        email,
        password,
        tenantSlug: harness.alpha.tenantSlug,
      });
      expect(loginRes.status).toBe(200);
      return { Authorization: `Bearer ${loginRes.body.data.tokens.accessToken}` };
    };

    cashierHeaders = await createAndLogin('cashier', Role.CASHIER);
    managerHeaders = await createAndLogin('manager', Role.MANAGER, '1234');
    accountantHeaders = await createAndLogin('accountant', Role.ACCOUNTANT);

    // Seed Unit, Product, Supplier, Customer, Money Accounts, Expense Category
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
        name: 'Accounting Tea Pack',
        sku: 'ACC-TEA-01',
        unitId,
        costPricePaisa: 10000,
        sellingPricePaisa: 15000,
        vatRatePercent: 10,
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data.id;

    const supRes = await request(server)
      .post('/api/v1/purchasing/suppliers')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Dhaka Wholesale Suppliers', phone: '+8801700000001' });
    expect(supRes.status).toBe(201);
    supplierId = supRes.body.data.id;

    const custRes = await request(server)
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Rahim Store', phone: '+8801800000002', creditLimitPaisa: 500000 });
    expect(custRes.status).toBe(201);
    customerId = custRes.body.data.id;

    const maRes = await request(server)
      .get('/api/v1/accounts/money-accounts')
      .set(harness.alpha.authHeaders);
    expect(maRes.status).toBe(200);
    cashAccountId = maRes.body.data.accounts.find((a: any) => a.type === 'CASH').id;
    bankAccountId = maRes.body.data.accounts.find((a: any) => a.type === 'BANK').id;

    const catRes = await request(server)
      .post('/api/v1/accounts/expense-categories')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Shop Rent & Utilities' });
    expect(catRes.status).toBe(201);
    expenseCategoryId = catRes.body.data.id;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('seeds default Chart of Accounts, creates/updates custom accounts, and protects system accounts', async () => {
    const server = app.getHttpServer();

    const coaRes = await request(server)
      .get('/api/v1/accounting/chart-of-accounts')
      .set(accountantHeaders);
    expect(coaRes.status).toBe(200);
    expect(coaRes.body.data.length).toBeGreaterThanOrEqual(21);

    const cashCoa = coaRes.body.data.find((a: any) => a.code === '1010');
    expect(cashCoa).toBeDefined();
    expect(cashCoa.is_system).toBe(true);

    // Create custom expense sub-account
    const createRes = await request(server)
      .post('/api/v1/accounting/chart-of-accounts')
      .set(accountantHeaders)
      .send({
        code: '5150',
        name: 'Marketing & Promotion',
        type: ChartAccountType.EXPENSE,
        description: 'Flyers and digital ads',
      });
    expect(createRes.status).toBe(201);
    const customId = createRes.body.data.id;

    const patchRes = await request(server)
      .patch(`/api/v1/accounting/chart-of-accounts/${customId}`)
      .set(accountantHeaders)
      .send({ name: 'Marketing & Ads' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.name).toBe('Marketing & Ads');

    // System account cannot be deactivated
    const deactivateSys = await request(server)
      .patch(`/api/v1/accounting/chart-of-accounts/${cashCoa.id}`)
      .set(accountantHeaders)
      .send({ isActive: false });
    expect(deactivateSys.status).toBe(400);
  });

  it('auto-posts balanced journal entries across purchase, sale, return, void, payments, expenses, and payroll, and keeps journal_lines append-only', async () => {
    const server = app.getHttpServer();

    // 1. Purchase Invoice (10 pcs @ 100.00 = 1000.00 + 100.00 tax = 1100.00, paid 400.00 BANK)
    const purRes = await request(server)
      .post('/api/v1/purchasing/invoices')
      .set(harness.alpha.authHeaders)
      .send({
        supplierId,
        branchId: harness.alpha.branchId,
        invoiceNumber: 'PUR-ACC-001',
        status: 'RECEIVED',
        taxPaisa: 10000,
        paidAmountPaisa: 40000,
        paymentMethod: 'BANK_TRANSFER',
        items: [{ productId, quantity: 10, unitCostPaisa: 10000 }],
      });
    expect(purRes.status).toBe(201);

    // 2. POS Sale (2 pcs @ 150.00 = 300.00 + 30.00 VAT = 330.00 -> 200.00 CASH + 130.00 DUE)
    const saleRes = await request(server)
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId,
        items: [{ productId, quantity: 2 }],
        payments: [
          { method: SalePaymentMethod.CASH, amountPaisa: 20000 },
          { method: SalePaymentMethod.DUE, amountPaisa: 13000 },
        ],
        idempotencyKey: `acc-sale-1-${Date.now()}`,
      });
    expect(saleRes.status).toBe(201);
    const saleId = saleRes.body.data.id;
    const saleItemId = saleRes.body.data.items[0].id;

    // 3. Sale Return (1 pc refunded in CASH)
    const retRes = await request(server)
      .post(`/api/v1/sales/${saleId}/returns`)
      .set(harness.alpha.authHeaders)
      .send({
        reason: 'Damaged seal',
        refundMethod: 'CASH',
        items: [{ saleItemId, quantity: 1 }],
      });
    expect(retRes.status).toBe(201);

    // 4. Another Cash Sale -> Void it with Manager PIN
    const sale2Res = await request(server)
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId, quantity: 1 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 16500 }],
        idempotencyKey: `acc-sale-2-${Date.now()}`,
      });
    expect(sale2Res.status).toBe(201);

    const voidSaleRes = await request(server)
      .post(`/api/v1/sales/${sale2Res.body.data.id}/void`)
      .set(harness.alpha.authHeaders)
      .send({ reason: 'Customer cancelled', managerPin: '1234' });
    expect(voidSaleRes.status).toBe(201);

    // 5. Customer Collection (50.00 CASH)
    const colRes = await request(server)
      .post(`/api/v1/customers/${customerId}/payments`)
      .set(harness.alpha.authHeaders)
      .send({ amountPaisa: 5000, paymentMethod: 'CASH', branchId: harness.alpha.branchId });
    expect(colRes.status).toBe(201);

    // 6. Supplier Payment (200.00 BANK) + Purchase Return (1 pc = 100.00)
    const supPayRes = await request(server)
      .post('/api/v1/purchasing/payments')
      .set(harness.alpha.authHeaders)
      .send({ supplierId, amountPaisa: 20000, paymentMethod: 'BANK_TRANSFER' });
    expect(supPayRes.status).toBe(201);

    const purRetRes = await request(server)
      .post('/api/v1/purchasing/returns')
      .set(harness.alpha.authHeaders)
      .send({
        supplierId,
        branchId: harness.alpha.branchId,
        reason: 'Excess stock',
        items: [{ productId, quantity: 1, unitCostPaisa: 10000 }],
      });
    expect(purRetRes.status).toBe(201);

    // 7. Expense + Void Expense
    const exp1Res = await request(server)
      .post('/api/v1/accounts/expenses')
      .set(harness.alpha.authHeaders)
      .send({
        categoryId: expenseCategoryId,
        moneyAccountId: cashAccountId,
        title: 'Electricity Bill',
        amountPaisa: 5000,
      });
    expect(exp1Res.status).toBe(201);

    const exp2Res = await request(server)
      .post('/api/v1/accounts/expenses')
      .set(harness.alpha.authHeaders)
      .send({
        categoryId: expenseCategoryId,
        moneyAccountId: cashAccountId,
        title: 'Duplicate Entry Expense',
        amountPaisa: 3000,
      });
    expect(exp2Res.status).toBe(201);

    const voidExpRes = await request(server)
      .post(`/api/v1/accounts/expenses/${exp2Res.body.data.id}/void`)
      .set(harness.alpha.authHeaders)
      .send({ reason: 'Entered twice' });
    expect(voidExpRes.status).toBe(201);

    // 8. Money Account Deposit & Transfer (so Bank has balance too)
    const depRes = await request(server)
      .post(`/api/v1/accounts/money-accounts/${bankAccountId}/transactions`)
      .set(harness.alpha.authHeaders)
      .send({ type: 'DEPOSIT', amountPaisa: 500000, notes: 'Owner capital injection' });
    expect(depRes.status).toBe(201);

    const xferRes = await request(server)
      .post('/api/v1/accounts/money-accounts/transfer')
      .set(harness.alpha.authHeaders)
      .send({
        fromAccountId: bankAccountId,
        toAccountId: cashAccountId,
        amountPaisa: 50000,
        notes: 'Petty cash topup',
      });
    expect(xferRes.status).toBe(201);

    // 9. HR Employee + Salary Advance + Payroll Run Paid
    const empRes = await request(server)
      .post('/api/v1/hr/employees')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        name: 'Salma Khatun',
        designation: 'Sales Associate',
        joinedAt: '2026-01-01',
        salaryStructure: { baseSalaryPaisa: 300000 },
      });
    expect(empRes.status).toBe(201);
    const employeeId = empRes.body.data.id;

    const advRes = await request(server)
      .post('/api/v1/hr/advances')
      .set(harness.alpha.authHeaders)
      .send({
        employeeId,
        branchId: harness.alpha.branchId,
        moneyAccountId: cashAccountId,
        amountPaisa: 20000,
        monthlyDeductionPaisa: 20000,
        reason: 'Festival advance',
      });
    expect(advRes.status).toBe(201);

    const runRes = await request(server)
      .post('/api/v1/hr/payroll-runs')
      .set(harness.alpha.authHeaders)
      .send({ year: 2026, month: 11, branchId: harness.alpha.branchId });
    expect(runRes.status).toBe(201);
    const runId = runRes.body.data.id;

    await request(server).post(`/api/v1/hr/payroll-runs/${runId}/review`).set(harness.alpha.authHeaders);
    await request(server).post(`/api/v1/hr/payroll-runs/${runId}/approve`).set(harness.alpha.authHeaders);
    const payRunRes = await request(server)
      .post(`/api/v1/hr/payroll-runs/${runId}/pay`)
      .set(harness.alpha.authHeaders)
      .send({ moneyAccountId: bankAccountId });
    expect(payRunRes.status).toBe(200);

    // Verify all auto-posted journal entries exist and EVERY single entry is balanced
    const journalsRes = await request(server)
      .get('/api/v1/accounting/journal-entries?limit=100')
      .set(accountantHeaders);
    expect(journalsRes.status).toBe(200);
    const entries = journalsRes.body.data;
    const sources = new Set(entries.map((e: any) => e.source));
    expect(sources.has(JournalEntrySource.PURCHASE)).toBe(true);
    expect(sources.has(JournalEntrySource.SUPPLIER_PAYMENT)).toBe(true);
    expect(sources.has(JournalEntrySource.SALE)).toBe(true);
    expect(sources.has(JournalEntrySource.SALE_RETURN)).toBe(true);
    expect(sources.has(JournalEntrySource.SALE_VOID)).toBe(true);
    expect(sources.has(JournalEntrySource.CUSTOMER_PAYMENT)).toBe(true);
    expect(sources.has(JournalEntrySource.PURCHASE_RETURN)).toBe(true);
    expect(sources.has(JournalEntrySource.EXPENSE)).toBe(true);
    expect(sources.has(JournalEntrySource.EXPENSE_VOID)).toBe(true);
    expect(sources.has(JournalEntrySource.SALARY_ADVANCE)).toBe(true);
    expect(sources.has(JournalEntrySource.PAYROLL)).toBe(true);
    expect(sources.has(JournalEntrySource.MONEY_TRANSFER)).toBe(true);

    for (const je of entries) {
      expect(Number(je.total_debit_paisa)).toBe(Number(je.total_credit_paisa));
      const sumDr = je.lines.reduce((s: number, l: any) => s + Number(l.debit_paisa), 0);
      const sumCr = je.lines.reduce((s: number, l: any) => s + Number(l.credit_paisa), 0);
      expect(sumDr).toBe(sumCr);
      expect(sumDr).toBe(Number(je.total_debit_paisa));
    }

    // Verify journal_lines DB trigger prevents UPDATE/DELETE
    const firstLineId = entries[0].lines[0].id;
    await expect(
      prisma.$executeRaw`UPDATE journal_lines SET debit_paisa = 999999 WHERE id = ${firstLineId}::uuid`,
    ).rejects.toThrow(/append-only/i);
    await expect(
      prisma.$executeRaw`DELETE FROM journal_lines WHERE id = ${firstLineId}::uuid`,
    ).rejects.toThrow(/append-only/i);

    // Verify Trial Balance, Balance Sheet, P&L, GL, Cash Flow, and Reconciliation Job
    const tbRes = await request(server)
      .get('/api/v1/accounting/reports/trial-balance')
      .set(accountantHeaders);
    expect(tbRes.status).toBe(200);
    expect(tbRes.body.data.isBalanced).toBe(true);
    expect(tbRes.body.data.totalDebitsPaisa).toBe(tbRes.body.data.totalCreditsPaisa);
    expect(tbRes.body.data.totalClosingDebitPaisa).toBe(tbRes.body.data.totalClosingCreditPaisa);

    const bsRes = await request(server)
      .get('/api/v1/accounting/reports/balance-sheet')
      .set(accountantHeaders);
    expect(bsRes.status).toBe(200);
    expect(bsRes.body.data.isBalanced).toBe(true);
    expect(bsRes.body.data.totalAssetsPaisa).toBe(bsRes.body.data.totalLiabilitiesAndEquityPaisa);

    const pnlRes = await request(server)
      .get('/api/v1/accounting/reports/profit-and-loss')
      .set(accountantHeaders);
    expect(pnlRes.status).toBe(200);
    // 1 net unit sold (2 sold - 1 returned) @ 15000 = 15000 revenue, COGS = 10000, gross profit = 5000
    expect(pnlRes.body.data.netRevenuePaisa).toBe(15000);
    expect(pnlRes.body.data.cogsPaisa).toBe(10000);
    expect(pnlRes.body.data.grossProfitPaisa).toBe(5000);

    const cfRes = await request(server)
      .get('/api/v1/accounting/reports/cash-flow')
      .set(accountantHeaders);
    expect(cfRes.status).toBe(200);
    expect(cfRes.body.data.openingCashPaisa + cfRes.body.data.netCashChangePaisa).toBe(
      cfRes.body.data.closingCashPaisa,
    );

    const cashCoa = (
      await request(server).get('/api/v1/accounting/chart-of-accounts').set(accountantHeaders)
    ).body.data.find((a: any) => a.code === '1010');

    const glRes = await request(server)
      .get(`/api/v1/accounting/reports/general-ledger?accountId=${cashCoa.id}`)
      .set(accountantHeaders);
    expect(glRes.status).toBe(200);
    expect(glRes.body.data.entries.length).toBeGreaterThan(0);

    // Reconciliation Job confirms operational totals == journal totals
    const recJobRes = await request(server)
      .post('/api/v1/jobs/run')
      .set(harness.alpha.authHeaders)
      .send({ jobType: JobType.RECONCILIATION });
    expect(recJobRes.status).toBe(200);
    const run = recJobRes.body.data.runs[0];
    expect(run.status).toBe(ReconciliationStatus.HEALTHY);
    expect(run.journalDiscrepancies).toBe(0);
  });

  it('enforces manual journal approval workflow, balanced validation, RBAC, and period locking with compensating entries', async () => {
    const server = app.getHttpServer();

    const coaRes = await request(server)
      .get('/api/v1/accounting/chart-of-accounts')
      .set(accountantHeaders);
    const expenseAcc = coaRes.body.data.find((a: any) => a.code === '5100');
    const cashAcc = coaRes.body.data.find((a: any) => a.code === '1010');

    // RBAC: Cashier cannot create manual journal; Manager can create journal but cannot close period
    const cashierAttempt = await request(server)
      .post('/api/v1/accounting/journal-entries')
      .set(cashierHeaders)
      .send({
        description: 'Unauthorized',
        lines: [
          { accountId: expenseAcc.id, debitPaisa: 1000, creditPaisa: 0 },
          { accountId: cashAcc.id, debitPaisa: 0, creditPaisa: 1000 },
        ],
      });
    expect(cashierAttempt.status).toBe(403);

    const managerCloseAttempt = await request(server)
      .post('/api/v1/accounting/periods/close')
      .set(managerHeaders)
      .send({ year: 2026, month: 2 });
    expect(managerCloseAttempt.status).toBe(403);

    // Unbalanced manual journal rejected
    const unbalancedRes = await request(server)
      .post('/api/v1/accounting/journal-entries')
      .set(accountantHeaders)
      .send({
        description: 'Unbalanced entry',
        lines: [
          { accountId: expenseAcc.id, debitPaisa: 5000, creditPaisa: 0 },
          { accountId: cashAcc.id, debitPaisa: 0, creditPaisa: 4000 },
        ],
      });
    expect(unbalancedRes.status).toBe(400);

    // Create manual voucher in May 2026 -> Approve -> Close May 2026 -> Reject new posting in May 2026 -> Allow compensating reversal in Open Dec 2026
    const voucherRes = await request(server)
      .post('/api/v1/accounting/journal-entries')
      .set(managerHeaders)
      .send({
        entryDate: '2026-05-15T10:00:00.000Z',
        description: 'May 2026 Office Supplies Adjustment',
        submitForApproval: true,
        lines: [
          { accountId: expenseAcc.id, debitPaisa: 2500, creditPaisa: 0 },
          { accountId: cashAcc.id, debitPaisa: 0, creditPaisa: 2500 },
        ],
      });
    expect(voucherRes.status).toBe(201);
    expect(voucherRes.body.data.status).toBe(JournalEntryStatus.PENDING_APPROVAL);
    const voucherId = voucherRes.body.data.id;

    // Cannot close May 2026 while voucher is still pending approval
    const blockedCloseRes = await request(server)
      .post('/api/v1/accounting/periods/close')
      .set(accountantHeaders)
      .send({ year: 2026, month: 5 });
    expect(blockedCloseRes.status).toBe(400);

    const approveRes = await request(server)
      .post(`/api/v1/accounting/journal-entries/${voucherId}/approve`)
      .set(accountantHeaders);
    expect(approveRes.status).toBe(201);
    expect(approveRes.body.data.status).toBe(JournalEntryStatus.POSTED);

    // Now close May 2026
    const closeMayRes = await request(server)
      .post('/api/v1/accounting/periods/close')
      .set(accountantHeaders)
      .send({ year: 2026, month: 5, notes: 'May 2026 books finalized' });
    expect(closeMayRes.status).toBe(201);
    expect(closeMayRes.body.data.status).toBe('CLOSED');

    // Attempt to post backdated voucher into closed May 2026 -> Rejected
    const closedManualRes = await request(server)
      .post('/api/v1/accounting/journal-entries')
      .set(accountantHeaders)
      .send({
        entryDate: '2026-05-20T10:00:00.000Z',
        description: 'Backdated posting in closed period',
        lines: [
          { accountId: expenseAcc.id, debitPaisa: 1000, creditPaisa: 0 },
          { accountId: cashAcc.id, debitPaisa: 0, creditPaisa: 1000 },
        ],
      });
    expect(closedManualRes.status).toBe(400);
    expect(closedManualRes.body.error.code).toBe(ApiErrorCode.ACCOUNTING_PERIOD_CLOSED);

    // Attempt to post backdated expense into closed May 2026 -> Rejected
    const closedExpenseRes = await request(server)
      .post('/api/v1/accounts/expenses')
      .set(harness.alpha.authHeaders)
      .send({
        categoryId: expenseCategoryId,
        moneyAccountId: cashAccountId,
        title: 'Closed Period Expense',
        amountPaisa: 1000,
        expenseDate: '2026-05-18T10:00:00.000Z',
      });
    expect(closedExpenseRes.status).toBe(400);
    expect(closedExpenseRes.body.error.code).toBe(ApiErrorCode.ACCOUNTING_PERIOD_CLOSED);

    // Attempt to reverse into closed May 2026 -> Rejected
    const closedRevRes = await request(server)
      .post(`/api/v1/accounting/journal-entries/${voucherId}/reverse`)
      .set(accountantHeaders)
      .send({
        reversalDate: '2026-05-28T10:00:00.000Z',
        reason: 'Trying to post reversal into closed month',
      });
    expect(closedRevRes.status).toBe(400);

    // Compensating reversal posted in open period (Dec 2026) succeeds
    const openRevRes = await request(server)
      .post(`/api/v1/accounting/journal-entries/${voucherId}/reverse`)
      .set(accountantHeaders)
      .send({
        reversalDate: '2026-12-20T10:00:00.000Z',
        reason: 'Compensating entry in open period',
      });
    expect(openRevRes.status).toBe(201);
    expect(openRevRes.body.data.is_compensating).toBe(true);
    expect(openRevRes.body.data.reversed_entry_id).toBe(voucherId);

    // Trial balance remains balanced after all reversals
    const tbRes = await request(server)
      .get('/api/v1/accounting/reports/trial-balance')
      .set(accountantHeaders);
    expect(tbRes.status).toBe(200);
    expect(tbRes.body.data.isBalanced).toBe(true);
  });

  it('imports CSV bank statements, auto-matches transactions, posts bank fee adjustment, and completes reconciliation', async () => {
    const server = app.getHttpServer();

    const coaRes = await request(server)
      .get('/api/v1/accounting/chart-of-accounts')
      .set(accountantHeaders);
    const bankChargesAcc = coaRes.body.data.find((a: any) => a.code === '5400');

    const today = new Date().toISOString().slice(0, 10);
    const csvContent = [
      'Date,Description,Reference,Debit,Credit',
      `${today},Owner Capital Deposit,DEP-001,0,5000.00`,
      `${today},Supplier Payment PUR-ACC-001,PAY-001,400.00,0`,
      `${today},Monthly Bank Maintenance Fee,FEE-01,15.00,0`,
    ].join('\n');

    const importRes = await request(server)
      .post('/api/v1/accounting/bank-statements/import')
      .set(accountantHeaders)
      .send({
        moneyAccountId: bankAccountId,
        statementName: 'December 2026 Bank Statement',
        fileName: 'dec-2026.csv',
        openingBalancePaisa: 0,
        csvContent,
      });
    expect(importRes.status).toBe(201);
    const statementId = importRes.body.data.statement.id;
    expect(importRes.body.data.statement.lines).toHaveLength(3);

    // Auto-match matches the 5000.00 inflow and 400.00 outflow
    const autoRes = await request(server)
      .post(`/api/v1/accounting/bank-statements/${statementId}/auto-match`)
      .set(accountantHeaders);
    expect(autoRes.status).toBe(201);
    const matchedAfterAuto = autoRes.body.data.statement.lines.filter(
      (l: any) => l.status === 'MATCHED',
    );
    expect(matchedAfterAuto.length).toBe(2);

    const unmatchedFeeLine = autoRes.body.data.statement.lines.find(
      (l: any) => l.status === 'UNMATCHED',
    );
    expect(unmatchedFeeLine).toBeDefined();

    // Record bank fee adjustment -> creates AccountTransaction + balanced JournalEntry
    const adjRes = await request(server)
      .post(
        `/api/v1/accounting/bank-statements/${statementId}/lines/${unmatchedFeeLine.id}/record-adjustment`,
      )
      .set(accountantHeaders)
      .send({
        chartAccountId: bankChargesAcc.id,
        description: 'December bank maintenance charge',
      });
    expect(adjRes.status).toBe(201);
    expect(adjRes.body.data.line.status).toBe('MATCHED');
    expect(Number(adjRes.body.data.journalEntry.total_debit_paisa)).toBe(1500);
    expect(Number(adjRes.body.data.journalEntry.total_credit_paisa)).toBe(1500);

    // Complete reconciliation
    const completeRes = await request(server)
      .post(`/api/v1/accounting/bank-statements/${statementId}/reconcile`)
      .set(accountantHeaders)
      .send({ notes: 'All lines matched and reconciled' });
    expect(completeRes.status).toBe(201);
    expect(completeRes.body.data.status).toBe('COMPLETED');
    expect(completeRes.body.data.matched_count).toBe(3);
    expect(completeRes.body.data.unmatched_statement_count).toBe(0);
  });
});
