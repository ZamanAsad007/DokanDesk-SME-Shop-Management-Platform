import { apiDownloadBlob, apiRequest, apiRequestPaginated } from './api-client';
import type {
  AuthResponse,
  AuthTokens,
  Branch,
  Brand,
  Category,
  CsvImportReport,
  Customer,
  CustomerAgingResponse,
  CustomerLedgerEntry,
  CustomerPayment,
  CustomerStatementData,
  HeldCart,
  MeResponse,
  PaginationMeta,
  PayablesReport,
  ProductDetail,
  ProductListItem,
  PurchaseInvoice,
  PurchaseReturn,
  SaleDetail,
  SaleListItem,
  SaleReturnDetail,
  ShiftCashMovement,
  ShiftSummary,
  ShiftZReport,
  ShopAgingReport,
  StaffUser,
  StockAdjustmentItem,
  StockLevelItem,
  StockMovementItem,
  StockMovementType,
  StockTransferItem,
  Supplier,
  SupplierLedgerEntry,
  SupplierPayment,
  TenantSettings,
  Unit,
} from './types';
import type {
  CloseShiftInput,
  CollectPaymentBodyInput,
  CreateCustomerInput,
  CreateCustomerLedgerAdjustmentInput,
  CreateHeldCartInput,
  CreatePurchaseInvoiceInput,
  CreatePurchaseReturnInput,
  CreateSaleInput,
  CreateSaleReturnInput,
  CreateSupplierInput,
  CreateSupplierPaymentInput,
  OpenShiftInput,
  Role,
  ShiftCashMovementInput,
  UpdateCustomerInput,
  UpdateSupplierInput,
  VoidSaleInput,
} from '@dokandesk/shared';

export const authApi = {
  login: (data: { email: string; password: string; tenantSlug?: string }) =>
    apiRequest<AuthResponse>('/auth/login', { method: 'POST', body: data, skipAuth: true }),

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
};
