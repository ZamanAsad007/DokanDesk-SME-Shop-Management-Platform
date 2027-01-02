import { apiDownloadBlob, apiRequest, apiRequestPaginated } from './api-client';
import type {
  AccountTransaction,
  AuditLogItem,
  AuthResponse,
  AuthTokens,
  AvailableSerialItem,
  Branch,
  Brand,
  BundleAvailabilityItem,
  CashBookResponse,
  Category,
  CsvImportReport,
  Customer,
  CustomerAgingResponse,
  CustomerGroup,
  CustomerLedgerEntry,
  CustomerPayment,
  CustomerStatementData,
  DashboardSummaryResponse,
  DayBookResponse,
  DeadStockResponse,
  DeliveryChallan,
  Expense,
  ExpenseAttachment,
  ExpenseCategory,
  HeldCart,
  LowStockReportResponse,
  MeResponse,
  MoneyAccount,
  MoneyAccountsListResponse,
  NotificationLogItem,
  PaginationMeta,
  PayablesReport,
  PlanItem,
  PriceList,
  PayrollRunRecord,
  PayrollRunStatus,
  PayrollSummaryReportResponse,
  PayslipRecord,
  ProductionOrderRecord,
  ProductionOrderStatus,
  ProductionYieldVarianceResponse,
  ProductBundleRecord,
  ProductDetail,
  ProductListItem,
  ProductSerialRecord,
  PromotionPerformanceResponse,
  PromotionPreviewResponse,
  PromotionRecord,
  PublicQuotation,
  PurchaseInvoice,
  PurchaseReturn,
  Quotation,
  ReceivablesPayablesSummary,
  ReconciliationRunItem,
  ReportCatalogItem,
  ReportExportRecord,
  ResolvedPriceItem,
  SaleDetail,
  SaleListItem,
  SaleReturnDetail,
  SalesByBranchResponse,
  SalesByCashierResponse,
  SalesByCategoryResponse,
  SalesByDayResponse,
  SalesByProductResponse,
  SalesOrder,
  SerialNumberStatus,
  ShiftCashMovement,
  ShiftReportItem,
  ShiftSummary,
  ShiftZReport,
  ShopAgingReport,
  SimplePnlResponse,
  StaffUser,
  StockAdjustmentItem,
  StockLevelItem,
  StockMovementItem,
  StockMovementType,
  StockTransferItem,
  StockValuationResponse,
  SubscriptionSummary,
  SuperAdminOverview,
  SuperAdminTenantDetail,
  SuperAdminTenantItem,
  Supplier,
  SupplierLedgerEntry,
  SupplierPayablesReportResponse,
  SupplierPayment,
  TenantSettings,
  Unit,
  AdvanceStatus,
  AttendanceRecordItem,
  AttendanceStatus,
  CommissionBasis,
  CommissionRuleRecord,
  EmployeeRecord,
  EmploymentStatus,
  LeaveRecordItem,
  LeaveStatus,
  LeaveType,
  SalaryAdvanceRecord,
  SalaryStructureRecord,
  VatSummaryResponse,
  WarrantyClaimRecord,
  WarrantyClaimStatus,
  RecipeRecord,
  WastageLogRecord,
  WastageReason,
  WastageType,
  AccountingPeriodRecord,
  BalanceSheetResponse,
  BankReconciliationRecord,
  BankStatementDetailResponse,
  BankStatementLineRecord,
  BankStatementRecord,
  CashFlowSummaryResponse,
  ChartOfAccountRecord,
  DoubleEntryPnlResponse,
  GeneralLedgerResponse,
  JournalEntryRecord,
  TrialBalanceResponse,
} from './types';
import type {
  AccountTransactionDirection,
  AccountTransactionType,
  CloseShiftInput,
  CollectPaymentBodyInput,
  CreateAccountTransactionInput,
  CreateCustomerInput,
  CreateCustomerGroupInput,
  CreateCustomerLedgerAdjustmentInput,
  CreateDeliveryChallanInput,
  CreateExpenseCategoryInput,
  CreateExpenseInput,
  CreateHeldCartInput,
  CreateInvoiceFromChallansInput,
  CreateMoneyAccountInput,
  CreatePlanInput,
  CreatePriceListInput,
  CreatePurchaseInvoiceInput,
  CreatePurchaseReturnInput,
  CreateQuotationInput,
  CreateReportExportInput,
  CreateSaleInput,
  CreateSaleReturnInput,
  CreateSalesOrderInput,
  CreateSupplierInput,
  CreateSupplierPaymentInput,
  ResolvePricesInput,
  UpdateCustomerGroupInput,
  UpdatePriceListInput,
  UpsertPriceListItemsInput,
  ExpenseStatus,
  JobType,
  MoneyAccountType,
  NotificationChannel,
  OpenShiftInput,
  ReportExportFormat,
  ReportExportStatus,
  ReportType,
  Role,
  ShiftCashMovementInput,
  TransferMoneyAccountsInput,
  TriggerJobInput,
  UpdateCustomerInput,
  UpdateExpenseCategoryInput,
  UpdateMoneyAccountInput,
  UpdatePlanInput,
  UpdateSupplierInput,
  UploadExpenseAttachmentInput,
  VoidExpenseInput,
  VoidSaleInput,
} from '@dokandesk/shared';

export const authApi = {
  login: (data: { email: string; password: string; tenantSlug?: string }) =>
    apiRequest<import('./types').LoginResponse>('/auth/login', {
      method: 'POST',
      body: data,
      skipAuth: true,
    }),

  verifyTwoFactorLogin: (data: { challengeToken: string; code: string }) =>
    apiRequest<AuthResponse>('/auth/2fa/verify-login', {
      method: 'POST',
      body: data,
      skipAuth: true,
    }),

  getTwoFactorStatus: () =>
    apiRequest<import('./types').TwoFactorStatusResponse>('/auth/2fa/status'),

  setupTwoFactor: () =>
    apiRequest<import('./types').TwoFactorSetupResponse>('/auth/2fa/setup', { method: 'POST' }),

  verifyTwoFactorSetup: (code: string) =>
    apiRequest<{ enabled: boolean; verifiedAt: string; recoveryCodes: string[] }>(
      '/auth/2fa/verify-setup',
      { method: 'POST', body: { code } },
    ),

  regenerateRecoveryCodes: (code: string) =>
    apiRequest<{ recoveryCodes: string[] }>('/auth/2fa/recovery-codes/regenerate', {
      method: 'POST',
      body: { code },
    }),

  disableTwoFactor: (data: { password: string; code: string }) =>
    apiRequest<{ enabled: boolean }>('/auth/2fa/disable', {
      method: 'POST',
      body: data,
    }),

  listSessions: () => apiRequest<import('./types').UserSessionItem[]>('/auth/sessions'),

  revokeSession: (sessionId: string) =>
    apiRequest<{ success: boolean; sessionId: string; revokedReason: string }>(
      `/auth/sessions/${sessionId}`,
      { method: 'DELETE' },
    ),

  revokeOtherSessions: () =>
    apiRequest<{ success: boolean; revokedCount: number }>('/auth/sessions/revoke-others', {
      method: 'POST',
    }),

  demoLogin: (role: 'OWNER' | 'MANAGER' | 'CASHIER') =>
    apiRequest<AuthResponse>('/auth/demo-login', {
      method: 'POST',
      body: { role },
      skipAuth: true,
    }),

  registerShop: (data: {
    shopName: string;
    shopSlug: string;
    currency: string;
    vatRatePercent: number;
    allowNegativeStock: boolean;
    ownerName: string;
    ownerEmail: string;
    ownerPhone?: string;
    ownerPassword: string;
  }) => apiRequest<AuthResponse>('/auth/register', { method: 'POST', body: data, skipAuth: true }),

  refresh: (refreshToken: string) =>
    apiRequest<AuthTokens>('/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
      skipAuth: true,
    }),

  logout: (refreshToken?: string) =>
    apiRequest<{ success: boolean; message: string }>('/auth/logout', {
      method: 'POST',
      body: { refreshToken },
      skipAuth: true,
    }),

  getMe: () => apiRequest<MeResponse>('/auth/me'),

  forgotPassword: (data: { email: string; tenantSlug?: string }) =>
    apiRequest<{ success: boolean; message: string; debugToken?: string }>(
      '/auth/forgot-password',
      { method: 'POST', body: data, skipAuth: true },
    ),

  resetPassword: (data: { token: string; newPassword: string }) =>
    apiRequest<{ success: boolean; message: string }>('/auth/reset-password', {
      method: 'POST',
      body: data,
      skipAuth: true,
    }),
};

export const tenantsApi = {
  getSettings: () => apiRequest<TenantSettings>('/tenants/settings'),
  updateSettings: (data: {
    name?: string;
    currency?: string;
    vatRatePercent?: number;
    allowNegativeStock?: boolean;
    requireOpenShift?: boolean;
    cashierMaxDiscountPercent?: number;
  }) => apiRequest<TenantSettings>('/tenants/settings', { method: 'PATCH', body: data }),
};

export const branchesApi = {
  list: () => apiRequest<Branch[]>('/branches'),
  create: (data: {
    name: string;
    code: string;
    isMain?: boolean;
    address?: string;
    phone?: string;
  }) => apiRequest<Branch>('/branches', { method: 'POST', body: data }),
  update: (id: string, data: { name?: string; code?: string; address?: string; phone?: string }) =>
    apiRequest<Branch>(`/branches/${id}`, { method: 'PATCH', body: data }),
  delete: (id: string) =>
    apiRequest<{ success: boolean; message: string }>(`/branches/${id}`, { method: 'DELETE' }),
};

export const usersApi = {
  list: (query: { page?: number; limit?: number } = {}) =>
    apiRequest<{ users: StaffUser[]; meta: PaginationMeta }>('/users', { query }),
  create: (data: {
    email: string;
    name: string;
    password: string;
    role: Exclude<Role, 'OWNER'>;
    phone?: string;
    managerPin?: string;
    branchIds?: string[];
  }) => apiRequest<StaffUser>('/users', { method: 'POST', body: data }),
  update: (
    id: string,
    data: {
      name?: string;
      phone?: string;
      role?: Role;
      status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
      branchIds?: string[];
    },
  ) => apiRequest<StaffUser>(`/users/${id}`, { method: 'PATCH', body: data }),
  setManagerPin: (id: string, managerPin: string) =>
    apiRequest<{ success: boolean; message: string }>(`/users/${id}/manager-pin`, {
      method: 'POST',
      body: { managerPin },
    }),
  deactivate: (id: string) =>
    apiRequest<{ success: boolean; message: string }>(`/users/${id}`, { method: 'DELETE' }),
};

export const catalogApi = {
  listCategories: () => apiRequest<Category[]>('/catalog/categories'),
  createCategory: (data: { name: string; parentId?: string; description?: string }) =>
    apiRequest<Category>('/catalog/categories', { method: 'POST', body: data }),
  updateCategory: (
    id: string,
    data: { name?: string; parentId?: string | null; description?: string | null },
  ) => apiRequest<Category>(`/catalog/categories/${id}`, { method: 'PATCH', body: data }),
  deleteCategory: (id: string) =>
    apiRequest<{ success: boolean; message: string }>(`/catalog/categories/${id}`, {
      method: 'DELETE',
    }),

  listBrands: () => apiRequest<Brand[]>('/catalog/brands'),
  createBrand: (data: { name: string; description?: string }) =>
    apiRequest<Brand>('/catalog/brands', { method: 'POST', body: data }),
  updateBrand: (id: string, data: { name?: string; description?: string | null }) =>
    apiRequest<Brand>(`/catalog/brands/${id}`, { method: 'PATCH', body: data }),
  deleteBrand: (id: string) =>
    apiRequest<{ success: boolean; message: string }>(`/catalog/brands/${id}`, {
      method: 'DELETE',
    }),

  listUnits: () => apiRequest<Unit[]>('/catalog/units'),
  createUnit: (data: { name: string; code: string }) =>
    apiRequest<Unit>('/catalog/units', { method: 'POST', body: data }),
  createUnitConversion: (data: { fromUnitId: string; toUnitId: string; multiplier: number }) =>
    apiRequest<unknown>('/catalog/units/conversions', { method: 'POST', body: data }),

  listProducts: (query: {
    search?: string;
    categoryId?: string;
    brandId?: string;
    isSerialTracked?: boolean;
    isActive?: boolean;
    page?: number;
    limit?: number;
  }) =>
    apiRequest<{ products: ProductListItem[]; meta: PaginationMeta }>('/catalog/products', {
      query,
    }),

  getProduct: (id: string) => apiRequest<ProductDetail>(`/catalog/products/${id}`),

  createProduct: (data: {
    name: string;
    sku: string;
    barcode?: string;
    description?: string;
    categoryId?: string;
    brandId?: string;
    unitId: string;
    costPricePaisa: number;
    sellingPricePaisa: number;
    mrpPaisa?: number;
    vatRatePercent?: number;
    reorderLevel?: number;
    isSerialTracked?: boolean;
    warrantyMonths?: number;
    warrantyTerms?: string | null;
    isActive?: boolean;
  }) => apiRequest<ProductDetail>('/catalog/products', { method: 'POST', body: data }),

  updateProduct: (
    id: string,
    data: {
      name?: string;
      sku?: string;
      barcode?: string | null;
      description?: string | null;
      categoryId?: string | null;
      brandId?: string | null;
      unitId?: string;
      costPricePaisa?: number;
      sellingPricePaisa?: number;
      mrpPaisa?: number | null;
      vatRatePercent?: number;
      reorderLevel?: number;
      isSerialTracked?: boolean;
      warrantyMonths?: number;
      warrantyTerms?: string | null;
      isActive?: boolean;
      priceChangeReason?: string;
    },
  ) => apiRequest<ProductDetail>(`/catalog/products/${id}`, { method: 'PATCH', body: data }),

  deleteProduct: (id: string) =>
    apiRequest<{ success: boolean; message: string }>(`/catalog/products/${id}`, {
      method: 'DELETE',
    }),

  uploadProductImage: (
    id: string,
    data: { filename: string; mimetype: string; base64Data: string },
  ) => apiRequest<ProductDetail>(`/catalog/products/${id}/image`, { method: 'POST', body: data }),

  importCsv: (csvContent: string) =>
    apiRequest<CsvImportReport>('/catalog/products/import/csv', {
      method: 'POST',
      body: { csvContent },
    }),

  exportCsv: () => apiRequest<string>('/catalog/products/export/csv'),
};

export const inventoryApi = {
  getLevels: (query: {
    branchId?: string;
    productId?: string;
    lowStockOnly?: boolean;
    page?: number;
    limit?: number;
  }) =>
    apiRequest<{ items: StockLevelItem[]; meta: PaginationMeta }>('/inventory/levels', {
      query,
    }),

  getLowStock: (branchId?: string) =>
    apiRequest<{ items: StockLevelItem[]; meta: PaginationMeta }>('/inventory/low-stock', {
      query: { branchId },
    }),

  getMovements: (query: {
    branchId?: string;
    productId?: string;
    type?: StockMovementType;
    fromDate?: string;
    toDate?: string;
    page?: number;
    limit?: number;
  }) =>
    apiRequest<{ items: StockMovementItem[]; meta: PaginationMeta }>('/inventory/movements', {
      query,
    }),

  recordOpeningStock: (data: {
    branchId: string;
    productId: string;
    quantity: number;
    unitCostPaisa: number;
    notes?: string;
  }) => apiRequest<unknown>('/inventory/opening', { method: 'POST', body: data }),

  listAdjustments: (query: {
    branchId?: string;
    productId?: string;
    page?: number;
    limit?: number;
  }) =>
    apiRequest<{ items: StockAdjustmentItem[]; meta: PaginationMeta }>('/inventory/adjustments', {
      query,
    }),

  recordAdjustment: (data: {
    branchId: string;
    productId: string;
    quantityDelta: number;
    reason: string;
    notes?: string;
  }) => apiRequest<unknown>('/inventory/adjustments', { method: 'POST', body: data }),

  recordDamage: (data: {
    branchId: string;
    productId: string;
    quantity: number;
    reason?: string;
    notes?: string;
  }) => apiRequest<unknown>('/inventory/damage', { method: 'POST', body: data }),

  listTransfers: (query: {
    branchId?: string;
    status?: 'DISPATCHED' | 'RECEIVED' | 'CANCELLED';
    page?: number;
    limit?: number;
  }) =>
    apiRequest<{ items: StockTransferItem[]; meta: PaginationMeta }>('/inventory/transfers', {
      query,
    }),

  createTransfer: (data: {
    fromBranchId: string;
    toBranchId: string;
    items: Array<{ productId: string; quantity: number }>;
    notes?: string;
  }) => apiRequest<StockTransferItem>('/inventory/transfers', { method: 'POST', body: data }),

  receiveTransfer: (id: string) =>
    apiRequest<StockTransferItem>(`/inventory/transfers/${id}/receive`, { method: 'POST' }),

  listSerials: (
    query: {
      branchId?: string;
      productId?: string;
      status?: SerialNumberStatus;
      search?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequest<{ items: ProductSerialRecord[]; meta: PaginationMeta }>('/inventory/serials', {
      query,
    }),

  listAvailableSerials: (query: {
    branchId: string;
    productId: string;
    search?: string;
    limit?: number;
  }) =>
    apiRequest<{ items: AvailableSerialItem[] }>('/inventory/serials/available', {
      query,
    }),

  getSerialById: (id: string) => apiRequest<ProductSerialRecord>(`/inventory/serials/${id}`),

  intakeSerials: (data: {
    branchId: string;
    productId: string;
    serialNumbers: string[];
    unitCostPaisa?: number;
    notes?: string;
  }) =>
    apiRequest<{ intakeCount: number; serials: ProductSerialRecord[] }>(
      '/inventory/serials/intake',
      { method: 'POST', body: data },
    ),
};

export const customersApi = {
  list: (
    query: {
      search?: string;
      hasDue?: boolean;
      isActive?: boolean;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<Customer[]>('/customers', { query }),

  getById: (id: string) => apiRequest<Customer>(`/customers/${id}`),

  create: (data: Partial<CreateCustomerInput> & { name: string }) =>
    apiRequest<Customer>('/customers', { method: 'POST', body: data }),

  update: (id: string, data: UpdateCustomerInput) =>
    apiRequest<Customer>(`/customers/${id}`, { method: 'PATCH', body: data }),

  delete: (id: string) => apiRequest<Customer>(`/customers/${id}`, { method: 'DELETE' }),

  getLedger: (
    id: string,
    query: {
      type?: 'SALE_DUE' | 'PAYMENT' | 'RETURN' | 'ADJUSTMENT';
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<CustomerLedgerEntry[]>(`/customers/${id}/ledger`, { query }),

  createAdjustment: (id: string, data: CreateCustomerLedgerAdjustmentInput) =>
    apiRequest<{ entry: CustomerLedgerEntry; customer: Customer }>(`/customers/${id}/adjustments`, {
      method: 'POST',
      body: data,
    }),

  collectPayment: (id: string, data: CollectPaymentBodyInput) =>
    apiRequest<{
      payment: CustomerPayment;
      ledgerEntry: CustomerLedgerEntry;
      customer: Customer;
    }>(`/customers/${id}/payments`, { method: 'POST', body: data }),

  listPayments: (
    query: {
      customerId?: string;
      branchId?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<CustomerPayment[]>('/customers/payments', { query }),

  getCustomerAging: (id: string, query: { asOfDate?: string; includeZeroBalance?: boolean } = {}) =>
    apiRequest<CustomerAgingResponse>(`/customers/${id}/aging`, { query }),

  getShopAging: (query: { asOfDate?: string; includeZeroBalance?: boolean } = {}) =>
    apiRequest<ShopAgingReport>('/customers/aging', { query }),

  getStatement: (id: string, query: { startDate?: string; endDate?: string } = {}) =>
    apiRequest<CustomerStatementData>(`/customers/${id}/statement`, { query }),

  downloadStatementPdf: (id: string, query: { startDate?: string; endDate?: string } = {}) =>
    apiDownloadBlob(`/customers/${id}/statement/pdf`, { query }),

  createStatementLink: (id: string, expiresInDays = 30) =>
    apiRequest<import('./types').StatementLinkRecord>(`/customers/${id}/statement-link`, {
      method: 'POST',
      body: { expiresInDays },
    }),

  listStatementLinks: (id: string) =>
    apiRequest<import('./types').StatementLinkRecord[]>(`/customers/${id}/statement-links`),

  revokeStatementLink: (customerId: string, linkId: string) =>
    apiRequest<{ revoked: boolean; id: string }>(
      `/customers/${customerId}/statement-links/${linkId}/revoke`,
      { method: 'POST' },
    ),

  sendDueReminder: (
    id: string,
    data: { channel: 'SMS' | 'WHATSAPP'; includeStatementLink?: boolean; expiresInDays?: number },
  ) =>
    apiRequest<import('./types').MessageDispatchResult>(`/customers/${id}/send-reminder`, {
      method: 'POST',
      body: data,
    }),

  listFeedback: (
    query: {
      branchId?: string;
      cashierId?: string;
      rating?: number;
      startDate?: string;
      endDate?: string;
      search?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<import('./types').CustomerFeedbackItem[]>('/customers/feedback', { query }),

  getSatisfactionReport: (
    query: { branchId?: string; startDate?: string; endDate?: string } = {},
  ) =>
    apiRequest<import('./types').SatisfactionReportResponse>('/customers/feedback/report', {
      query,
    }),

  listPendingCollections: (
    query: {
      status?: 'PENDING' | 'APPROVED' | 'REJECTED';
      customerId?: string;
      branchId?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequestPaginated<import('./types').PendingDueCollectionRecord[]>(
      '/customers/pending-collections',
      { query },
    ),

  approvePendingCollection: (
    requestId: string,
    data: { branchId?: string; reviewNotes?: string } = {},
  ) =>
    apiRequest<Record<string, unknown>>(
      `/customers/pending-collections/${requestId}/approve`,
      { method: 'POST', body: data },
    ),

  rejectPendingCollection: (requestId: string, reviewNotes: string) =>
    apiRequest<Record<string, unknown>>(
      `/customers/pending-collections/${requestId}/reject`,
      { method: 'POST', body: { reviewNotes } },
    ),
};

export const purchasingApi = {
  listSuppliers: (
    query: { search?: string; isActive?: boolean; page?: number; limit?: number } = {},
  ) => apiRequestPaginated<Supplier[]>('/purchasing/suppliers', { query }),

  getSupplier: (id: string) => apiRequest<Supplier>(`/purchasing/suppliers/${id}`),

  createSupplier: (data: CreateSupplierInput) =>
    apiRequest<Supplier>('/purchasing/suppliers', { method: 'POST', body: data }),

  updateSupplier: (id: string, data: UpdateSupplierInput) =>
    apiRequest<Supplier>(`/purchasing/suppliers/${id}`, { method: 'PUT', body: data }),

  deleteSupplier: (id: string) =>
    apiRequest<Supplier>(`/purchasing/suppliers/${id}`, { method: 'DELETE' }),

  getSupplierLedger: (
    id: string,
    query: {
      type?: 'INVOICE' | 'PAYMENT' | 'RETURN' | 'ADJUSTMENT';
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<SupplierLedgerEntry[]>(`/purchasing/suppliers/${id}/ledger`, { query }),

  getPayables: () => apiRequest<PayablesReport>('/purchasing/payables'),

  listInvoices: (
    query: {
      supplierId?: string;
      branchId?: string;
      status?: 'PENDING' | 'RECEIVED' | 'CANCELLED';
      search?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<PurchaseInvoice[]>('/purchasing/invoices', { query }),

  getInvoice: (id: string) => apiRequest<PurchaseInvoice>(`/purchasing/invoices/${id}`),

  createInvoice: (data: CreatePurchaseInvoiceInput) =>
    apiRequest<PurchaseInvoice>('/purchasing/invoices', { method: 'POST', body: data }),

  listPayments: (
    query: {
      supplierId?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<SupplierPayment[]>('/purchasing/payments', { query }),

  createPayment: (data: CreateSupplierPaymentInput) =>
    apiRequest<SupplierPayment>('/purchasing/payments', { method: 'POST', body: data }),

  listReturns: (
    query: {
      supplierId?: string;
      branchId?: string;
      purchaseInvoiceId?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<PurchaseReturn[]>('/purchasing/returns', { query }),

  getReturn: (id: string) => apiRequest<PurchaseReturn>(`/purchasing/returns/${id}`),

  createReturn: (data: CreatePurchaseReturnInput) =>
    apiRequest<PurchaseReturn>('/purchasing/returns', { method: 'POST', body: data }),
};

export const salesApi = {
  checkout: (data: CreateSaleInput, idempotencyKey?: string) =>
    apiRequest<SaleDetail>('/sales', {
      method: 'POST',
      body: { ...data, idempotencyKey: idempotencyKey ?? data.idempotencyKey },
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    }),

  listSales: (
    query: {
      branchId?: string;
      customerId?: string;
      cashierId?: string;
      status?: 'COMPLETED' | 'VOIDED' | 'PARTIAL_RETURNED' | 'RETURNED';
      search?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<SaleListItem[]>('/sales', { query }),

  getSale: (id: string) => apiRequest<SaleDetail>(`/sales/${id}`),

  getReceiptHtml: (id: string) => apiRequest<string>(`/sales/${id}/receipt`),

  downloadInvoicePdf: (id: string) => apiDownloadBlob(`/sales/${id}/pdf`),

  createReturn: (id: string, data: CreateSaleReturnInput) =>
    apiRequest<SaleReturnDetail>(`/sales/${id}/returns`, { method: 'POST', body: data }),

  voidSale: (id: string, data: VoidSaleInput) =>
    apiRequest<SaleDetail>(`/sales/${id}/void`, { method: 'POST', body: data }),

  listHeldCarts: (query: { branchId?: string; page?: number; limit?: number } = {}) =>
    apiRequestPaginated<HeldCart[]>('/sales/held-carts', { query }),

  createHeldCart: (data: CreateHeldCartInput) =>
    apiRequest<HeldCart>('/sales/held-carts', { method: 'POST', body: data }),

  resumeHeldCart: (id: string) =>
    apiRequest<HeldCart>(`/sales/held-carts/${id}/resume`, { method: 'POST' }),

  deleteHeldCart: (id: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/sales/held-carts/${id}`, { method: 'DELETE' }),

  getCurrentShift: (branchId?: string) =>
    apiRequest<ShiftSummary | null>('/sales/shifts/current', {
      query: branchId ? { branchId } : undefined,
    }),

  listShifts: (
    query: {
      branchId?: string;
      status?: 'OPEN' | 'CLOSED';
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<ShiftSummary[]>('/sales/shifts', { query }),

  openShift: (data: OpenShiftInput) =>
    apiRequest<ShiftSummary>('/sales/shifts/open', { method: 'POST', body: data }),

  recordShiftCashMovement: (shiftId: string, data: ShiftCashMovementInput) =>
    apiRequest<ShiftCashMovement>(`/sales/shifts/${shiftId}/cash-movements`, {
      method: 'POST',
      body: data,
    }),

  closeShift: (shiftId: string, data: CloseShiftInput) =>
    apiRequest<{ shift: ShiftSummary; zReport: ShiftZReport }>(`/sales/shifts/${shiftId}/close`, {
      method: 'POST',
      body: data,
    }),

  getShiftZReport: (shiftId: string) =>
    apiRequest<ShiftZReport>(`/sales/shifts/${shiftId}/z-report`),

  createDigitalReceiptLink: (id: string, expiresInDays = 30) =>
    apiRequest<import('./types').DigitalReceiptLinkRecord>(`/sales/${id}/receipt-link`, {
      method: 'POST',
      body: { expiresInDays },
    }),

  listDigitalReceiptLinks: (id: string) =>
    apiRequest<import('./types').DigitalReceiptLinkRecord[]>(`/sales/${id}/receipt-links`),

  revokeDigitalReceiptLink: (saleId: string, linkId: string) =>
    apiRequest<{ revoked: boolean; id: string }>(
      `/sales/${saleId}/receipt-links/${linkId}/revoke`,
      { method: 'POST' },
    ),

  sendDigitalReceipt: (
    saleId: string,
    data: { channel: 'SMS' | 'WHATSAPP'; recipientPhone?: string; expiresInDays?: number },
  ) =>
    apiRequest<import('./types').MessageDispatchResult>(`/sales/${saleId}/send-receipt`, {
      method: 'POST',
      body: data,
    }),
};

export const accountsApi = {
  listMoneyAccounts: (
    query: { type?: MoneyAccountType; branchId?: string; isActive?: boolean } = {},
  ) => apiRequest<MoneyAccountsListResponse>('/accounts/money-accounts', { query }),

  getMoneyAccount: (id: string) => apiRequest<MoneyAccount>(`/accounts/money-accounts/${id}`),

  createMoneyAccount: (data: CreateMoneyAccountInput) =>
    apiRequest<MoneyAccount>('/accounts/money-accounts', { method: 'POST', body: data }),

  updateMoneyAccount: (id: string, data: UpdateMoneyAccountInput) =>
    apiRequest<MoneyAccount>(`/accounts/money-accounts/${id}`, { method: 'PATCH', body: data }),

  listAccountTransactions: (
    id: string,
    query: {
      type?: AccountTransactionType;
      direction?: AccountTransactionDirection;
      branchId?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequestPaginated<AccountTransaction[]>(`/accounts/money-accounts/${id}/transactions`, {
      query,
    }),

  recordManualTransaction: (id: string, data: CreateAccountTransactionInput) =>
    apiRequest<AccountTransaction>(`/accounts/money-accounts/${id}/transactions`, {
      method: 'POST',
      body: data,
    }),

  transferBetweenAccounts: (data: TransferMoneyAccountsInput) =>
    apiRequest<{
      transferId: string;
      outTransaction: AccountTransaction;
      inTransaction: AccountTransaction;
    }>('/accounts/money-accounts/transfer', { method: 'POST', body: data }),

  listExpenseCategories: (query: { search?: string; isActive?: boolean } = {}) =>
    apiRequest<ExpenseCategory[]>('/accounts/expense-categories', { query }),

  createExpenseCategory: (data: CreateExpenseCategoryInput) =>
    apiRequest<ExpenseCategory>('/accounts/expense-categories', { method: 'POST', body: data }),

  updateExpenseCategory: (id: string, data: UpdateExpenseCategoryInput) =>
    apiRequest<ExpenseCategory>(`/accounts/expense-categories/${id}`, {
      method: 'PATCH',
      body: data,
    }),

  deleteExpenseCategory: (id: string) =>
    apiRequest<ExpenseCategory | { deleted: boolean; id: string }>(
      `/accounts/expense-categories/${id}`,
      { method: 'DELETE' },
    ),

  listExpenses: (
    query: {
      categoryId?: string;
      moneyAccountId?: string;
      branchId?: string;
      status?: ExpenseStatus;
      search?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequestPaginated<Expense[]>('/accounts/expenses', { query }) as Promise<{
      data: Expense[];
      meta?: PaginationMeta & { postedTotalPaisa?: number };
    }>,

  getExpense: (id: string) => apiRequest<Expense>(`/accounts/expenses/${id}`),

  createExpense: (data: CreateExpenseInput) =>
    apiRequest<Expense>('/accounts/expenses', { method: 'POST', body: data }),

  voidExpense: (id: string, data: VoidExpenseInput) =>
    apiRequest<Expense>(`/accounts/expenses/${id}/void`, { method: 'POST', body: data }),

  addExpenseAttachment: (id: string, data: UploadExpenseAttachmentInput) =>
    apiRequest<ExpenseAttachment>(`/accounts/expenses/${id}/attachments`, {
      method: 'POST',
      body: data,
    }),

  downloadExpenseAttachment: (id: string, attachmentId: string) =>
    apiDownloadBlob(`/accounts/expenses/${id}/attachments/${attachmentId}/download`),

  deleteExpenseAttachment: (id: string, attachmentId: string) =>
    apiRequest<{ deleted: boolean; id: string }>(
      `/accounts/expenses/${id}/attachments/${attachmentId}`,
      { method: 'DELETE' },
    ),

  getCashBook: (
    query: {
      accountId?: string;
      accountType?: MoneyAccountType;
      branchId?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequest<CashBookResponse>('/accounts/cash-book', { query }),

  getDayBook: (query: { date?: string; branchId?: string } = {}) =>
    apiRequest<DayBookResponse>('/accounts/day-book', { query }),

  getSimplePnl: (query: { branchId?: string; startDate?: string; endDate?: string } = {}) =>
    apiRequest<SimplePnlResponse>('/accounts/pnl', { query }),

  getReceivablesPayables: () =>
    apiRequest<ReceivablesPayablesSummary>('/accounts/receivables-payables'),
};

export const reportsApi = {
  getCatalog: () => apiRequest<ReportCatalogItem[]>('/reports/catalog'),

  getDashboard: (query: { branchId?: string; trendDays?: 7 | 30 } = {}) =>
    apiRequest<DashboardSummaryResponse>('/reports/dashboard', { query }),

  getSalesByDay: (query: { branchId?: string; startDate?: string; endDate?: string } = {}) =>
    apiRequest<SalesByDayResponse>('/reports/sales/by-day', { query }),

  getSalesByProduct: (
    query: {
      branchId?: string;
      categoryId?: string;
      startDate?: string;
      endDate?: string;
      sortBy?: 'revenue' | 'quantity' | 'profit';
      limit?: number;
    } = {},
  ) => apiRequest<SalesByProductResponse>('/reports/sales/by-product', { query }),

  getSalesByCategory: (query: { branchId?: string; startDate?: string; endDate?: string } = {}) =>
    apiRequest<SalesByCategoryResponse>('/reports/sales/by-category', { query }),

  getSalesByCashier: (
    query: { branchId?: string; cashierId?: string; startDate?: string; endDate?: string } = {},
  ) => apiRequest<SalesByCashierResponse>('/reports/sales/by-cashier', { query }),

  getSalesByBranch: (query: { startDate?: string; endDate?: string } = {}) =>
    apiRequest<SalesByBranchResponse>('/reports/sales/by-branch', { query }),

  getProfitByProduct: (
    query: {
      branchId?: string;
      categoryId?: string;
      startDate?: string;
      endDate?: string;
      sortBy?: 'revenue' | 'quantity' | 'profit';
      limit?: number;
    } = {},
  ) => apiRequest<SalesByProductResponse>('/reports/profit/by-product', { query }),

  getStockValuation: (
    query: { branchId?: string; categoryId?: string; includeZero?: boolean } = {},
  ) => apiRequest<StockValuationResponse>('/reports/inventory/stock-valuation', { query }),

  getDeadStock: (query: { branchId?: string; days?: number } = {}) =>
    apiRequest<DeadStockResponse>('/reports/inventory/dead-stock', { query }),

  getLowStock: (query: { branchId?: string } = {}) =>
    apiRequest<LowStockReportResponse>('/reports/inventory/low-stock', { query }),

  getVatSummary: (query: { branchId?: string; startDate?: string; endDate?: string } = {}) =>
    apiRequest<VatSummaryResponse>('/reports/tax/vat-summary', { query }),

  getDuesAging: () => apiRequest<ShopAgingReport>('/reports/customers/dues-aging'),

  getSupplierPayables: () =>
    apiRequest<SupplierPayablesReportResponse>('/reports/suppliers/payables'),

  getShifts: (
    query: {
      branchId?: string;
      cashierId?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<ShiftReportItem[]>('/reports/shifts', { query }),

  getPromotionPerformance: (query: { branchId?: string; startDate?: string; endDate?: string } = {}) =>
    apiRequest<PromotionPerformanceResponse>('/reports/promotions/performance', { query }),

  getProductionYieldVariance: (
    query: {
      branchId?: string;
      recipeId?: string;
      finishedProductId?: string;
      startDate?: string;
      endDate?: string;
    } = {},
  ) => apiRequest<ProductionYieldVarianceResponse>('/reports/production/yield-variance', { query }),

  getPayrollSummary: (query: { year?: number; month?: number; branchId?: string } = {}) =>
    apiRequest<PayrollSummaryReportResponse>('/reports/hr/payroll-summary', { query }),

  getSatisfaction: (query: { branchId?: string; startDate?: string; endDate?: string } = {}) =>
    apiRequest<import('./types').SatisfactionReportResponse>('/reports/satisfaction', { query }),

  createExport: (data: CreateReportExportInput) =>
    apiRequest<ReportExportRecord>('/reports/exports', { method: 'POST', body: data }),

  listExports: (
    query: {
      reportType?: ReportType;
      status?: ReportExportStatus;
      format?: ReportExportFormat;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<ReportExportRecord[]>('/reports/exports', { query }),

  getExport: (id: string) => apiRequest<ReportExportRecord>(`/reports/exports/${id}`),

  downloadExport: (id: string) => apiDownloadBlob(`/reports/exports/${id}/download`),
};

export const platformApi = {
  listAuditLogs: (
    query: {
      userId?: string;
      action?: string;
      entityType?: string;
      entityId?: string;
      search?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequest<{ items: AuditLogItem[]; meta: PaginationMeta }>('/platform/audit-logs', { query }),

  exportAuditLogs: (
    query: {
      format: 'csv' | 'json';
      action?: string;
      entityType?: string;
      startDate?: string;
      endDate?: string;
      search?: string;
    },
  ) => apiDownloadBlob('/platform/audit-logs/export', { query }),

  getSubscription: () => apiRequest<SubscriptionSummary>('/platform/subscription'),

  downloadBackupZip: () => apiDownloadBlob('/platform/backup'),

  downloadDataExportZip: () => apiDownloadBlob('/platform/data-export'),

  getRetentionSettings: () =>
    apiRequest<import('./types').RetentionSettingsResponse>('/platform/retention'),

  updateRetentionSettings: (data: {
    auditLogRetentionDays?: number;
    notificationLogRetentionDays?: number;
    sessionRetentionDays?: number;
    inactiveCustomerRetentionDays?: number | null;
  }) =>
    apiRequest<import('./types').RetentionSettingsResponse>('/platform/retention', {
      method: 'PATCH',
      body: data,
    }),

  runRetentionCleanup: () =>
    apiRequest<{ executedAt: string; deletedCounts: Record<string, number> }>(
      '/platform/retention/run',
      { method: 'POST' },
    ),

  listDeletionRequests: () =>
    apiRequest<import('./types').TenantDeletionRequestRecord[]>('/platform/deletion-requests'),

  createDeletionRequest: (data: {
    reason: string;
    confirmationPhrase: string;
    gracePeriodDays?: number;
    totpCode?: string;
  }) =>
    apiRequest<import('./types').TenantDeletionRequestRecord>('/platform/deletion-requests', {
      method: 'POST',
      body: data,
    }),

  cancelDeletionRequest: (id: string, reason?: string) =>
    apiRequest<import('./types').TenantDeletionRequestRecord>(
      `/platform/deletion-requests/${id}/cancel`,
      { method: 'POST', body: { reason } },
    ),
};

export const approvalsApi = {
  listRules: () => apiRequest<import('./types').ApprovalRuleRecord[]>('/approvals/rules'),

  createRule: (data: {
    name: string;
    actionType: import('@dokandesk/shared').ApprovalActionType;
    isEnabled?: boolean;
    thresholdValue: number;
    thresholdOperator?: import('@dokandesk/shared').ApprovalThresholdOperator;
    approverRoles?: Role[];
    description?: string;
  }) =>
    apiRequest<import('./types').ApprovalRuleRecord>('/approvals/rules', {
      method: 'POST',
      body: data,
    }),

  updateRule: (
    id: string,
    data: {
      name?: string;
      isEnabled?: boolean;
      thresholdValue?: number;
      thresholdOperator?: import('@dokandesk/shared').ApprovalThresholdOperator;
      approverRoles?: Role[];
      description?: string | null;
    },
  ) =>
    apiRequest<import('./types').ApprovalRuleRecord>(`/approvals/rules/${id}`, {
      method: 'PATCH',
      body: data,
    }),

  deleteRule: (id: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/approvals/rules/${id}`, {
      method: 'DELETE',
    }),

  listRequests: (
    query: {
      status?: import('@dokandesk/shared').ApprovalRequestStatus;
      actionType?: import('@dokandesk/shared').ApprovalActionType;
      mine?: boolean;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequest<{ items: import('./types').ApprovalRequestRecord[]; meta: PaginationMeta }>(
      '/approvals/requests',
      { query },
    ),

  approveRequest: (id: string, note?: string) =>
    apiRequest<{
      request: import('./types').ApprovalRequestRecord;
      alreadyProcessed: boolean;
      executed: boolean;
    }>(`/approvals/requests/${id}/approve`, { method: 'POST', body: { note } }),

  rejectRequest: (id: string, note?: string) =>
    apiRequest<import('./types').ApprovalRequestRecord>(`/approvals/requests/${id}/reject`, {
      method: 'POST',
      body: { note },
    }),

  cancelRequest: (id: string) =>
    apiRequest<import('./types').ApprovalRequestRecord>(`/approvals/requests/${id}/cancel`, {
      method: 'POST',
    }),

  listNotifications: (unreadOnly = false) =>
    apiRequest<{
      items: import('./types').ApprovalNotificationRecord[];
      unreadCount: number;
    }>('/approvals/notifications', { query: unreadOnly ? { unreadOnly: true } : {} }),

  markNotificationRead: (id: string) =>
    apiRequest<{ id: string; isRead: boolean; readAt: string }>(
      `/approvals/notifications/${id}/read`,
      { method: 'POST' },
    ),

  markAllNotificationsRead: () =>
    apiRequest<{ updatedCount: number }>('/approvals/notifications/read-all', {
      method: 'POST',
    }),
};

export const jobsApi = {
  listReconciliations: (query: { page?: number; limit?: number } = {}) =>
    apiRequest<{ items: ReconciliationRunItem[]; meta: PaginationMeta }>('/jobs/reconciliations', {
      query,
    }),

  runJob: (data: TriggerJobInput) =>
    apiRequest<Record<string, unknown>>('/jobs/run', { method: 'POST', body: data }),
};

export const notificationsApi = {
  listProviders: () =>
    apiRequest<import('./types').MessagingProviderRecord[]>('/notifications/providers'),

  listLogs: (
    query: {
      channel?: NotificationChannel;
      type?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequest<{ items: NotificationLogItem[]; meta: PaginationMeta }>('/notifications/logs', {
      query,
    }),

  listOptOuts: (
    query: {
      channel?: 'SMS' | 'WHATSAPP';
      search?: string;
      activeOnly?: boolean;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequest<{ items: import('./types').MessagingOptOutRecord[]; meta: PaginationMeta }>(
      '/notifications/opt-outs',
      { query },
    ),

  recordOptOut: (data: {
    channel: 'SMS' | 'WHATSAPP';
    customerId?: string;
    phone?: string;
    reason?: string;
  }) =>
    apiRequest<import('./types').MessagingOptOutRecord>('/notifications/opt-outs', {
      method: 'POST',
      body: data,
    }),

  optIn: (optOutId: string) =>
    apiRequest<import('./types').MessagingOptOutRecord>(`/notifications/opt-outs/${optOutId}/opt-in`, {
      method: 'POST',
    }),
};

export const superAdminApi = {
  getOverview: () => apiRequest<SuperAdminOverview>('/super-admin/overview'),

  listTenants: (
    query: {
      search?: string;
      status?: 'ACTIVE' | 'SUSPENDED';
      planId?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequest<{ items: SuperAdminTenantItem[]; meta: PaginationMeta }>('/super-admin/tenants', {
      query,
    }),

  getTenant: (id: string) => apiRequest<SuperAdminTenantDetail>(`/super-admin/tenants/${id}`),

  updateTenantPlan: (id: string, planId: string) =>
    apiRequest<SuperAdminTenantItem>(`/super-admin/tenants/${id}/plan`, {
      method: 'PATCH',
      body: { planId },
    }),

  updateTenantStatus: (id: string, data: { status: 'ACTIVE' | 'SUSPENDED'; reason?: string }) =>
    apiRequest<SuperAdminTenantItem>(`/super-admin/tenants/${id}/status`, {
      method: 'PATCH',
      body: data,
    }),

  listPlans: () => apiRequest<PlanItem[]>('/super-admin/plans'),

  createPlan: (data: CreatePlanInput) =>
    apiRequest<PlanItem>('/super-admin/plans', { method: 'POST', body: data }),

  updatePlan: (id: string, data: UpdatePlanInput) =>
    apiRequest<PlanItem>(`/super-admin/plans/${id}`, { method: 'PATCH', body: data }),

  runPlatformJob: (data: { jobType: JobType; tenantId?: string; minDueDays?: number }) =>
    apiRequest<Record<string, unknown>>('/super-admin/jobs/run', { method: 'POST', body: data }),
};

export const b2bApi = {
  // Customer Groups
  listCustomerGroups: (query: { search?: string; isActive?: boolean; page?: number; limit?: number } = {}) =>
    apiRequestPaginated<CustomerGroup[]>('/b2b/customer-groups', { query }),

  createCustomerGroup: (data: Partial<CreateCustomerGroupInput> & { name: string; code: string }) =>
    apiRequest<CustomerGroup>('/b2b/customer-groups', { method: 'POST', body: data }),

  updateCustomerGroup: (id: string, data: UpdateCustomerGroupInput) =>
    apiRequest<CustomerGroup>(`/b2b/customer-groups/${id}`, { method: 'PATCH', body: data }),

  deleteCustomerGroup: (id: string) =>
    apiRequest<CustomerGroup>(`/b2b/customer-groups/${id}`, { method: 'DELETE' }),

  // Price Lists
  listPriceLists: (
    query: { customerGroupId?: string; isActive?: boolean; search?: string; page?: number; limit?: number } = {},
  ) => apiRequestPaginated<PriceList[]>('/b2b/price-lists', { query }),

  getPriceList: (id: string) => apiRequest<PriceList>(`/b2b/price-lists/${id}`),

  createPriceList: (data: Partial<CreatePriceListInput> & { name: string }) =>
    apiRequest<PriceList>('/b2b/price-lists', { method: 'POST', body: data }),

  updatePriceList: (id: string, data: UpdatePriceListInput) =>
    apiRequest<PriceList>(`/b2b/price-lists/${id}`, { method: 'PATCH', body: data }),

  upsertPriceListItems: (id: string, data: UpsertPriceListItemsInput) =>
    apiRequest<PriceList>(`/b2b/price-lists/${id}/items`, { method: 'PUT', body: data }),

  deletePriceList: (id: string) =>
    apiRequest<PriceList>(`/b2b/price-lists/${id}`, { method: 'DELETE' }),

  resolvePrices: (data: ResolvePricesInput) =>
    apiRequest<{ customerGroupId: string | null; items: ResolvedPriceItem[] }>(
      '/b2b/price-lists/resolve',
      { method: 'POST', body: data },
    ),

  // Quotations
  listQuotations: (
    query: { branchId?: string; customerId?: string; status?: string; search?: string; page?: number; limit?: number } = {},
  ) => apiRequestPaginated<Quotation[]>('/b2b/quotations', { query }),

  getQuotation: (id: string) => apiRequest<Quotation>(`/b2b/quotations/${id}`),

  createQuotation: (data: CreateQuotationInput) =>
    apiRequest<Quotation>('/b2b/quotations', { method: 'POST', body: data }),

  sendQuotation: (id: string, data: { sendEmail?: boolean; recipientEmail?: string } = {}) =>
    apiRequest<Quotation>(`/b2b/quotations/${id}/send`, { method: 'POST', body: data }),

  expireQuotation: (id: string) =>
    apiRequest<Quotation>(`/b2b/quotations/${id}/expire`, { method: 'POST' }),

  cancelQuotation: (id: string) =>
    apiRequest<Quotation>(`/b2b/quotations/${id}/cancel`, { method: 'POST' }),

  convertQuotation: (
    id: string,
    data: { expectedDeliveryDate?: string; creditTermsDays?: number; notes?: string } = {},
  ) => apiRequest<SalesOrder>(`/b2b/quotations/${id}/convert`, { method: 'POST', body: data }),

  downloadQuotationPdf: (id: string) => apiDownloadBlob(`/b2b/quotations/${id}/pdf`),

  getPublicQuotation: (token: string) =>
    apiRequest<PublicQuotation>(`/b2b/public/quotations/${token}`),

  // Sales Orders
  listSalesOrders: (
    query: { branchId?: string; customerId?: string; status?: string; search?: string; page?: number; limit?: number } = {},
  ) => apiRequestPaginated<SalesOrder[]>('/b2b/orders', { query }),

  getSalesOrder: (id: string) => apiRequest<SalesOrder>(`/b2b/orders/${id}`),

  createSalesOrder: (data: CreateSalesOrderInput) =>
    apiRequest<SalesOrder>('/b2b/orders', { method: 'POST', body: data }),

  confirmSalesOrder: (id: string) =>
    apiRequest<SalesOrder>(`/b2b/orders/${id}/confirm`, { method: 'POST' }),

  cancelSalesOrder: (id: string, reason: string) =>
    apiRequest<SalesOrder>(`/b2b/orders/${id}/cancel`, { method: 'POST', body: { reason } }),

  downloadSalesOrderPdf: (id: string) => apiDownloadBlob(`/b2b/orders/${id}/pdf`),

  // Delivery Challans & Invoicing
  listDeliveryChallans: (
    query: {
      branchId?: string;
      customerId?: string;
      salesOrderId?: string;
      status?: string;
      search?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<DeliveryChallan[]>('/b2b/challans', { query }),

  getDeliveryChallan: (id: string) => apiRequest<DeliveryChallan>(`/b2b/challans/${id}`),

  createDeliveryChallan: (salesOrderId: string, data: CreateDeliveryChallanInput) =>
    apiRequest<DeliveryChallan>(`/b2b/orders/${salesOrderId}/challans`, {
      method: 'POST',
      body: data,
    }),

  downloadDeliveryChallanPdf: (id: string) => apiDownloadBlob(`/b2b/challans/${id}/pdf`),

  createInvoiceFromChallans: (data: CreateInvoiceFromChallansInput) =>
    apiRequest<SaleDetail>('/b2b/invoices/from-challans', { method: 'POST', body: data }),
};

export const promotionsApi = {
  listPromotions: (
    query: {
      search?: string;
      type?: 'PERCENTAGE_OFF' | 'AMOUNT_OFF' | 'BUY_X_GET_Y';
      scope?: 'CART' | 'PRODUCT' | 'CATEGORY' | 'BRAND';
      isActive?: boolean;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<PromotionRecord[]>('/promotions', { query }),

  getPromotion: (id: string) => apiRequest<PromotionRecord>(`/promotions/${id}`),

  createPromotion: (data: Record<string, unknown>) =>
    apiRequest<PromotionRecord>('/promotions', { method: 'POST', body: data }),

  updatePromotion: (id: string, data: Record<string, unknown>) =>
    apiRequest<PromotionRecord>(`/promotions/${id}`, { method: 'PATCH', body: data }),

  deletePromotion: (id: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/promotions/${id}`, { method: 'DELETE' }),

  previewPromotions: (data: {
    customerId?: string | null;
    items: Array<{ productId: string; variantId?: string | null; quantity: number }>;
  }) => apiRequest<PromotionPreviewResponse>('/promotions/preview', { method: 'POST', body: data }),

  listBundles: (query: { search?: string; isActive?: boolean; page?: number; limit?: number } = {}) =>
    apiRequestPaginated<ProductBundleRecord[]>('/bundles', { query }),

  getBundle: (id: string) => apiRequest<ProductBundleRecord>(`/bundles/${id}`),

  getBundleAvailability: (branchId: string) =>
    apiRequest<BundleAvailabilityItem[]>('/bundles/availability', { query: { branchId } }),

  createBundle: (data: Record<string, unknown>) =>
    apiRequest<ProductBundleRecord>('/bundles', { method: 'POST', body: data }),

  updateBundle: (id: string, data: Record<string, unknown>) =>
    apiRequest<ProductBundleRecord>(`/bundles/${id}`, { method: 'PATCH', body: data }),

  deleteBundle: (id: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/bundles/${id}`, { method: 'DELETE' }),
};

export const warrantyApi = {
  lookup: (query: { serial?: string; phone?: string; q?: string; page?: number; limit?: number } = {}) =>
    apiRequest<{ items: ProductSerialRecord[]; meta: PaginationMeta }>('/warranty/lookup', {
      query,
    }),

  getSerialTimeline: (serialNumber: string) =>
    apiRequest<ProductSerialRecord>(
      `/warranty/serials/${encodeURIComponent(serialNumber)}/timeline`,
    ),

  listClaims: (
    query: {
      branchId?: string;
      status?: WarrantyClaimStatus;
      search?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequest<{ items: WarrantyClaimRecord[]; meta: PaginationMeta }>('/warranty/claims', {
      query,
    }),

  getClaim: (id: string) => apiRequest<WarrantyClaimRecord>(`/warranty/claims/${id}`),

  createClaim: (data: {
    branchId: string;
    serialNumber: string;
    issueDescription: string;
    customerName?: string | null;
    customerPhone?: string | null;
  }) => apiRequest<WarrantyClaimRecord>('/warranty/claims', { method: 'POST', body: data }),

  diagnoseClaim: (
    id: string,
    data: {
      diagnosisNotes: string;
      repairCostPaisa?: number;
      partsCostPaisa?: number;
      customerChargePaisa?: number;
    },
  ) =>
    apiRequest<WarrantyClaimRecord>(`/warranty/claims/${id}/diagnose`, {
      method: 'POST',
      body: data,
    }),

  resolveClaim: (
    id: string,
    data: {
      resolutionType: 'REPAIRED' | 'REPLACED';
      resolutionNotes: string;
      replacementSerialNumber?: string | null;
      repairCostPaisa?: number;
      partsCostPaisa?: number;
      customerChargePaisa?: number;
    },
  ) =>
    apiRequest<WarrantyClaimRecord>(`/warranty/claims/${id}/resolve`, {
      method: 'POST',
      body: data,
    }),

  deliverClaim: (
    id: string,
    data: { resolutionNotes?: string; customerChargePaisa?: number } = {},
  ) =>
    apiRequest<WarrantyClaimRecord>(`/warranty/claims/${id}/deliver`, {
      method: 'POST',
      body: data,
    }),

  rejectClaim: (id: string, data: { resolutionNotes: string }) =>
    apiRequest<WarrantyClaimRecord>(`/warranty/claims/${id}/reject`, {
      method: 'POST',
      body: data,
    }),
};

export const productionApi = {
  listRecipes: (
    query: { search?: string; finishedProductId?: string; isActive?: boolean; page?: number; limit?: number } = {},
  ) => apiRequest<{ items: RecipeRecord[]; meta: PaginationMeta }>('/production/recipes', { query }),

  getRecipe: (id: string) => apiRequest<RecipeRecord>(`/production/recipes/${id}`),

  createRecipe: (data: {
    finishedProductId: string;
    code?: string;
    name: string;
    description?: string;
    expectedYieldQty: number;
    defaultAdditionalCostPaisa?: number;
    isActive?: boolean;
    items: Array<{
      rawProductId: string;
      quantity: number;
      wastagePercent?: number;
      notes?: string;
    }>;
  }) => apiRequest<RecipeRecord>('/production/recipes', { method: 'POST', body: data }),

  updateRecipe: (
    id: string,
    data: {
      code?: string;
      name?: string;
      description?: string | null;
      expectedYieldQty?: number;
      defaultAdditionalCostPaisa?: number;
      isActive?: boolean;
      items?: Array<{
        rawProductId: string;
        quantity: number;
        wastagePercent?: number;
        notes?: string;
      }>;
    },
  ) => apiRequest<RecipeRecord>(`/production/recipes/${id}`, { method: 'PATCH', body: data }),

  deleteRecipe: (id: string) =>
    apiRequest<{ deleted: boolean; deactivated: boolean }>(`/production/recipes/${id}`, {
      method: 'DELETE',
    }),

  listOrders: (
    query: {
      branchId?: string;
      recipeId?: string;
      finishedProductId?: string;
      status?: ProductionOrderStatus;
      search?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequest<{ items: ProductionOrderRecord[]; meta: PaginationMeta }>('/production/orders', {
      query,
    }),

  getOrder: (id: string) => apiRequest<ProductionOrderRecord>(`/production/orders/${id}`),

  createOrder: (data: {
    branchId: string;
    recipeId: string;
    plannedOutputQty?: number;
    additionalCostPaisa?: number;
    notes?: string;
  }) => apiRequest<ProductionOrderRecord>('/production/orders', { method: 'POST', body: data }),

  startOrder: (id: string) =>
    apiRequest<ProductionOrderRecord>(`/production/orders/${id}/start`, { method: 'POST' }),

  completeOrder: (
    id: string,
    data: {
      actualOutputQty: number;
      wastageOutputQty?: number;
      additionalCostPaisa?: number;
      materialConsumptions?: Array<{
        rawProductId: string;
        consumedQty: number;
        wastageQty?: number;
      }>;
      wastageEntries?: Array<{
        wastageType: WastageType;
        productId: string;
        quantity: number;
        reason?: WastageReason;
        notes?: string;
      }>;
      notes?: string;
    },
  ) =>
    apiRequest<ProductionOrderRecord>(`/production/orders/${id}/complete`, {
      method: 'POST',
      body: data,
    }),

  cancelOrder: (id: string, data: { reason?: string } = {}) =>
    apiRequest<ProductionOrderRecord>(`/production/orders/${id}/cancel`, {
      method: 'POST',
      body: data,
    }),

  listWastage: (
    query: {
      branchId?: string;
      productionOrderId?: string;
      productId?: string;
      wastageType?: WastageType;
      reason?: WastageReason;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequest<{ items: WastageLogRecord[]; meta: PaginationMeta }>('/production/wastage', {
      query,
    }),

  recordWastage: (data: {
    branchId: string;
    productionOrderId?: string;
    wastageType: WastageType;
    productId: string;
    quantity: number;
    reason?: WastageReason;
    notes?: string;
    deductStock?: boolean;
  }) => apiRequest<WastageLogRecord>('/production/wastage', { method: 'POST', body: data }),

  getYieldVariance: (
    query: { branchId?: string; recipeId?: string; startDate?: string; endDate?: string } = {},
  ) => apiRequest<ProductionYieldVarianceResponse>('/production/reports/yield-variance', { query }),
};

export const hrApi = {
  listEmployees: (
    query: { branchId?: string; status?: EmploymentStatus; search?: string; page?: number; limit?: number } = {},
  ) => apiRequest<{ items: EmployeeRecord[]; meta: PaginationMeta }>('/hr/employees', { query }),

  getEmployee: (id: string) => apiRequest<EmployeeRecord>(`/hr/employees/${id}`),

  createEmployee: (data: {
    branchId?: string | null;
    userId?: string | null;
    employeeCode?: string;
    name: string;
    phone?: string | null;
    email?: string | null;
    designation: string;
    department?: string | null;
    status?: EmploymentStatus;
    joinedAt?: string;
    kioskPin?: string;
    notes?: string | null;
    salaryStructure?: {
      baseSalaryPaisa: number;
      houseRentPaisa?: number;
      transportAllowancePaisa?: number;
      medicalAllowancePaisa?: number;
      otherAllowancePaisa?: number;
      taxDeductionPaisa?: number;
      otherDeductionPaisa?: number;
      overtimeHourlyRatePaisa?: number;
    };
  }) => apiRequest<EmployeeRecord>('/hr/employees', { method: 'POST', body: data }),

  updateEmployee: (
    id: string,
    data: {
      branchId?: string | null;
      userId?: string | null;
      name?: string;
      phone?: string | null;
      email?: string | null;
      designation?: string;
      department?: string | null;
      status?: EmploymentStatus;
      kioskPin?: string | null;
      notes?: string | null;
    },
  ) => apiRequest<EmployeeRecord>(`/hr/employees/${id}`, { method: 'PATCH', body: data }),

  setSalaryStructure: (
    employeeId: string,
    data: {
      baseSalaryPaisa: number;
      houseRentPaisa?: number;
      transportAllowancePaisa?: number;
      medicalAllowancePaisa?: number;
      otherAllowancePaisa?: number;
      taxDeductionPaisa?: number;
      otherDeductionPaisa?: number;
      overtimeHourlyRatePaisa?: number;
    },
  ) =>
    apiRequest<SalaryStructureRecord>(`/hr/employees/${employeeId}/salary-structure`, {
      method: 'POST',
      body: data,
    }),

  listAttendance: (
    query: {
      branchId?: string;
      employeeId?: string;
      status?: AttendanceStatus;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequest<{ items: AttendanceRecordItem[]; meta: PaginationMeta }>('/hr/attendance', { query }),

  recordAttendance: (data: {
    employeeId: string;
    branchId: string;
    attendanceDate: string;
    status: AttendanceStatus;
    overtimeMinutes?: number;
    notes?: string | null;
  }) => apiRequest<AttendanceRecordItem>('/hr/attendance', { method: 'POST', body: data }),

  kioskCheckIn: (data: {
    branchId: string;
    employeeCode: string;
    kioskPin: string;
    action: 'CHECK_IN' | 'CHECK_OUT';
    notes?: string;
  }) => apiRequest<AttendanceRecordItem>('/hr/attendance/kiosk', { method: 'POST', body: data }),

  listLeaves: (
    query: { employeeId?: string; status?: LeaveStatus; leaveType?: LeaveType; page?: number; limit?: number } = {},
  ) => apiRequest<{ items: LeaveRecordItem[]; meta: PaginationMeta }>('/hr/leaves', { query }),

  createLeave: (data: {
    employeeId: string;
    leaveType: LeaveType;
    startDate: string;
    endDate: string;
    isPaid?: boolean;
    reason?: string;
  }) => apiRequest<LeaveRecordItem>('/hr/leaves', { method: 'POST', body: data }),

  decideLeave: (id: string, data: { decision: 'APPROVED' | 'REJECTED'; notes?: string }) =>
    apiRequest<LeaveRecordItem>(`/hr/leaves/${id}/decide`, { method: 'POST', body: data }),

  listAdvances: (query: { employeeId?: string; status?: AdvanceStatus; page?: number; limit?: number } = {}) =>
    apiRequest<{ items: SalaryAdvanceRecord[]; meta: PaginationMeta }>('/hr/advances', { query }),

  createAdvance: (data: {
    employeeId: string;
    branchId?: string | null;
    moneyAccountId?: string | null;
    amountPaisa: number;
    monthlyDeductionPaisa?: number | null;
    reason?: string;
    notes?: string;
  }) => apiRequest<SalaryAdvanceRecord>('/hr/advances', { method: 'POST', body: data }),

  listCommissionRules: () => apiRequest<CommissionRuleRecord[]>('/hr/commission-rules'),

  createCommissionRule: (data: {
    name: string;
    employeeId?: string | null;
    basis: CommissionBasis;
    ratePercent: number;
    minThresholdPaisa?: number;
    maxCapPaisa?: number | null;
    applyOnExcessOnly?: boolean;
    isActive?: boolean;
  }) => apiRequest<CommissionRuleRecord>('/hr/commission-rules', { method: 'POST', body: data }),

  updateCommissionRule: (
    id: string,
    data: { isActive?: boolean; ratePercent?: number; name?: string },
  ) => apiRequest<CommissionRuleRecord>(`/hr/commission-rules/${id}`, { method: 'PATCH', body: data }),

  deleteCommissionRule: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/hr/commission-rules/${id}`, { method: 'DELETE' }),

  listPayrollRuns: (
    query: { year?: number; month?: number; branchId?: string; status?: PayrollRunStatus; page?: number; limit?: number } = {},
  ) =>
    apiRequest<{ items: PayrollRunRecord[]; meta: PaginationMeta }>('/hr/payroll-runs', { query }),

  getPayrollRun: (id: string) => apiRequest<PayrollRunRecord>(`/hr/payroll-runs/${id}`),

  createPayrollRun: (data: {
    year: number;
    month: number;
    branchId?: string | null;
    notes?: string;
  }) => apiRequest<PayrollRunRecord>('/hr/payroll-runs', { method: 'POST', body: data }),

  updatePayslipAdjustment: (
    id: string,
    data: { bonusPaisa?: number; otherDeductionsPaisa?: number; notes?: string | null },
  ) => apiRequest<PayrollRunRecord>(`/hr/payslips/${id}`, { method: 'PATCH', body: data }),

  reviewPayrollRun: (id: string) =>
    apiRequest<PayrollRunRecord>(`/hr/payroll-runs/${id}/review`, { method: 'POST' }),

  approvePayrollRun: (id: string) =>
    apiRequest<PayrollRunRecord>(`/hr/payroll-runs/${id}/approve`, { method: 'POST' }),

  payPayrollRun: (
    id: string,
    data: { moneyAccountId: string; expenseCategoryId?: string; notes?: string },
  ) => apiRequest<PayrollRunRecord>(`/hr/payroll-runs/${id}/pay`, { method: 'POST', body: data }),

  cancelPayrollRun: (id: string) =>
    apiRequest<PayrollRunRecord>(`/hr/payroll-runs/${id}/cancel`, { method: 'POST' }),

  getPayslip: (id: string) => apiRequest<PayslipRecord>(`/hr/payslips/${id}`),

  downloadPayslipPdf: (id: string) => apiDownloadBlob(`/hr/payslips/${id}/pdf`),

  getPayrollSummary: (query: { year?: number; month?: number; branchId?: string } = {}) =>
    apiRequest<PayrollSummaryReportResponse>('/hr/reports/payroll-summary', { query }),
};

export const accountingApi = {
  listChartOfAccounts: (query: { type?: string; isActive?: boolean; search?: string } = {}) =>
    apiRequest<ChartOfAccountRecord[]>('/accounting/chart-of-accounts', { query }),

  createChartAccount: (data: {
    code: string;
    name: string;
    type: string;
    normalBalance?: string;
    parentId?: string | null;
    description?: string | null;
  }) => apiRequest<ChartOfAccountRecord>('/accounting/chart-of-accounts', { method: 'POST', body: data }),

  updateChartAccount: (
    id: string,
    data: { name?: string; parentId?: string | null; description?: string | null; isActive?: boolean },
  ) => apiRequest<ChartOfAccountRecord>(`/accounting/chart-of-accounts/${id}`, { method: 'PATCH', body: data }),

  listJournalEntries: (
    query: {
      status?: string;
      source?: string;
      branchId?: string;
      accountId?: string;
      startDate?: string;
      endDate?: string;
      search?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<JournalEntryRecord[]>('/accounting/journal-entries', { query }),

  getJournalEntry: (id: string) =>
    apiRequest<JournalEntryRecord>(`/accounting/journal-entries/${id}`),

  createManualJournalEntry: (data: {
    entryDate?: string;
    branchId?: string | null;
    description: string;
    submitForApproval?: boolean;
    lines: Array<{ accountId: string; debitPaisa: number; creditPaisa: number; description?: string | null }>;
  }) => apiRequest<JournalEntryRecord>('/accounting/journal-entries', { method: 'POST', body: data }),

  submitJournalEntry: (id: string) =>
    apiRequest<JournalEntryRecord>(`/accounting/journal-entries/${id}/submit`, { method: 'POST' }),

  approveJournalEntry: (id: string) =>
    apiRequest<JournalEntryRecord>(`/accounting/journal-entries/${id}/approve`, { method: 'POST' }),

  rejectJournalEntry: (id: string, reason: string) =>
    apiRequest<JournalEntryRecord>(`/accounting/journal-entries/${id}/reject`, {
      method: 'POST',
      body: { reason },
    }),

  reverseJournalEntry: (id: string, data: { reversalDate?: string; reason: string }) =>
    apiRequest<JournalEntryRecord>(`/accounting/journal-entries/${id}/reverse`, {
      method: 'POST',
      body: data,
    }),

  listAccountingPeriods: () =>
    apiRequest<AccountingPeriodRecord[]>('/accounting/periods'),

  closeAccountingPeriod: (data: { year: number; month: number; notes?: string | null }) =>
    apiRequest<AccountingPeriodRecord>('/accounting/periods/close', { method: 'POST', body: data }),

  getTrialBalance: (query: { startDate?: string; asOfDate?: string; branchId?: string; includeZero?: boolean } = {}) =>
    apiRequest<TrialBalanceResponse>('/accounting/reports/trial-balance', { query }),

  getGeneralLedger: (
    query: { accountId?: string; branchId?: string; startDate?: string; endDate?: string; page?: number; limit?: number } = {},
  ) => apiRequest<GeneralLedgerResponse>('/accounting/reports/general-ledger', { query }),

  getProfitAndLoss: (query: { startDate?: string; endDate?: string; branchId?: string } = {}) =>
    apiRequest<DoubleEntryPnlResponse>('/accounting/reports/profit-and-loss', { query }),

  getBalanceSheet: (query: { asOfDate?: string; branchId?: string } = {}) =>
    apiRequest<BalanceSheetResponse>('/accounting/reports/balance-sheet', { query }),

  getCashFlowSummary: (query: { startDate?: string; endDate?: string; branchId?: string } = {}) =>
    apiRequest<CashFlowSummaryResponse>('/accounting/reports/cash-flow', { query }),

  listBankStatements: (moneyAccountId?: string) =>
    apiRequest<BankStatementRecord[]>('/accounting/bank-statements', {
      query: moneyAccountId ? { moneyAccountId } : {},
    }),

  getBankStatementDetail: (id: string) =>
    apiRequest<BankStatementDetailResponse>(`/accounting/bank-statements/${id}`),

  importBankStatement: (data: {
    moneyAccountId: string;
    statementName: string;
    fileName: string;
    openingBalancePaisa: number;
    csvContent: string;
  }) =>
    apiRequest<{ statement: BankStatementRecord; reconciliation: BankReconciliationRecord }>(
      '/accounting/bank-statements/import',
      { method: 'POST', body: data },
    ),

  autoMatchBankStatement: (id: string) =>
    apiRequest<BankStatementDetailResponse>(`/accounting/bank-statements/${id}/auto-match`, {
      method: 'POST',
    }),

  matchBankStatementLine: (
    statementId: string,
    lineId: string,
    data: { action: 'MATCH' | 'EXCLUDE'; accountTransactionId?: string; notes?: string },
  ) =>
    apiRequest<BankStatementLineRecord>(
      `/accounting/bank-statements/${statementId}/lines/${lineId}/match`,
      { method: 'POST', body: data },
    ),

  unmatchBankStatementLine: (statementId: string, lineId: string) =>
    apiRequest<BankStatementLineRecord>(
      `/accounting/bank-statements/${statementId}/lines/${lineId}/unmatch`,
      { method: 'POST' },
    ),

  recordBankAdjustment: (
    statementId: string,
    lineId: string,
    data: { chartAccountId: string; description: string; entryDate?: string },
  ) =>
    apiRequest<{ line: BankStatementLineRecord }>(
      `/accounting/bank-statements/${statementId}/lines/${lineId}/record-adjustment`,
      { method: 'POST', body: data },
    ),

  completeBankReconciliation: (statementId: string, notes?: string) =>
    apiRequest<BankReconciliationRecord>(
      `/accounting/bank-statements/${statementId}/reconcile`,
      { method: 'POST', body: { notes } },
    ),
};

export const commerceApi = {
  // Public Catalog & Order Tracking (unauthenticated)
  getPublicCatalog: (
    slug: string,
    query: { search?: string; categoryId?: string; page?: number; limit?: number } = {},
  ) =>
    apiRequest<import('./types').PublicCatalogResponse>(`/public/catalog/${slug}`, {
      query,
      skipAuth: true,
    }),

  submitPublicOrder: (
    slug: string,
    data: {
      branchId?: string | null;
      customerName: string;
      customerPhone: string;
      customerEmail?: string | null;
      deliveryAddress: string;
      deliveryArea?: string | null;
      notes?: string | null;
      items: Array<{ productId: string; variantId?: string | null; quantity: number }>;
      website?: string;
    },
  ) =>
    apiRequest<import('./types').PublicOrderSubmitted>(`/public/catalog/${slug}/orders`, {
      method: 'POST',
      body: data,
      skipAuth: true,
    }),

  getPublicOrderStatus: (token: string) =>
    apiRequest<import('./types').PublicOrderStatusResponse>(`/public/orders/${token}`, {
      skipAuth: true,
    }),

  // Online Orders Inbox
  listOrders: (
    query: {
      branchId?: string;
      status?: string;
      source?: string;
      isCod?: boolean;
      search?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequestPaginated<import('./types').OnlineOrderRecord[]>('/commerce/orders', { query }),

  getOrder: (id: string) =>
    apiRequest<import('./types').OnlineOrderRecord>(`/commerce/orders/${id}`),

  createOrder: (data: Record<string, unknown>) =>
    apiRequest<import('./types').OnlineOrderRecord>('/commerce/orders', {
      method: 'POST',
      body: data,
    }),

  updateOrder: (id: string, data: Record<string, unknown>) =>
    apiRequest<import('./types').OnlineOrderRecord>(`/commerce/orders/${id}`, {
      method: 'PATCH',
      body: data,
    }),

  confirmOrder: (id: string) =>
    apiRequest<import('./types').OnlineOrderRecord>(`/commerce/orders/${id}/confirm`, {
      method: 'POST',
    }),

  cancelOrder: (id: string, reason: string) =>
    apiRequest<import('./types').OnlineOrderRecord>(`/commerce/orders/${id}/cancel`, {
      method: 'POST',
      body: { reason },
    }),

  notifyOrder: (
    id: string,
    data: { channel: 'SMS' | 'WHATSAPP'; customMessage?: string },
  ) =>
    apiRequest<import('./types').MessageDispatchResult>(`/commerce/orders/${id}/notify`, {
      method: 'POST',
      body: data,
    }),

  convertOrderToInvoice: (
    id: string,
    data: {
      branchId?: string;
      payments?: Array<{ method: string; amountPaisa: number; referenceNumber?: string | null }>;
      notes?: string;
    } = {},
  ) =>
    apiRequest<import('./types').OnlineOrderRecord>(`/commerce/orders/${id}/convert-to-invoice`, {
      method: 'POST',
      body: data,
    }),

  // Courier Providers & Shipments
  listProviders: () =>
    apiRequest<import('./types').CourierProviderRecord[]>('/commerce/providers'),

  upsertProviderConfig: (data: {
    providerCode: string;
    displayName: string;
    isActive: boolean;
    defaultChargePaisa: number;
    webhookSecret?: string | null;
  }) =>
    apiRequest<import('./types').CourierProviderRecord>('/commerce/providers/config', {
      method: 'POST',
      body: data,
    }),

  listShipments: (
    query: {
      branchId?: string;
      providerCode?: string;
      status?: string;
      codStatus?: string;
      disputeStatus?: string;
      search?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequestPaginated<import('./types').ShipmentRecord[]>('/commerce/shipments', { query }),

  getShipment: (id: string) =>
    apiRequest<import('./types').ShipmentRecord>(`/commerce/shipments/${id}`),

  createShipment: (data: {
    onlineOrderId?: string | null;
    saleId?: string | null;
    branchId?: string | null;
    providerCode: string;
    codExpectedPaisa?: number;
    courierFeePaisa?: number;
    notes?: string | null;
  }) =>
    apiRequest<import('./types').ShipmentRecord>('/commerce/shipments', {
      method: 'POST',
      body: data,
    }),

  simulateWebhook: (
    shipmentId: string,
    data: { status: string; codCollectedPaisa?: number; notes?: string },
  ) =>
    apiRequest<import('./types').ShipmentRecord>(
      `/commerce/shipments/${shipmentId}/simulate-webhook`,
      {
        method: 'POST',
        body: data,
      },
    ),

  // COD Reconciliation & Disputes
  getCodReconciliation: (
    query: {
      branchId?: string;
      providerCode?: string;
      codStatus?: string;
      disputeStatus?: string;
      onlyMismatches?: boolean;
      search?: string;
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequest<import('./types').CodReconciliationResponse>('/commerce/cod/reconciliation', {
      query,
    }),

  listCodRemittances: (
    query: { providerCode?: string; branchId?: string; page?: number; limit?: number } = {},
  ) =>
    apiRequestPaginated<import('./types').CodRemittanceRecord[]>('/commerce/cod/remittances', {
      query,
    }),

  createCodRemittance: (data: {
    providerCode: string;
    moneyAccountId: string;
    branchId?: string | null;
    referenceNumber?: string | null;
    notes?: string | null;
    items: Array<{ shipmentId: string; remittedPaisa: number; courierFeePaisa: number }>;
  }) =>
    apiRequest<import('./types').CodRemittanceRecord>('/commerce/cod/remittances', {
      method: 'POST',
      body: data,
    }),

  openCodDispute: (
    shipmentId: string,
    data: { reason: string; expectedPaisa?: number; actualPaisa?: number },
  ) =>
    apiRequest<import('./types').ShipmentRecord>(`/commerce/shipments/${shipmentId}/dispute`, {
      method: 'POST',
      body: data,
    }),

  resolveCodDispute: (
    shipmentId: string,
    data: { resolution: string; adjustedCollectedPaisa?: number; markAsRemitted?: boolean },
  ) =>
    apiRequest<import('./types').ShipmentRecord>(
      `/commerce/shipments/${shipmentId}/dispute/resolve`,
      { method: 'POST', body: data },
    ),
};

export const customerPortalApi = {
  getPublicReceipt: (token: string) =>
    apiRequest<import('./types').PublicDigitalReceipt>(`/public/receipts/${token}`),

  submitReceiptFeedback: (token: string, data: { rating: number; comment?: string | null }) =>
    apiRequest<import('./types').ReceiptFeedbackRecord>(`/public/receipts/${token}/feedback`, {
      method: 'POST',
      body: data,
    }),

  getPublicStatement: (
    token: string,
    query: { startDate?: string; endDate?: string } = {},
  ) =>
    apiRequest<import('./types').PublicCustomerStatement>(`/public/statements/${token}`, {
      query,
    }),

  submitPublicPayDue: (
    token: string,
    data: {
      amountPaisa: number;
      paymentMethod: 'MOBILE_MONEY' | 'BANK' | 'CARD';
      providerName?: string;
      payerReference?: string;
      notes?: string;
      website?: string;
    },
  ) =>
    apiRequest<import('./types').PendingDueCollectionRecord>(
      `/public/statements/${token}/pay-due`,
      { method: 'POST', body: data },
    ),

  togglePublicOptOut: (
    token: string,
    data: { channel: 'SMS' | 'WHATSAPP'; optedOut: boolean; reason?: string },
  ) =>
    apiRequest<Record<string, unknown>>(`/public/statements/${token}/opt-out`, {
      method: 'POST',
      body: data,
    }),
};

export const integrationsApi = {
  listApiKeys: (query: { status?: 'ACTIVE' | 'REVOKED'; search?: string; page?: number; limit?: number } = {}) =>
    apiRequestPaginated<import('./types').ApiKeyRecord[]>('/integrations/api-keys', { query }),

  createApiKey: (data: {
    name: string;
    description?: string | null;
    scopes: string[];
    rateLimitPerMinute?: number;
    expiresAt?: string | null;
  }) =>
    apiRequest<import('./types').CreateApiKeyResponse>('/integrations/api-keys', {
      method: 'POST',
      body: data,
    }),

  rotateApiKey: (id: string, data: { name?: string; expiresAt?: string | null } = {}) =>
    apiRequest<import('./types').RotateApiKeyResponse>(`/integrations/api-keys/${id}/rotate`, {
      method: 'POST',
      body: data,
    }),

  revokeApiKey: (id: string) =>
    apiRequest<import('./types').ApiKeyRecord>(`/integrations/api-keys/${id}/revoke`, {
      method: 'POST',
    }),

  listWebhookEndpoints: () =>
    apiRequest<import('./types').WebhookEndpointRecord[]>('/integrations/webhooks/endpoints'),

  createWebhookEndpoint: (data: {
    name: string;
    url: string;
    events: string[];
    isActive?: boolean;
    maxRetries?: number;
    timeoutMs?: number;
  }) =>
    apiRequest<import('./types').CreateWebhookEndpointResponse>(
      '/integrations/webhooks/endpoints',
      { method: 'POST', body: data },
    ),

  updateWebhookEndpoint: (
    id: string,
    data: {
      name?: string;
      url?: string;
      events?: string[];
      isActive?: boolean;
      maxRetries?: number;
      timeoutMs?: number;
    },
  ) =>
    apiRequest<import('./types').WebhookEndpointRecord>(
      `/integrations/webhooks/endpoints/${id}`,
      { method: 'PATCH', body: data },
    ),

  rotateWebhookSecret: (id: string) =>
    apiRequest<import('./types').RotateWebhookSecretResponse>(
      `/integrations/webhooks/endpoints/${id}/rotate-secret`,
      { method: 'POST' },
    ),

  testWebhookEndpoint: (id: string) =>
    apiRequest<import('./types').WebhookDeliveryRecord>(
      `/integrations/webhooks/endpoints/${id}/test`,
      { method: 'POST' },
    ),

  deleteWebhookEndpoint: (id: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/integrations/webhooks/endpoints/${id}`, {
      method: 'DELETE',
    }),

  listWebhookDeliveries: (
    query: {
      endpointId?: string;
      eventType?: string;
      status?: 'PENDING' | 'RETRYING' | 'DELIVERED' | 'FAILED';
      page?: number;
      limit?: number;
    } = {},
  ) =>
    apiRequestPaginated<import('./types').WebhookDeliveryRecord[]>(
      '/integrations/webhooks/deliveries',
      { query },
    ),

  redeliverWebhook: (deliveryId: string) =>
    apiRequest<import('./types').WebhookDeliveryRecord>(
      `/integrations/webhooks/deliveries/${deliveryId}/redeliver`,
      { method: 'POST' },
    ),
};

export const insightsApi = {
  getAbc: (
    query: {
      branchId?: string;
      startDate?: string;
      endDate?: string;
      metric?: 'revenue' | 'profit' | 'quantity';
    } = {},
  ) => apiRequest<import('./types').AbcAnalysisResponse>('/insights/abc', { query }),

  getMargins: (
    query: {
      branchId?: string;
      categoryId?: string;
      startDate?: string;
      endDate?: string;
      minMarginPercent?: number;
      limit?: number;
    } = {},
  ) => apiRequest<import('./types').MarginAnalysisResponse>('/insights/margins', { query }),

  getStockAging: (
    query: {
      branchId?: string;
      categoryId?: string;
      bucket?: 'ACTIVE_0_30' | 'SLOW_31_60' | 'AGING_61_90' | 'DEAD_90_PLUS';
    } = {},
  ) => apiRequest<import('./types').StockAgingResponse>('/insights/stock-aging', { query }),

  getBasket: (
    query: {
      branchId?: string;
      startDate?: string;
      endDate?: string;
      minSupportCount?: number;
      minConfidence?: number;
      minLift?: number;
      limit?: number;
    } = {},
  ) => apiRequest<import('./types').BasketAnalysisResponse>('/insights/basket', { query }),

  getPosSuggestions: (query: { branchId?: string; productIds: string[]; limit?: number }) =>
    apiRequest<{ suggestions: import('./types').PosSuggestionItem[] }>('/insights/pos-suggestions', {
      query: {
        branchId: query.branchId,
        productIds: query.productIds.join(','),
        limit: query.limit ?? 4,
      },
    }),

  getForecast: (
    query: {
      branchId?: string;
      categoryId?: string;
      lookbackDays?: number;
      leadTimeDays?: number;
      safetyDays?: number;
      onlyReorderNeeded?: boolean;
      limit?: number;
    } = {},
  ) => apiRequest<import('./types').DemandForecastResponse>('/insights/forecast', { query }),

  getCashierAnomalies: (
    query: {
      branchId?: string;
      cashierId?: string;
      days?: number;
      businessStartHour?: number;
      businessEndHour?: number;
    } = {},
  ) => apiRequest<import('./types').CashierAnomaliesResponse>('/insights/anomalies', { query }),

  listAlertRules: () =>
    apiRequest<import('./types').InsightAlertRuleRecord[]>('/insights/alert-rules'),

  createAlertRule: (data: {
    name: string;
    signalType: string;
    severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    thresholdValue: number;
    thresholdUnit: 'PERCENT' | 'COUNT' | 'PAISA' | 'HOURS';
    lookbackDays?: number;
    businessStartHour?: number | null;
    businessEndHour?: number | null;
    notifyEmail?: boolean;
  }) =>
    apiRequest<import('./types').InsightAlertRuleRecord>('/insights/alert-rules', {
      method: 'POST',
      body: data,
    }),

  updateAlertRule: (
    id: string,
    data: {
      name?: string;
      isEnabled?: boolean;
      severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
      thresholdValue?: number;
      lookbackDays?: number;
      notifyEmail?: boolean;
    },
  ) =>
    apiRequest<import('./types').InsightAlertRuleRecord>(`/insights/alert-rules/${id}`, {
      method: 'PATCH',
      body: data,
    }),

  deleteAlertRule: (id: string) =>
    apiRequest<{ deleted: boolean; id: string }>(`/insights/alert-rules/${id}`, {
      method: 'DELETE',
    }),

  listAlerts: (
    query: {
      status?: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED';
      severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
      signalType?: string;
      page?: number;
      limit?: number;
    } = {},
  ) => apiRequestPaginated<import('./types').InsightAlertRecord[]>('/insights/alerts', { query }),

  evaluateAlerts: (data: { branchId?: string } = {}) =>
    apiRequest<{
      evaluatedRules: number;
      signalsDetected: number;
      newAlertsCreated: number;
      createdAlerts: import('./types').InsightAlertRecord[];
    }>('/insights/alerts/evaluate', { method: 'POST', body: data }),

  updateAlertStatus: (
    id: string,
    data: {
      status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED';
      resolutionNote?: string;
    },
  ) =>
    apiRequest<import('./types').InsightAlertRecord>(`/insights/alerts/${id}/status`, {
      method: 'PATCH',
      body: data,
    }),

  sendWeeklyDigest: (data: { branchId?: string } = {}) =>
    apiRequest<{
      jobType: string;
      tenantId: string;
      weekLabel: string;
      emailsSent: number;
      newAlertsCreated: number;
      summary: Record<string, number>;
    }>('/insights/digest/send', { method: 'POST', body: data }),
};
