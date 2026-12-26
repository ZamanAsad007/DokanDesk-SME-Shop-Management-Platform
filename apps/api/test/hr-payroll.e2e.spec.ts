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
  AdvanceStatus,
  AttendanceStatus,
  CommissionBasis,
  LeaveType,
  PayrollRunStatus,
  Role,
  SalePaymentMethod,
} from '@dokandesk/shared';

describe('Phase 27 Staff, Attendance & Payroll (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;
  let prisma: PrismaService;

  let cashierHeaders: Record<string, string>;
  let cashierUserId: string;
  let accountantHeaders: Record<string, string>;
  let storekeeperHeaders: Record<string, string>;
  let cashAccountId: string;
  let productId: string;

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
    harness = await setupTenantIsolationHarness(app, `hr-${Date.now()}`);
    const server = app.getHttpServer();

    // Disable open shift requirement for quick sales seeding
    await request(server)
      .patch('/api/v1/tenants/settings')
      .set(harness.alpha.authHeaders)
      .send({ requireOpenShift: false, vatRatePercent: 0 });

    // Create Cashier, Accountant, Storekeeper users
    const createUserAndLogin = async (name: string, role: Role) => {
      const uRes = await request(server)
        .post('/api/v1/users')
        .set(harness.alpha.authHeaders)
        .send({
          name,
          email: `${role.toLowerCase()}-hr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@alpha.fake`,
          password: 'PasswordHr123!',
          role,
          branchIds: [harness.alpha.branchId],
        });
      expect(uRes.status).toBe(201);
      const loginRes = await request(server).post('/api/v1/auth/login').send({
        tenantSlug: harness.alpha.tenantSlug,
        email: uRes.body.data.email,
        password: 'PasswordHr123!',
      });
      expect(loginRes.status).toBe(200);
      return {
        userId: uRes.body.data.id as string,
        headers: { Authorization: `Bearer ${loginRes.body.data.tokens.accessToken}` },
      };
    };

    const cashier = await createUserAndLogin('Sales Cashier Staff', Role.CASHIER);
    cashierUserId = cashier.userId;
    cashierHeaders = cashier.headers;

    const accountant = await createUserAndLogin('HR Accountant', Role.ACCOUNTANT);
    accountantHeaders = accountant.headers;

    const storekeeper = await createUserAndLogin('HR Storekeeper', Role.STOREKEEPER);
    storekeeperHeaders = storekeeper.headers;

    // Money account for payroll & advance disbursement
    const accRes = await request(server)
      .get('/api/v1/accounts/money-accounts')
      .set(harness.alpha.authHeaders);
    expect(accRes.status).toBe(200);
    const cashAcc = accRes.body.data.accounts.find((a: any) => a.type === 'CASH');
    cashAccountId = cashAcc.id;

    // Deposit 5,000,000 paisa (50,000 BDT) opening float into Cash
    const depRes = await request(server)
      .post(`/api/v1/accounts/money-accounts/${cashAccountId}/transactions`)
      .set(harness.alpha.authHeaders)
      .send({
        type: 'DEPOSIT',
        amountPaisa: 5_000_000,
        notes: 'Payroll funding',
      });
    expect(depRes.status).toBe(201);

    // Create a unit, product, stock, and a sale by cashier for commission testing
    const unitRes = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Piece', code: 'pc' });
    expect(unitRes.status).toBe(201);

    const prodRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Commissionable Jacket',
        sku: `JKT-${suffix}`,
        unitId: unitRes.body.data.id,
        costPricePaisa: 100_000,
        sellingPricePaisa: 200_000,
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data.id;

    const openRes = await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId,
        quantity: 20,
        unitCostPaisa: 100_000,
      });
    expect(openRes.status).toBe(201);

    // Cashier makes a sale of 5 jackets = 1,000,000 revenue, 500,000 gross profit
    const saleRes = await request(server)
      .post('/api/v1/sales')
      .set(cashierHeaders)
      .send({
        branchId: harness.alpha.branchId,
        items: [{ productId, quantity: 5, unitPricePaisa: 200_000 }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 1_000_000 }],
      });
    expect(saleRes.status).toBe(201);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('manages employees (without leaking PIN), kiosk PIN check-in, leaves, and RBAC', async () => {
    const server = app.getHttpServer();

    // Cashier cannot access HR endpoints
    const denied = await request(server).get('/api/v1/hr/employees').set(cashierHeaders);
    expect(denied.status).toBe(403);

    // Create employee linked to cashier user (for sales commission) + kiosk PIN
    const emp1Res = await request(server)
      .post('/api/v1/hr/employees')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        userId: cashierUserId,
        employeeCode: `EMP-SLS-${suffix}`,
        name: 'Tariq Salesman',
        designation: 'Sales Executive',
        joinedAt: '2026-01-01',
        kioskPin: '2468',
        salaryStructure: {
          baseSalaryPaisa: 1_500_000, // 15,000 BDT
          houseRentPaisa: 500_000, // 5,000 BDT -> 20,000 BDT gross
          taxDeductionPaisa: 50_000, // 500 BDT
        },
      });
    expect(emp1Res.status).toBe(201);
    expect(emp1Res.body.data.has_kiosk_pin).toBe(true);
    expect(emp1Res.body.data.pin_hash).toBeUndefined();
    expect(JSON.stringify(emp1Res.body.data)).not.toContain('2468');

    // Storekeeper can run kiosk PIN check-in & check-out
    const badPin = await request(server)
      .post('/api/v1/hr/attendance/kiosk')
      .set(storekeeperHeaders)
      .send({
        branchId: harness.alpha.branchId,
        employeeCode: `EMP-SLS-${suffix}`,
        kioskPin: '9999',
        action: 'CHECK_IN',
      });
    expect(badPin.status).toBe(401);

    const checkIn = await request(server)
      .post('/api/v1/hr/attendance/kiosk')
      .set(storekeeperHeaders)
      .send({
        branchId: harness.alpha.branchId,
        employeeCode: `EMP-SLS-${suffix}`,
        kioskPin: '2468',
        action: 'CHECK_IN',
      });
    expect(checkIn.status).toBe(200);
    expect(checkIn.body.data.check_in_method).toBe('KIOSK_PIN');

    const checkOut = await request(server)
      .post('/api/v1/hr/attendance/kiosk')
      .set(storekeeperHeaders)
      .send({
        branchId: harness.alpha.branchId,
        employeeCode: `EMP-SLS-${suffix}`,
        kioskPin: '2468',
        action: 'CHECK_OUT',
      });
    expect(checkOut.status).toBe(200);
    expect(checkOut.body.data.check_out_at).toBeTruthy();

    // Storekeeper cannot create payroll run
    const deniedPayroll = await request(server)
      .post('/api/v1/hr/payroll-runs')
      .set(storekeeperHeaders)
      .send({ year: 2026, month: 4 });
    expect(deniedPayroll.status).toBe(403);
  });

  it('computes proration, sales commissions, FIFO advance recovery, payroll workflow, expense posting, and payslip PDF', async () => {
    const server = app.getHttpServer();
    const now = new Date();
    const curYear = now.getUTCFullYear();
    const curMonth = now.getUTCMonth() + 1;

    // Fetch existing sales employee
    const listEmp = await request(server)
      .get('/api/v1/hr/employees')
      .set(harness.alpha.authHeaders);
    const salesEmp = listEmp.body.data.items.find((e: any) => e.user_id === cashierUserId);
    expect(salesEmp).toBeTruthy();

    // Create a second employee (standalone profile, no login user) who joined on the 16th of a fixed past month (2026-04)
    // Wait: let's test current month for commission (sales were just created today!) AND we can test mid-month proration using a separate run for 2026-04 OR setting emp2's joinedAt to the 16th of current month!
    const totalDaysCurMonth = new Date(Date.UTC(curYear, curMonth, 0)).getUTCDate();
    const emp2Res = await request(server)
      .post('/api/v1/hr/employees')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        employeeCode: `EMP-BAK-${suffix}`,
        name: 'Nadia Baker',
        designation: 'Head Baker',
        joinedAt: `${curYear}-${String(curMonth).padStart(2, '0')}-01`,
        salaryStructure: {
          baseSalaryPaisa: totalDaysCurMonth * 100_000, // exact multiple of days in month for clean math!
          houseRentPaisa: 0,
        },
      });
    expect(emp2Res.status).toBe(201);
    const bakerId = emp2Res.body.data.id;

    // Record 2 days of approved unpaid leave for Nadia Baker (in current month)
    const leaveStart = `${curYear}-${String(curMonth).padStart(2, '0')}-05`;
    const leaveEnd = `${curYear}-${String(curMonth).padStart(2, '0')}-06`;
    const lvRes = await request(server)
      .post('/api/v1/hr/leaves')
      .set(harness.alpha.authHeaders)
      .send({
        employeeId: bakerId,
        leaveType: LeaveType.UNPAID,
        startDate: leaveStart,
        endDate: leaveEnd,
        isPaid: false,
        reason: 'Personal travel',
      });
    expect(lvRes.status).toBe(201);

    const decideLv = await request(server)
      .post(`/api/v1/hr/leaves/${lvRes.body.data.id}/decide`)
      .set(harness.alpha.authHeaders)
      .send({ decision: 'APPROVED' });
    expect(decideLv.status).toBe(200);
    expect(decideLv.body.data.status).toBe('APPROVED');

    // Record 1 HALF_DAY for Nadia Baker on day 7 -> total deduction = 2.5 days -> payableDays = totalDays - 2.5
    const halfDayRes = await request(server)
      .post('/api/v1/hr/attendance')
      .set(harness.alpha.authHeaders)
      .send({
        employeeId: bakerId,
        branchId: harness.alpha.branchId,
        attendanceDate: `${curYear}-${String(curMonth).padStart(2, '0')}-07`,
        status: AttendanceStatus.HALF_DAY,
      });
    expect(halfDayRes.status).toBe(201);

    // Issue a salary advance of 500,000 paisa (monthly recovery cap 200,000) to Nadia Baker from cash account
    const advRes = await request(server)
      .post('/api/v1/hr/advances')
      .set(accountantHeaders)
      .send({
        employeeId: bakerId,
        branchId: harness.alpha.branchId,
        moneyAccountId: cashAccountId,
        amountPaisa: 500_000,
        monthlyDeductionPaisa: 200_000,
        reason: 'Medical emergency advance',
      });
    expect(advRes.status).toBe(201);
    const advanceId = advRes.body.data.id;

    // Create Commission Rule: 5% on GROSS_PROFIT for sales staff
    // Cashier generated 500,000 paisa gross profit -> 5% = 25,000 paisa commission!
    const commRes = await request(server)
      .post('/api/v1/hr/commission-rules')
      .set(accountantHeaders)
      .send({
        name: '5% Gross Profit Commission',
        employeeId: salesEmp.id,
        basis: CommissionBasis.GROSS_PROFIT,
        ratePercent: 5,
        minThresholdPaisa: 100_000,
      });
    expect(commRes.status).toBe(201);

    // Generate DRAFT payroll run for current month
    const runRes = await request(server)
      .post('/api/v1/hr/payroll-runs')
      .set(accountantHeaders)
      .send({
        year: curYear,
        month: curMonth,
        branchId: harness.alpha.branchId,
        notes: 'Monthly payroll batch',
      });
    expect(runRes.status).toBe(201);
    const runId = runRes.body.data.id;
    expect(runRes.body.data.status).toBe(PayrollRunStatus.DRAFT);
    expect(runRes.body.data.total_employees).toBe(2);

    const salesSlip = runRes.body.data.payslips.find((p: any) => p.employee_id === salesEmp.id);
    const bakerSlip = runRes.body.data.payslips.find((p: any) => p.employee_id === bakerId);

    // Verify sales commission: 5% of 500,000 = 25,000
    expect(salesSlip.sales_revenue_paisa).toBe(1_000_000);
    expect(salesSlip.gross_profit_paisa).toBe(500_000);
    expect(salesSlip.commission_paisa).toBe(25_000);
    expect(salesSlip.total_earnings_paisa).toBe(2_025_000);
    expect(salesSlip.net_pay_paisa).toBe(1_975_000); // minus 50,000 tax

    // Verify Nadia Baker proration & advance recovery:
    // payableDays = totalDaysCurMonth - 2.5 -> prorated gross = (totalDaysCurMonth - 2.5) * 100,000
    const expectedBakerGross = Math.round((totalDaysCurMonth - 2.5) * 100_000);
    expect(bakerSlip.payable_days).toBe(totalDaysCurMonth - 2.5);
    expect(bakerSlip.prorated_gross_paisa).toBe(expectedBakerGross);
    expect(bakerSlip.advance_recovery_paisa).toBe(200_000);
    expect(bakerSlip.net_pay_paisa).toBe(expectedBakerGross - 200_000);

    // Review -> Approve -> Mark Paid
    const revRes = await request(server)
      .post(`/api/v1/hr/payroll-runs/${runId}/review`)
      .set(accountantHeaders);
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.status).toBe(PayrollRunStatus.REVIEWED);

    const appRes = await request(server)
      .post(`/api/v1/hr/payroll-runs/${runId}/approve`)
      .set(harness.alpha.authHeaders);
    expect(appRes.status).toBe(200);
    expect(appRes.body.data.status).toBe(PayrollRunStatus.APPROVED);

    const cashBeforePay = await prisma.moneyAccount.findUniqueOrThrow({ where: { id: cashAccountId } });

    const payRes = await request(server)
      .post(`/api/v1/hr/payroll-runs/${runId}/pay`)
      .set(accountantHeaders)
      .send({ moneyAccountId: cashAccountId });
    expect(payRes.status).toBe(200);
    expect(payRes.body.data.status).toBe(PayrollRunStatus.PAID);
    expect(payRes.body.data.expense_id).toBeTruthy();

    // Verify Expense + AccountTransaction + MoneyAccount balance + Advance recovery in DB
    const [cashAfterPay, expenseRecord, updatedAdvance] = await Promise.all([
      prisma.moneyAccount.findUniqueOrThrow({ where: { id: cashAccountId } }),
      prisma.expense.findUniqueOrThrow({ where: { id: payRes.body.data.expense_id } }),
      prisma.salaryAdvance.findUniqueOrThrow({ where: { id: advanceId } }),
    ]);

    const expectedTotalNet = payRes.body.data.total_net_paisa;
    expect(Number(expenseRecord.amount_paisa)).toBe(expectedTotalNet);
    expect(cashBeforePay.current_balance_paisa - cashAfterPay.current_balance_paisa).toBe(
      BigInt(expectedTotalNet),
    );
    expect(Number(updatedAdvance.recovered_paisa)).toBe(200_000);
    expect(Number(updatedAdvance.remaining_paisa)).toBe(300_000);
    expect(updatedAdvance.status).toBe(AdvanceStatus.RECOVERING);

    // Download Payslip PDF
    const pdfRes = await request(server)
      .get(`/api/v1/hr/payslips/${salesSlip.id}/pdf`)
      .set(accountantHeaders);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.toString('utf8', 0, 5)).toBe('%PDF-');

    // Payroll Summary Report
    const summaryRes = await request(server)
      .get('/api/v1/reports/hr/payroll-summary')
      .set(accountantHeaders);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.summary.totalRuns).toBe(1);
    expect(summaryRes.body.data.summary.totalCommissionPaisa).toBe(25_000);
    expect(summaryRes.body.data.summary.totalAdvanceRecoveryPaisa).toBe(200_000);
    expect(summaryRes.body.data.summary.paidNetPaisa).toBe(expectedTotalNet);
  });
});
