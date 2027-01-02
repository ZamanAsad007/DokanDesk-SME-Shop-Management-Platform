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
import { ReportExportFormat, ReportType, SalePaymentMethod } from '@dokandesk/shared';

/**
 * Comprehensive Cross-Tenant Isolation Harness across ALL API modules and routes:
 * - Tenants & Branches & Users
 * - Catalog (Categories, Brands, Units, Products, Variants, Price History, CSV Export)
 * - Inventory (Levels, Movements, Adjustments, Transfers)
 * - Purchasing (Suppliers, Purchase Invoices, Payments, Returns, Ledger, Payables)
 * - Customers (Customers, Payments, Adjustments, Ledger, Aging, Statement, PDF)
 * - Sales (Held Carts, Shifts, Sales, Receipt, PDF, Returns, Void)
 * - Accounts (Money Accounts, Transactions, Transfer, Expense Categories, Expenses, Attachments, Cash Book, Day Book, P&L)
 * - Reports (Dashboard, Sales, Profit, Inventory, Tax, Customers, Suppliers, Shifts, Exports)
 * - Platform, Jobs & Notifications (Audit Logs, Backup, Subscription, Reconciliations, Notification Logs)
 */
describe('Cross-Tenant Isolation Harness — All Routes (e2e)', () => {
  let app: INestApplication;
  let harness: TenantIsolationHarness;

  const alphaIds = {
    branch2Id: '',
    categoryId: '',
    brandId: '',
    unitId: '',
    productId: '',
    transferId: '',
    supplierId: '',
    purchaseInvoiceId: '',
    customerId: '',
    heldCartId: '',
    shiftId: '',
    saleId: '',
    cashAccountId: '',
    bankAccountId: '',
    expenseCategoryId: '',
    expenseId: '',
    attachmentId: '',
    exportId: '',
    customerGroupId: '',
    priceListId: '',
    quotationId: '',
    salesOrderId: '',
    challanId: '',
    promotionId: '',
    bundleId: '',
    serialId: '',
    serialNumber: '',
    warrantyClaimId: '',
    recipeId: '',
    productionOrderId: '',
    employeeId: '',
    payrollRunId: '',
    payslipId: '',
    chartAccountId: '',
    journalEntryId: '',
    bankStatementId: '',
    onlineOrderId: '',
    shipmentId: '',
    apiKeyId: '',
    webhookEndpointId: '',
    approvalRuleId: '',
    approvalRequestId: '',
    auditLogId: '',
    deletionRequestId: '',
  };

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
    harness = await setupTenantIsolationHarness(app, `xt-all-${Date.now()}`);
    const server = app.getHttpServer();

    // Seed Alpha resources across every module
    const b2Res = await request(server)
      .post('/api/v1/branches')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Alpha Annex', code: 'ANX-1', address: 'Banani, Dhaka' });
    expect(b2Res.status).toBe(201);
    alphaIds.branch2Id = b2Res.body.data.id;

    const catRes = await request(server)
      .post('/api/v1/catalog/categories')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Alpha Beverages' });
    expect(catRes.status).toBe(201);
    alphaIds.categoryId = catRes.body.data.id;

    const brandRes = await request(server)
      .post('/api/v1/catalog/brands')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Alpha Brand' });
    expect(brandRes.status).toBe(201);
    alphaIds.brandId = brandRes.body.data.id;

    const unitRes = await request(server)
      .post('/api/v1/catalog/units')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Bottle', code: 'btl' });
    expect(unitRes.status).toBe(201);
    alphaIds.unitId = unitRes.body.data.id;

    const prodRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Secret Drink',
        sku: `XT-SKU-${Date.now()}`,
        categoryId: alphaIds.categoryId,
        brandId: alphaIds.brandId,
        unitId: alphaIds.unitId,
        costPricePaisa: 5000,
        sellingPricePaisa: 8000,
        vatRatePercent: 5,
        reorderLevel: 5,
      });
    expect(prodRes.status).toBe(201);
    alphaIds.productId = prodRes.body.data.id;

    const stockRes = await request(server)
      .post('/api/v1/inventory/opening')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId: alphaIds.productId,
        quantity: 50,
        unitCostPaisa: 5000,
      });
    expect(stockRes.status).toBe(201);

    const xferRes = await request(server)
      .post('/api/v1/inventory/transfers')
      .set(harness.alpha.authHeaders)
      .send({
        fromBranchId: harness.alpha.branchId,
        toBranchId: alphaIds.branch2Id,
        items: [{ productId: alphaIds.productId, quantity: 5 }],
      });
    expect(xferRes.status).toBe(201);
    alphaIds.transferId = xferRes.body.data.id;

    const supRes = await request(server)
      .post('/api/v1/purchasing/suppliers')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Alpha Confidential Supplier', phone: '+8801711111111' });
    expect(supRes.status).toBe(201);
    alphaIds.supplierId = supRes.body.data.id;

    const pinvRes = await request(server)
      .post('/api/v1/purchasing/invoices')
      .set(harness.alpha.authHeaders)
      .send({
        supplierId: alphaIds.supplierId,
        branchId: harness.alpha.branchId,
        invoiceNumber: `XT-PINV-${Date.now()}`,
        paidAmountPaisa: 10000,
        items: [{ productId: alphaIds.productId, quantity: 5, unitCostPaisa: 5000 }],
      });
    expect(pinvRes.status).toBe(201);
    alphaIds.purchaseInvoiceId = pinvRes.body.data.id;

    const custRes = await request(server)
      .post('/api/v1/customers')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha VIP Customer',
        phone: `+88018${String(Date.now()).slice(-8)}`,
        creditLimitPaisa: 200000,
      });
    expect(custRes.status).toBe(201);
    alphaIds.customerId = custRes.body.data.id;

    const heldRes = await request(server)
      .post('/api/v1/sales/held-carts')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId: alphaIds.customerId,
        referenceNote: 'Alpha Parked Cart',
        items: [{ productId: alphaIds.productId, quantity: 1 }],
      });
    expect(heldRes.status).toBe(201);
    alphaIds.heldCartId = heldRes.body.data.id;

    const shiftRes = await request(server)
      .post('/api/v1/sales/shifts/open')
      .set(harness.alpha.authHeaders)
      .send({ branchId: harness.alpha.branchId, openingFloatPaisa: 10000 });
    expect(shiftRes.status).toBe(201);
    alphaIds.shiftId = shiftRes.body.data.id;

    const saleRes = await request(server)
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId: alphaIds.customerId,
        idempotencyKey: `xt-sale-${Date.now()}`,
        items: [{ productId: alphaIds.productId, quantity: 2 }],
        payments: [
          { method: SalePaymentMethod.CASH, amountPaisa: 6800 },
          { method: SalePaymentMethod.DUE, amountPaisa: 10000 },
        ],
      });
    expect(saleRes.status).toBe(201);
    alphaIds.saleId = saleRes.body.data.id;

    // Seed Serial-Tracked Product & Warranty Claim for Alpha (before promotions are added)
    const serialProdRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Secret Smartphone',
        sku: `XT-PHONE-${Date.now()}`,
        unitId: alphaIds.unitId,
        costPricePaisa: 100000,
        sellingPricePaisa: 150000,
        vatRatePercent: 5,
        isSerialTracked: true,
        warrantyMonths: 12,
      });
    expect(serialProdRes.status).toBe(201);
    const serialProdId = serialProdRes.body.data.id as string;
    const xtSn = `XT-IMEI-${Date.now()}`;

    const intakeRes = await request(server)
      .post('/api/v1/inventory/serials/intake')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        productId: serialProdId,
        serialNumbers: [xtSn],
      });
    expect(intakeRes.status).toBe(201);
    alphaIds.serialId = intakeRes.body.data.serials[0].id;
    alphaIds.serialNumber = xtSn;

    const serialSaleRes = await request(server)
      .post('/api/v1/sales')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId: alphaIds.customerId,
        idempotencyKey: `xt-serial-sale-${Date.now()}`,
        items: [{ productId: serialProdId, quantity: 1, serialNumbers: [xtSn] }],
        payments: [{ method: SalePaymentMethod.CASH, amountPaisa: 157500 }],
      });
    expect(serialSaleRes.status).toBe(201);

    const claimRes = await request(server)
      .post('/api/v1/warranty/claims')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        serialNumber: xtSn,
        issueDescription: 'Alpha confidential warranty issue',
      });
    expect(claimRes.status).toBe(201);
    alphaIds.warrantyClaimId = claimRes.body.data.id;

    const accountsRes = await request(server)
      .get('/api/v1/accounts/money-accounts')
      .set(harness.alpha.authHeaders);
    expect(accountsRes.status).toBe(200);
    const accounts = accountsRes.body.data.accounts as Array<{ id: string; type: string }>;
    const cashAcc = accounts.find((a) => a.type === 'CASH');
    const bankAcc = accounts.find((a) => a.type === 'BANK');
    expect(cashAcc).toBeDefined();
    alphaIds.cashAccountId = cashAcc!.id;
    alphaIds.bankAccountId = bankAcc?.id || cashAcc!.id;

    const expCatRes = await request(server)
      .post('/api/v1/accounts/expense-categories')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Alpha Utilities' });
    expect(expCatRes.status).toBe(201);
    alphaIds.expenseCategoryId = expCatRes.body.data.id;

    const expRes = await request(server)
      .post('/api/v1/accounts/expenses')
      .set(harness.alpha.authHeaders)
      .send({
        categoryId: alphaIds.expenseCategoryId,
        moneyAccountId: alphaIds.cashAccountId,
        branchId: harness.alpha.branchId,
        title: 'Alpha Secret Expense',
        amountPaisa: 1000,
      });
    expect(expRes.status).toBe(201);
    alphaIds.expenseId = expRes.body.data.id;

    const attRes = await request(server)
      .post(`/api/v1/accounts/expenses/${alphaIds.expenseId}/attachments`)
      .set(harness.alpha.authHeaders)
      .send({
        filename: 'receipt.png',
        mimetype: 'image/png',
        base64Data:
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      });
    expect(attRes.status).toBe(201);
    alphaIds.attachmentId = attRes.body.data.id;

    const expJobRes = await request(server)
      .post('/api/v1/reports/exports')
      .set(harness.alpha.authHeaders)
      .send({
        reportType: ReportType.SALES_BY_PRODUCT,
        format: ReportExportFormat.CSV,
        filters: {},
      });
    expect(expJobRes.status).toBe(202);
    alphaIds.exportId = expJobRes.body.data.id;

    // Seed B2B resources for Alpha
    const grpRes = await request(server)
      .post('/api/v1/b2b/customer-groups')
      .set(harness.alpha.authHeaders)
      .send({ name: 'Alpha Wholesale', code: 'ALPHA_WH', defaultCreditTermsDays: 15 });
    expect(grpRes.status).toBe(201);
    alphaIds.customerGroupId = grpRes.body.data.id;

    const plRes = await request(server)
      .post('/api/v1/b2b/price-lists')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Secret Price List',
        customerGroupId: alphaIds.customerGroupId,
        items: [{ productId: alphaIds.productId, minQty: 5, unitPricePaisa: 7500 }],
      });
    expect(plRes.status).toBe(201);
    alphaIds.priceListId = plRes.body.data.id;

    const qtRes = await request(server)
      .post('/api/v1/b2b/quotations')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerId: alphaIds.customerId,
        items: [{ productId: alphaIds.productId, quantity: 3 }],
      });
    expect(qtRes.status).toBe(201);
    alphaIds.quotationId = qtRes.body.data.id;

    const soRes = await request(server)
      .post(`/api/v1/b2b/quotations/${alphaIds.quotationId}/convert`)
      .set(harness.alpha.authHeaders)
      .send({});
    expect(soRes.status).toBe(201);
    alphaIds.salesOrderId = soRes.body.data.id;
    const soItemId = soRes.body.data.items[0].id as string;

    const dcRes = await request(server)
      .post(`/api/v1/b2b/orders/${alphaIds.salesOrderId}/challans`)
      .set(harness.alpha.authHeaders)
      .send({ items: [{ salesOrderItemId: soItemId, quantity: 2 }] });
    expect(dcRes.status).toBe(201);
    alphaIds.challanId = dcRes.body.data.id;

    // Seed Promotions & Bundles for Alpha
    const promoRes = await request(server)
      .post('/api/v1/promotions')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Secret Promo',
        type: 'PERCENTAGE_OFF',
        scope: 'CART',
        conditions: { discountPercent: 10 },
      });
    expect(promoRes.status).toBe(201);
    alphaIds.promotionId = promoRes.body.data.id;

    const bundleRes = await request(server)
      .post('/api/v1/bundles')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Secret Bundle',
        sku: `XT-BND-${Date.now()}`,
        unitId: alphaIds.unitId,
        sellingPricePaisa: 14000,
        items: [{ componentProductId: alphaIds.productId, quantity: 2 }],
      });
    expect(bundleRes.status).toBe(201);
    alphaIds.bundleId = bundleRes.body.data.id;

    // Seed Production Recipe & Order for Alpha
    const rawMatRes = await request(server)
      .post('/api/v1/catalog/products')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Secret Ingredient',
        sku: `XT-RAW-${Date.now()}`,
        unitId: alphaIds.unitId,
        costPricePaisa: 1000,
        sellingPricePaisa: 2000,
      });
    expect(rawMatRes.status).toBe(201);

    const recipeRes = await request(server)
      .post('/api/v1/production/recipes')
      .set(harness.alpha.authHeaders)
      .send({
        finishedProductId: alphaIds.productId,
        name: 'Alpha Secret Recipe',
        expectedYieldQty: 10,
        items: [{ rawProductId: rawMatRes.body.data.id, quantity: 2 }],
      });
    expect(recipeRes.status).toBe(201);
    alphaIds.recipeId = recipeRes.body.data.id;

    const prodOrderRes = await request(server)
      .post('/api/v1/production/orders')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        recipeId: alphaIds.recipeId,
      });
    expect(prodOrderRes.status).toBe(201);
    alphaIds.productionOrderId = prodOrderRes.body.data.id;

    // Seed HR Employee & Payroll Run for Alpha
    const empRes = await request(server)
      .post('/api/v1/hr/employees')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        name: 'Alpha Secret Staff',
        designation: 'Manager',
        joinedAt: '2026-01-01',
        salaryStructure: { baseSalaryPaisa: 1_000_000 },
      });
    expect(empRes.status).toBe(201);
    alphaIds.employeeId = empRes.body.data.id;

    const runRes = await request(server)
      .post('/api/v1/hr/payroll-runs')
      .set(harness.alpha.authHeaders)
      .send({ year: 2026, month: 4 });
    expect(runRes.status).toBe(201);
    alphaIds.payrollRunId = runRes.body.data.id;
    alphaIds.payslipId = runRes.body.data.payslips[0].id;

    // Seed Double-Entry Accounting resources for Alpha
    const coaRes = await request(server)
      .get('/api/v1/accounting/chart-of-accounts')
      .set(harness.alpha.authHeaders);
    expect(coaRes.status).toBe(200);
    const cashCoa = coaRes.body.data.find((c: any) => c.code === '1010');
    const expCoa = coaRes.body.data.find((c: any) => c.code === '5100');
    alphaIds.chartAccountId = cashCoa.id;

    const jeRes = await request(server)
      .post('/api/v1/accounting/journal-entries')
      .set(harness.alpha.authHeaders)
      .send({
        description: 'Alpha Secret Journal',
        lines: [
          { accountId: expCoa.id, debitPaisa: 500, creditPaisa: 0 },
          { accountId: cashCoa.id, debitPaisa: 0, creditPaisa: 500 },
        ],
      });
    expect(jeRes.status).toBe(201);
    alphaIds.journalEntryId = jeRes.body.data.id;

    const stmtRes = await request(server)
      .post('/api/v1/accounting/bank-statements/import')
      .set(harness.alpha.authHeaders)
      .send({
        moneyAccountId: alphaIds.bankAccountId,
        statementName: 'Alpha Secret Statement',
        fileName: 'alpha.csv',
        openingBalancePaisa: 0,
        csvContent: 'Date,Description,Debit,Credit\n2026-12-01,Deposit,0,100.00',
      });
    expect(stmtRes.status).toBe(201);
    alphaIds.bankStatementId = stmtRes.body.data.statement.id;

    // Seed Social Commerce OnlineOrder & Shipment for Alpha
    const onlineOrderRes = await request(server)
      .post('/api/v1/commerce/orders')
      .set(harness.alpha.authHeaders)
      .send({
        branchId: harness.alpha.branchId,
        customerName: 'Alpha Secret Online Buyer',
        customerPhone: '01799990001',
        deliveryAddress: 'Dhaka',
        items: [{ productId: alphaIds.productId, quantity: 1 }],
      });
    expect(onlineOrderRes.status).toBe(201);
    alphaIds.onlineOrderId = onlineOrderRes.body.data.id;

    const shipmentRes = await request(server)
      .post('/api/v1/commerce/shipments')
      .set(harness.alpha.authHeaders)
      .send({
        onlineOrderId: alphaIds.onlineOrderId,
      });
    expect(shipmentRes.status).toBe(201);
    alphaIds.shipmentId = shipmentRes.body.data.id;

    // Seed API Key & Webhook Endpoint for Alpha
    const apiKeyRes = await request(server)
      .post('/api/v1/integrations/api-keys')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Secret Key',
        scopes: ['products:read'],
      });
    expect(apiKeyRes.status).toBe(201);
    alphaIds.apiKeyId = apiKeyRes.body.data.apiKey.id;

    const webhookEpRes = await request(server)
      .post('/api/v1/integrations/webhooks/endpoints')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Secret Hook',
        url: 'https://hooks.example.com/alpha',
        events: ['sale.created'],
      });
    expect(webhookEpRes.status).toBe(201);
    alphaIds.webhookEndpointId = webhookEpRes.body.data.endpoint.id;

    // Seed Phase 33 Approval Rule, Request, Audit Log & Deletion Request for Alpha
    const appRuleRes = await request(server)
      .post('/api/v1/approvals/rules')
      .set(harness.alpha.authHeaders)
      .send({
        name: 'Alpha Secret Rule',
        actionType: 'EXPENSE',
        thresholdValue: 1000,
        thresholdOperator: 'GT',
      });
    expect(appRuleRes.status).toBe(201);
    alphaIds.approvalRuleId = appRuleRes.body.data.id;

    const appReqRes = await request(server)
      .post('/api/v1/approvals/requests')
      .set(harness.alpha.authHeaders)
      .send({
        actionType: 'EXPENSE',
        title: 'Alpha Secret Approval Request',
        metricValue: 5000,
        payload: { title: 'Secret' },
      });
    expect(appReqRes.status).toBe(201);
    alphaIds.approvalRequestId = appReqRes.body.data.id;

    const auditListRes = await request(server)
      .get('/api/v1/platform/audit-logs?limit=1')
      .set(harness.alpha.authHeaders);
    expect(auditListRes.status).toBe(200);
    alphaIds.auditLogId = auditListRes.body.data.items[0].id;

    const delReqRes = await request(server)
      .post('/api/v1/platform/deletion-requests')
      .set(harness.alpha.authHeaders)
      .send({
        reason: 'Alpha Secret Deletion Test',
        confirmationPhrase: `DELETE ${harness.alpha.tenantSlug}`,
        gracePeriodDays: 14,
      });
    expect(delReqRes.status).toBe(201);
    alphaIds.deletionRequestId = delReqRes.body.data.id;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('isolates Tenant, Branch, User, and Catalog routes', async () => {
    const server = app.getHttpServer();
    const beta = harness.beta.authHeaders;

    const tenantSettings = await request(server).get('/api/v1/tenants/settings').set(beta);
    expect(tenantSettings.status).toBe(200);
    expect(tenantSettings.body.data.id).toBe(harness.beta.tenantId);

    // Cross-tenant ID lookups must return 404
    const notFoundReads = [
      `/api/v1/branches/${alphaIds.branch2Id}`,
      `/api/v1/users/${harness.alpha.ownerId}`,
      `/api/v1/catalog/categories/${alphaIds.categoryId}`,
      `/api/v1/catalog/brands/${alphaIds.brandId}`,
      `/api/v1/catalog/products/${alphaIds.productId}`,
      `/api/v1/catalog/products/${alphaIds.productId}/price-history`,
      `/api/v1/catalog/products/${alphaIds.productId}/variants`,
    ];
    for (const url of notFoundReads) {
      const res = await request(server).get(url).set(beta);
      expect(res.status, `GET ${url} should be 404`).toBe(404);
    }

    // List endpoints must never include Alpha records
    const productsList = await request(server).get('/api/v1/catalog/products').set(beta);
    expect(productsList.status).toBe(200);
    expect(JSON.stringify(productsList.body.data)).not.toContain(alphaIds.productId);

    const csvRes = await request(server).get('/api/v1/catalog/products/export/csv').set(beta);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).not.toContain('Alpha Secret Drink');
  });

  it('isolates Inventory, Purchasing, and Customer routes', async () => {
    const server = app.getHttpServer();
    const beta = harness.beta.authHeaders;

    // Inventory list isolation
    const levelsRes = await request(server).get('/api/v1/inventory/levels').set(beta);
    expect(levelsRes.status).toBe(200);
    expect(JSON.stringify(levelsRes.body.data)).not.toContain(alphaIds.productId);

    const movementsRes = await request(server).get('/api/v1/inventory/movements').set(beta);
    expect(movementsRes.status).toBe(200);
    expect(JSON.stringify(movementsRes.body.data)).not.toContain(alphaIds.productId);

    // Cross-tenant transfer receive blocked
    const recvRes = await request(server)
      .post(`/api/v1/inventory/transfers/${alphaIds.transferId}/receive`)
      .set(beta);
    expect(recvRes.status).toBe(404);

    // Purchasing isolation
    const supGet = await request(server)
      .get(`/api/v1/purchasing/suppliers/${alphaIds.supplierId}`)
      .set(beta);
    expect(supGet.status).toBe(404);

    const invGet = await request(server)
      .get(`/api/v1/purchasing/invoices/${alphaIds.purchaseInvoiceId}`)
      .set(beta);
    expect(invGet.status).toBe(404);

    const supPay = await request(server)
      .post('/api/v1/purchasing/payments')
      .set(beta)
      .send({ supplierId: alphaIds.supplierId, amountPaisa: 1000, paymentMethod: 'CASH' });
    expect(supPay.status).toBe(404);

    // Customer isolation
    const custRoutes = [
      `/api/v1/customers/${alphaIds.customerId}`,
      `/api/v1/customers/${alphaIds.customerId}/ledger`,
      `/api/v1/customers/${alphaIds.customerId}/aging`,
      `/api/v1/customers/${alphaIds.customerId}/statement`,
      `/api/v1/customers/${alphaIds.customerId}/statement/pdf`,
      `/api/v1/customers/${alphaIds.customerId}/statement-links`,
    ];
    for (const url of custRoutes) {
      const res = await request(server).get(url).set(beta);
      expect(res.status, `GET ${url} should be 404`).toBe(404);
    }

    const custPay = await request(server)
      .post(`/api/v1/customers/${alphaIds.customerId}/payments`)
      .set(beta)
      .send({ amountPaisa: 500, paymentMethod: 'CASH' });
    expect(custPay.status).toBe(404);
  });

  it('isolates Sales, Shifts, Accounts, Reports, Jobs & Platform routes', async () => {
    const server = app.getHttpServer();
    const beta = harness.beta.authHeaders;

    // Sales & Shifts
    const notFoundGets = [
      `/api/v1/sales/${alphaIds.saleId}`,
      `/api/v1/sales/${alphaIds.saleId}/receipt`,
      `/api/v1/sales/${alphaIds.saleId}/pdf`,
      `/api/v1/sales/held-carts/${alphaIds.heldCartId}`,
      `/api/v1/sales/shifts/${alphaIds.shiftId}/z-report`,
      `/api/v1/accounts/money-accounts/${alphaIds.cashAccountId}`,
      `/api/v1/accounts/money-accounts/${alphaIds.cashAccountId}/transactions`,
      `/api/v1/accounts/expenses/${alphaIds.expenseId}`,
      `/api/v1/accounts/expenses/${alphaIds.expenseId}/attachments/${alphaIds.attachmentId}/download`,
      `/api/v1/reports/exports/${alphaIds.exportId}`,
      `/api/v1/reports/exports/${alphaIds.exportId}/download`,
      `/api/v1/b2b/customer-groups/${alphaIds.customerGroupId}`,
      `/api/v1/b2b/price-lists/${alphaIds.priceListId}`,
      `/api/v1/b2b/quotations/${alphaIds.quotationId}`,
      `/api/v1/b2b/quotations/${alphaIds.quotationId}/pdf`,
      `/api/v1/b2b/orders/${alphaIds.salesOrderId}`,
      `/api/v1/b2b/orders/${alphaIds.salesOrderId}/pdf`,
      `/api/v1/b2b/challans/${alphaIds.challanId}`,
      `/api/v1/b2b/challans/${alphaIds.challanId}/pdf`,
      `/api/v1/promotions/${alphaIds.promotionId}`,
      `/api/v1/bundles/${alphaIds.bundleId}`,
      `/api/v1/inventory/serials/${alphaIds.serialId}`,
      `/api/v1/warranty/serials/${alphaIds.serialNumber}/timeline`,
      `/api/v1/warranty/claims/${alphaIds.warrantyClaimId}`,
      `/api/v1/production/recipes/${alphaIds.recipeId}`,
      `/api/v1/production/orders/${alphaIds.productionOrderId}`,
      `/api/v1/hr/employees/${alphaIds.employeeId}`,
      `/api/v1/hr/payroll-runs/${alphaIds.payrollRunId}`,
      `/api/v1/hr/payslips/${alphaIds.payslipId}`,
      `/api/v1/hr/payslips/${alphaIds.payslipId}/pdf`,
      `/api/v1/accounting/journal-entries/${alphaIds.journalEntryId}`,
      `/api/v1/accounting/bank-statements/${alphaIds.bankStatementId}`,
      `/api/v1/commerce/orders/${alphaIds.onlineOrderId}`,
      `/api/v1/commerce/shipments/${alphaIds.shipmentId}`,
      `/api/v1/integrations/api-keys/${alphaIds.apiKeyId}`,
      `/api/v1/integrations/webhooks/endpoints/${alphaIds.webhookEndpointId}`,
      `/api/v1/approvals/requests/${alphaIds.approvalRequestId}`,
      `/api/v1/platform/audit-logs/${alphaIds.auditLogId}`,
    ];
    for (const url of notFoundGets) {
      const res = await request(server).get(url).set(beta);
      expect(res.status, `GET ${url} should be 404`).toBe(404);
    }

    // Cross-tenant mutations blocked
    const closeShift = await request(server)
      .post(`/api/v1/sales/shifts/${alphaIds.shiftId}/close`)
      .set(beta)
      .send({ countedCashPaisa: 10000 });
    expect(closeShift.status).toBe(404);

    const voidExp = await request(server)
      .post(`/api/v1/accounts/expenses/${alphaIds.expenseId}/void`)
      .set(beta)
      .send({ reason: 'Cross-tenant hack' });
    expect(voidExp.status).toBe(404);

    const confirmOrder = await request(server)
      .post(`/api/v1/commerce/orders/${alphaIds.onlineOrderId}/confirm`)
      .set(beta);
    expect(confirmOrder.status).toBe(404);

    const openDispute = await request(server)
      .post(`/api/v1/commerce/shipments/${alphaIds.shipmentId}/dispute`)
      .set(beta)
      .send({ reason: 'Cross-tenant dispute' });
    expect(openDispute.status).toBe(404);

    const approveCrossTenant = await request(server)
      .post(`/api/v1/approvals/requests/${alphaIds.approvalRequestId}/approve`)
      .set(beta)
      .send({});
    expect(approveCrossTenant.status).toBe(404);

    const updateRuleCrossTenant = await request(server)
      .patch(`/api/v1/approvals/rules/${alphaIds.approvalRuleId}`)
      .set(beta)
      .send({ name: 'Hijacked Rule' });
    expect(updateRuleCrossTenant.status).toBe(404);

    const cancelDelCrossTenant = await request(server)
      .post(`/api/v1/platform/deletion-requests/${alphaIds.deletionRequestId}/cancel`)
      .set(beta)
      .send({});
    expect(cancelDelCrossTenant.status).toBe(404);

    // Reports & Platform routes scoped strictly to Beta
    const reportRoutes = [
      '/api/v1/reports/dashboard',
      '/api/v1/reports/sales/by-day',
      '/api/v1/reports/sales/by-product',
      '/api/v1/reports/promotions/performance',
      '/api/v1/promotions',
      '/api/v1/bundles',
      '/api/v1/inventory/serials',
      '/api/v1/warranty/lookup',
      '/api/v1/warranty/claims',
      '/api/v1/production/recipes',
      '/api/v1/production/orders',
      '/api/v1/production/wastage',
      '/api/v1/production/reports/yield-variance',
      '/api/v1/reports/production/yield-variance',
      '/api/v1/hr/employees',
      '/api/v1/hr/attendance',
      '/api/v1/hr/leaves',
      '/api/v1/hr/advances',
      '/api/v1/hr/commission-rules',
      '/api/v1/hr/payroll-runs',
      '/api/v1/hr/reports/payroll-summary',
      '/api/v1/reports/hr/payroll-summary',
      '/api/v1/reports/inventory/stock-valuation',
      '/api/v1/accounts/cash-book',
      '/api/v1/accounts/day-book',
      '/api/v1/accounts/pnl',
      '/api/v1/accounting/chart-of-accounts',
      '/api/v1/accounting/journal-entries',
      '/api/v1/accounting/periods',
      '/api/v1/accounting/reports/trial-balance',
      '/api/v1/accounting/reports/general-ledger',
      '/api/v1/accounting/reports/profit-and-loss',
      '/api/v1/accounting/reports/balance-sheet',
      '/api/v1/accounting/reports/cash-flow',
      '/api/v1/accounting/bank-statements',
      '/api/v1/commerce/orders',
      '/api/v1/commerce/providers',
      '/api/v1/commerce/shipments',
      '/api/v1/commerce/cod/reconciliation',
      '/api/v1/commerce/cod/remittances',
      '/api/v1/platform/audit-logs',
      '/api/v1/jobs/reconciliations',
      '/api/v1/notifications/logs',
      '/api/v1/notifications/providers',
      '/api/v1/notifications/opt-outs',
      '/api/v1/customers/feedback',
      '/api/v1/customers/feedback/report',
      '/api/v1/customers/pending-collections',
      '/api/v1/reports/satisfaction',
      '/api/v1/integrations/api-keys',
      '/api/v1/integrations/webhooks/endpoints',
      '/api/v1/integrations/webhooks/deliveries',
      '/api/v1/insights/abc',
      '/api/v1/insights/margins',
      '/api/v1/insights/stock-aging',
      '/api/v1/insights/basket',
      '/api/v1/insights/forecast',
      '/api/v1/insights/anomalies',
      '/api/v1/insights/alerts',
      '/api/v1/approvals/rules',
      '/api/v1/approvals/requests',
      '/api/v1/approvals/notifications',
      '/api/v1/auth/sessions',
      '/api/v1/platform/retention',
      '/api/v1/platform/deletion-requests',
    ];
    for (const url of reportRoutes) {
      const res = await request(server).get(url).set(beta);
      expect(res.status, `GET ${url} for Beta should succeed scoped to Beta`).toBe(200);
      const serialized = JSON.stringify(res.body.data);
      expect(serialized).not.toContain('Alpha Secret Drink');
      expect(serialized).not.toContain('Alpha Secret Expense');
      expect(serialized).not.toContain(alphaIds.saleId);
    }

    // Tenant spoofing via x-tenant-id header rejected
    const spoofRes = await request(server)
      .get('/api/v1/sales')
      .set('Authorization', `Bearer ${harness.beta.accessToken}`)
      .set('x-tenant-id', harness.alpha.tenantId);
    expect(spoofRes.status).toBe(401);
  });
});
