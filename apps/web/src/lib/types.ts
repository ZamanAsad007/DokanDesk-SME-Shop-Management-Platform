import type {
  AccountTransactionDirection,
  AccountTransactionType,
  ExpenseStatus,
  MoneyAccountType,
  Permission,
  PlanFeatures,
  ReconciliationStatus,
  ReportExportFormat,
  ReportExportStatus,
  ReportType,
  Role,
  NotificationChannel,
  NotificationStatus,
} from '@dokandesk/shared';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
}

export interface TenantPlanSummary {
  id: string;
  code: string;
  name: string;
  maxBranches: number;
  maxUsers: number;
  maxProducts: number;
  features: PlanFeatures;
}

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  status?: string;
  currency: string;
  vatRatePercent: number;
  allowNegativeStock: boolean;
  plan?: TenantPlanSummary | null;
}

export interface TenantSettings extends TenantSummary {
  status: string;
  requireOpenShift: boolean;
  cashierMaxDiscountPercent: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface BranchSummary {
  id: string;
  name: string;
  code: string;
  isMain: boolean;
}

export interface Branch {
  id: string;
  tenant_id: string;
  name: string;
  code: string;
  is_main: boolean;
  address: string | null;
  phone: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  phone?: string | null;
  role: Role;
  status?: string;
  isSuperAdmin?: boolean;
  totpEnabled?: boolean;
  totpEligible?: boolean;
  permissions: readonly Permission[];
  branches?: BranchSummary[];
}

export interface AuthResponse {
  requiresTwoFactor?: false;
  sessionId?: string | null;
  tenant: TenantSummary;
  branch?: BranchSummary;
  user: AuthUser;
  tokens: AuthTokens;
}

export interface TwoFactorLoginChallengeResponse {
  requiresTwoFactor: true;
  challengeToken: string;
  user: {
    id: string;
    email: string;
    name: string;
    role: Role;
  };
}

export type LoginResponse = AuthResponse | TwoFactorLoginChallengeResponse;

export interface MeResponse extends AuthUser {
  tenant: TenantSummary;
  branches: BranchSummary[];
}

export interface PaginationMeta {
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  hasMore?: boolean;
  cursor?: string | null;
}

export interface StaffUser {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: Role;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  createdAt: string;
  branches: Array<{ id: string; name: string; code: string }>;
}

export interface Category {
  id: string;
  tenant_id: string;
  name: string;
  parent_id: string | null;
  description: string | null;
  children?: Category[];
  created_at: string;
  updated_at: string;
}

export interface Brand {
  id: string;
  tenant_id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface UnitConversion {
  id: string;
  from_unit_id: string;
  to_unit_id: string;
  multiplier: number;
  to_unit?: { id: string; name: string; code: string };
}

export interface Unit {
  id: string;
  tenant_id: string;
  name: string;
  code: string;
  conversions_from?: UnitConversion[];
}

export interface ProductListItem {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  description: string | null;
  costPricePaisa: number;
  sellingPricePaisa: number;
  mrpPaisa: number | null;
  vatRatePercent: number;
  reorderLevel: number;
  imageUrl: string | null;
  isBundle?: boolean;
  isSerialTracked?: boolean;
  warrantyMonths?: number;
  warrantyTerms?: string | null;
  isActive: boolean;
  category: { id: string; name: string } | null;
  brand: { id: string; name: string } | null;
  unit: { id: string; name: string; code: string };
  variantsCount: number;
  bundleItems?: Array<{
    componentProductId: string;
    componentName: string;
    componentSku: string;
    quantity: number;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface PriceHistoryEntry {
  id: string;
  oldCostPricePaisa: number;
  newCostPricePaisa: number;
  oldSellingPricePaisa: number;
  newSellingPricePaisa: number;
  changeReason: string | null;
  createdAt: string;
}

export interface ProductDetail extends ProductListItem {
  priceHistory: PriceHistoryEntry[];
}

export interface CsvImportReport {
  totalRows: number;
  importedCount: number;
  failedCount: number;
  errors: Array<{
    row: number;
    sku?: string;
    message: string;
  }>;
}

export type StockMovementType =
  | 'PURCHASE'
  | 'SALE'
  | 'SALE_RETURN'
  | 'PURCHASE_RETURN'
  | 'ADJUSTMENT'
  | 'DAMAGE'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'OPENING'
  | 'PRODUCTION_CONSUME'
  | 'PRODUCTION_PRODUCE';

export interface StockLevelItem {
  id: string;
  tenant_id: string;
  branch_id: string;
  product_id: string;
  current_quantity: number;
  reserved_quantity: number;
  reorder_point: number;
  updated_at: string;
  product: {
    id: string;
    name: string;
    sku: string;
    barcode?: string | null;
    selling_price?: number;
    cost_price?: number;
  };
  branch: {
    id: string;
    name: string;
    code?: string;
  };
}

export interface StockMovementItem {
  id: string;
  tenant_id: string;
  branch_id: string;
  product_id: string;
  type: StockMovementType;
  quantity: number;
  unit_cost_paisa: number;
  reference_type: string | null;
  reference_id: string | null;
  notes: string | null;
  created_at: string;
  product: { id: string; name: string; sku: string };
  branch: { id: string; name: string; code: string };
}

export interface StockAdjustmentItem {
  id: string;
  tenant_id: string;
  branch_id: string;
  product_id: string;
  reason: string;
  quantity_delta: number;
  status: string;
  notes: string | null;
  created_at: string;
  product: { id: string; name: string; sku: string };
  branch: { id: string; name: string; code: string };
}

export interface StockTransferItem {
  id: string;
  from_branch_id: string;
  to_branch_id: string;
  status: 'DISPATCHED' | 'RECEIVED' | 'CANCELLED';
  notes: string | null;
  created_at: string;
  from_branch: { id: string; name: string; code: string };
  to_branch: { id: string; name: string; code: string };
  items: Array<{
    id: string;
    product_id: string;
    quantity: number;
    product: { id: string; name: string; sku: string };
  }>;
}

export interface Customer {
  id: string;
  tenant_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  customer_group_id?: string | null;
  customer_group?: {
    id: string;
    name: string;
    code: string;
    default_credit_terms_days: number;
  } | null;
  credit_terms_days?: number | null;
  credit_limit_paisa: number | null;
  opening_due_paisa: number;
  current_due_paisa: number;
  sms_opt_out?: boolean;
  whatsapp_opt_out?: boolean;
  opt_out_updated_at?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface HeldCart {
  id: string;
  tenant_id: string;
  branch_id: string;
  customer_id: string | null;
  cashier_id: string;
  reference_note: string | null;
  cart_data: {
    items: Array<{
      productId: string;
      variantId?: string | null;
      quantity: number;
      discountPaisa?: number;
      discountPercent?: number;
    }>;
    orderDiscountPaisa?: number;
    orderDiscountPercent?: number;
  };
  notes: string | null;
  created_at: string;
  updated_at: string;
  branch?: { id: string; name: string; code: string };
  customer?: { id: string; name: string; phone: string | null } | null;
}

export interface SaleItemDetail {
  id: string;
  sale_id: string;
  product_id: string;
  variant_id: string | null;
  product_name: string;
  sku: string;
  quantity: number;
  unit_price_paisa: number;
  unit_cost_paisa: number;
  gross_paisa: number;
  discount_paisa: number;
  vat_rate_percent: number;
  vat_paisa: number;
  total_paisa: number;
  returned_quantity: number;
  serial_numbers?: string[] | null;
}

export interface SalePaymentDetail {
  id: string;
  sale_id: string;
  method: 'CASH' | 'CARD' | 'MOBILE_MONEY' | 'BANK_TRANSFER' | 'DUE';
  amount_paisa: number;
  reference_number: string | null;
  created_at: string;
}

export interface SaleReturnItemDetail {
  id: string;
  sale_return_id: string;
  sale_item_id: string;
  product_id: string;
  quantity: number;
  unit_price_paisa: number;
  vat_paisa: number;
  total_paisa: number;
  serial_numbers?: string[] | null;
}

export interface SaleReturnDetail {
  id: string;
  sale_id: string;
  branch_id: string;
  return_number: string;
  total_paisa: number;
  due_reversed_paisa: number;
  cash_refund_paisa: number;
  refund_method: string;
  reason: string;
  created_at: string;
  items?: SaleReturnItemDetail[];
}

export interface SaleDetail {
  id: string;
  tenant_id: string;
  branch_id: string;
  customer_id: string | null;
  cashier_id: string;
  shift_id: string | null;
  invoice_number: string;
  idempotency_key: string | null;
  status: 'COMPLETED' | 'VOIDED' | 'PARTIAL_RETURNED' | 'RETURNED';
  subtotal_paisa: number;
  line_discount_paisa: number;
  order_discount_paisa: number;
  discount_paisa: number;
  vat_paisa: number;
  total_paisa: number;
  paid_paisa: number;
  due_paisa: number;
  change_paisa: number;
  notes: string | null;
  voided_at?: string | null;
  void_reason?: string | null;
  created_at: string;
  updated_at: string;
  branch: { id: string; name: string; code: string; address: string | null; phone: string | null };
  customer: {
    id: string;
    name: string;
    phone: string | null;
    address: string | null;
    current_due_paisa: number;
  } | null;
  cashier: { id: string; name: string; email: string; role: Role };
  items: SaleItemDetail[];
  payments: SalePaymentDetail[];
  returns?: SaleReturnDetail[];
}

export interface SaleListItem {
  id: string;
  tenant_id: string;
  branch_id: string;
  customer_id: string | null;
  cashier_id: string;
  shift_id: string | null;
  invoice_number: string;
  status: 'COMPLETED' | 'VOIDED' | 'PARTIAL_RETURNED' | 'RETURNED';
  subtotal_paisa: number;
  discount_paisa: number;
  vat_paisa: number;
  total_paisa: number;
  paid_paisa: number;
  due_paisa: number;
  change_paisa: number;
  notes: string | null;
  created_at: string;
  branch: { id: string; name: string; code: string };
  customer: { id: string; name: string; phone: string | null } | null;
  cashier: { id: string; name: string };
  payments: SalePaymentDetail[];
}

export interface ShiftSummary {
  id: string;
  branch_id: string;
  cashier_id: string;
  status: 'OPEN' | 'CLOSED';
  opening_float_paisa: number;
  expected_cash_paisa?: number | null;
  counted_cash_paisa?: number | null;
  variance_paisa?: number | null;
  opened_at: string;
  closed_at: string | null;
  notes: string | null;
  branch?: { id: string; name: string; code: string };
  cashier?: { id: string; name: string; email?: string; role: Role };
}

export interface ShiftCashMovement {
  id: string;
  tenant_id: string;
  shift_id: string;
  type: 'CASH_IN' | 'CASH_OUT';
  amount_paisa: number;
  reason: string;
  created_by: string | null;
  created_at: string;
}

export interface ShiftZReport {
  shift: ShiftSummary;
  salesCount: number;
  voidedCount: number;
  grossSalesPaisa: number;
  totalDiscountsPaisa: number;
  totalVatPaisa: number;
  netSalesPaisa: number;
  totalReturnsPaisa: number;
  cashRefundsPaisa: number;
  paymentBreakdown: Record<string, number>;
  openingFloatPaisa: number;
  cashInPaisa: number;
  cashOutPaisa: number;
  expectedCashPaisa: number;
  cashMovements: ShiftCashMovement[];
}

// ================= PURCHASING & SUPPLIERS =================

export interface Supplier {
  id: string;
  tenant_id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  opening_balance_paisa: number;
  current_balance_paisa: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SupplierLedgerEntry {
  id: string;
  tenant_id: string;
  supplier_id: string;
  type: 'INVOICE' | 'PAYMENT' | 'RETURN' | 'ADJUSTMENT';
  amount_paisa: number;
  balance_after_paisa: number;
  reference_type: string | null;
  reference_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

export interface PurchaseInvoiceItem {
  id: string;
  tenant_id: string;
  purchase_invoice_id: string;
  product_id: string;
  quantity: number;
  unit_cost_paisa: number;
  subtotal_paisa: number;
  product?: {
    id: string;
    name: string;
    sku: string;
    barcode?: string | null;
  };
}

export interface PurchaseReturnItem {
  id: string;
  return_id: string;
  product_id: string;
  quantity: number;
  unit_cost_paisa: number;
  subtotal_paisa: number;
  product?: { id: string; name: string; sku: string };
}

export interface PurchaseReturn {
  id: string;
  tenant_id: string;
  supplier_id: string;
  branch_id: string;
  purchase_invoice_id: string | null;
  return_number: string;
  return_date: string;
  total_paisa: number;
  reason: string | null;
  created_at: string;
  supplier?: { id: string; name: string; phone?: string | null };
  branch?: { id: string; name: string; code?: string };
  items?: PurchaseReturnItem[];
}

export interface PurchaseInvoice {
  id: string;
  tenant_id: string;
  supplier_id: string;
  branch_id: string;
  po_id: string | null;
  invoice_number: string;
  status: 'PENDING' | 'RECEIVED' | 'CANCELLED';
  invoice_date: string;
  received_date: string | null;
  subtotal_paisa: number;
  discount_paisa: number;
  tax_paisa: number;
  shipping_cost_paisa: number;
  total_paisa: number;
  paid_amount_paisa: number;
  notes: string | null;
  created_at: string;
  supplier?: { id: string; name: string; phone?: string | null };
  branch?: { id: string; name: string; code?: string };
  items?: PurchaseInvoiceItem[];
  returns?: PurchaseReturn[];
}

export interface SupplierPayment {
  id: string;
  tenant_id: string;
  supplier_id: string;
  payment_number: string;
  amount_paisa: number;
  payment_method: string;
  payment_date: string;
  reference_number: string | null;
  notes: string | null;
  created_at: string;
  supplier?: { id: string; name: string };
}

export interface PayablesReport {
  totalPayablesPaisa: number;
  payableSuppliersCount: number;
  totalSuppliersCount: number;
  suppliers: Array<{
    id: string;
    name: string;
    phone: string | null;
    contact_person: string | null;
    current_balance_paisa: number;
    updated_at: string;
  }>;
}

// ================= CUSTOMERS LEDGER, PAYMENTS, AGING & STATEMENT =================

export interface CustomerLedgerEntry {
  id: string;
  tenant_id: string;
  customer_id: string;
  branch_id: string | null;
  type: 'SALE_DUE' | 'PAYMENT' | 'RETURN' | 'ADJUSTMENT';
  amount_paisa: number;
  balance_after_paisa: number;
  reference_type: string | null;
  reference_id: string | null;
  parent_entry_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

export interface CustomerPayment {
  id: string;
  tenant_id: string;
  customer_id: string;
  branch_id: string | null;
  receipt_number: string;
  amount_paisa: number;
  payment_method: string;
  payment_date: string;
  is_advance: boolean;
  reference_number: string | null;
  notes: string | null;
  created_at: string;
  customer?: { id: string; name: string; phone: string | null };
}

export interface CustomerAgingBreakdown {
  days0To30Paisa: number;
  days31To60Paisa: number;
  days61PlusPaisa: number;
  notDueYetPaisa?: number;
  overduePaisa?: number;
  overdue1To30Paisa?: number;
  overdue31To60Paisa?: number;
  overdue61PlusPaisa?: number;
  totalDuePaisa: number;
  advanceCreditPaisa: number;
  netBalancePaisa: number;
}

export interface CustomerAgingResponse {
  customer: {
    id: string;
    name: string;
    phone: string | null;
    credit_limit_paisa: number | null;
    current_due_paisa: number;
    credit_terms_days?: number | null;
    customer_group?: { id: string; name: string; code: string } | null;
  };
  asOfDate: string;
  aging: CustomerAgingBreakdown;
}

export interface ShopAgingReport {
  asOfDate: string;
  customerCount: number;
  totalDuePaisa: number;
  totalDays0To30Paisa: number;
  totalDays31To60Paisa: number;
  totalDays61PlusPaisa: number;
  totalNotDueYetPaisa?: number;
  totalOverduePaisa?: number;
  totalAdvanceCreditPaisa: number;
  customers: Array<{
    customerId: string;
    name: string;
    phone: string | null;
    customerGroup?: { id: string; name: string; code: string } | null;
    creditTermsDays?: number;
    creditLimitPaisa: number | null;
    currentDuePaisa: number;
    aging: CustomerAgingBreakdown;
  }>;
}

export interface CustomerStatementData {
  tenant: { name: string; currency: string };
  customer: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    creditLimitPaisa: number | null;
    currentDuePaisa: number;
  };
  period: { startDate: string | null; endDate: string | null };
  summary: {
    openingBalancePaisa: number;
    totalChargesPaisa: number;
    totalCreditsPaisa: number;
    closingBalancePaisa: number;
  };
  aging: CustomerAgingBreakdown;
  entries: Array<{
    id: string;
    createdAt: string;
    type: string;
    referenceType: string | null;
    referenceId: string | null;
    notes: string | null;
    amountPaisa: number;
    balanceAfterPaisa: number;
  }>;
  generatedAt: string;
}

// ================= ACCOUNTS, EXPENSES, CASH BOOK & P&L =================

export interface MoneyAccount {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  name: string;
  type: MoneyAccountType;
  provider: string | null;
  account_number: string | null;
  opening_balance_paisa: number;
  current_balance_paisa: number;
  is_default: boolean;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  branch?: { id: string; name: string; code: string } | null;
}

export interface MoneyAccountsSummary {
  cashTotalPaisa: number;
  bankTotalPaisa: number;
  mobileMoneyTotalPaisa: number;
  totalBalancePaisa: number;
}

export interface MoneyAccountsListResponse {
  accounts: MoneyAccount[];
  summary: MoneyAccountsSummary;
}

export interface AccountTransaction {
  id: string;
  tenant_id: string;
  account_id: string;
  branch_id: string | null;
  type: AccountTransactionType;
  direction: AccountTransactionDirection;
  amount_paisa: number;
  signed_amount_paisa: number;
  balance_after_paisa: number;
  reference_type: string | null;
  reference_id: string | null;
  parent_entry_id: string | null;
  notes: string | null;
  occurred_at: string;
  created_by: string | null;
  created_at: string;
  account?: { id: string; name: string; type: MoneyAccountType };
  branch?: { id: string; name: string; code: string } | null;
}

export interface ExpenseCategory {
  id: string;
  tenant_id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  _count?: { expenses: number };
}

export interface ExpenseAttachment {
  id: string;
  tenant_id: string;
  expense_id: string;
  filename: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  storage_path?: string;
  url: string;
  created_by?: string | null;
  created_at: string;
}

export interface Expense {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  category_id: string;
  money_account_id: string;
  expense_number: string;
  title: string;
  amount_paisa: number;
  expense_date: string;
  vendor_name: string | null;
  reference_number: string | null;
  notes: string | null;
  status: ExpenseStatus;
  voided_at: string | null;
  voided_by?: string | null;
  void_reason: string | null;
  created_at: string;
  category?: { id: string; name: string };
  money_account?: { id: string; name: string; type: MoneyAccountType };
  branch?: { id: string; name: string; code: string } | null;
  attachments?: ExpenseAttachment[];
}

export interface ExpenseListMeta extends PaginationMeta {
  postedTotalPaisa?: number;
}

export interface CashBookResponse {
  accounts: Array<{
    id: string;
    name: string;
    type: MoneyAccountType;
    current_balance_paisa: number;
  }>;
  summary: {
    openingBalancePaisa: number;
    totalInflowPaisa: number;
    totalOutflowPaisa: number;
    netChangePaisa: number;
    closingBalancePaisa: number;
  };
  entries: AccountTransaction[];
  meta: PaginationMeta;
}

export interface DayBookResponse {
  date: string;
  branchId: string | null;
  sales: {
    count: number;
    subtotalPaisa: number;
    discountPaisa: number;
    vatPaisa: number;
    totalPaisa: number;
    paidPaisa: number;
    duePaisa: number;
  };
  saleReturns: {
    count: number;
    totalPaisa: number;
    cashRefundPaisa: number;
    dueReversedPaisa: number;
  };
  customerCollections: {
    count: number;
    totalPaisa: number;
  };
  purchases: {
    count: number;
    totalPaisa: number;
    paidPaisa: number;
  };
  supplierPayments: {
    count: number;
    totalPaisa: number;
  };
  expenses: {
    count: number;
    totalPaisa: number;
  };
  cashFlow: {
    totalInflowsPaisa: number;
    totalOutflowsPaisa: number;
    netCashFlowPaisa: number;
  };
  transactions: AccountTransaction[];
}

export interface SimplePnlResponse {
  period: {
    startDate: string | null;
    endDate: string | null;
    branchId: string | null;
  };
  grossSalesPaisa: number;
  saleReturnsPaisa: number;
  netRevenuePaisa: number;
  vatCollectedPaisa: number;
  cogsPaisa: number;
  grossProfitPaisa: number;
  grossMarginPercent: number;
  expensesPaisa: number;
  netProfitPaisa: number;
  netMarginPercent: number;
  expensesByCategory: Array<{
    categoryId: string;
    categoryName: string;
    totalPaisa: number;
  }>;
}

export interface ReceivablesPayablesSummary {
  totalCustomerReceivablesPaisa: number;
  totalCustomerAdvancePaisa: number;
  customersWithDueCount: number;
  totalSupplierPayablesPaisa: number;
  totalSupplierAdvancePaisa: number;
  suppliersWithPayableCount: number;
  netPositionPaisa: number;
}

// ================= REPORTS & EXPORTS =================

export interface ReportCatalogItem {
  type: ReportType;
  name: string;
  category: string;
  formats: ReportExportFormat[];
  filters: string[];
}

export interface ProductSalesReportItem {
  productId: string;
  productName: string;
  sku: string;
  categoryName: string;
  quantitySold: number;
  returnedQuantity: number;
  netQuantity: number;
  grossSalesPaisa: number;
  discountPaisa: number;
  vatPaisa: number;
  netRevenuePaisa: number;
  cogsPaisa: number;
  grossProfitPaisa: number;
  marginPercent: number;
}

export interface LowStockReportItem {
  productId: string;
  productName: string;
  sku: string;
  branchId: string;
  branchName: string;
  currentQuantity: number;
  reorderLevel: number;
  shortfall: number;
}

export interface DashboardSummaryResponse {
  today: {
    salesCount: number;
    grossSalesPaisa: number;
    totalSalesPaisa: number;
    vatPaisa: number;
    returnsPaisa: number;
    netSalesPaisa: number;
    cogsPaisa: number;
    grossProfitPaisa: number;
    expensesPaisa: number;
    profitPaisa: number;
  };
  cashInHandPaisa: number;
  accountsSummary: MoneyAccountsSummary;
  dues: {
    totalCustomerReceivablesPaisa: number;
    customersWithDueCount: number;
    totalSupplierPayablesPaisa: number;
    suppliersWithPayableCount: number;
  };
  lowStock: {
    count: number;
    items: LowStockReportItem[];
  };
  topProducts: ProductSalesReportItem[];
  salesTrend: Array<{
    date: string;
    salesCount: number;
    revenuePaisa: number;
    profitPaisa: number;
  }>;
}

export interface SalesByDayItem {
  date: string;
  salesCount: number;
  grossSalesPaisa: number;
  discountPaisa: number;
  vatPaisa: number;
  netSalesPaisa: number;
  paidPaisa: number;
  duePaisa: number;
  cogsPaisa: number;
  grossProfitPaisa: number;
}

export interface SalesByDayResponse {
  items: SalesByDayItem[];
  summary: Omit<SalesByDayItem, 'date'>;
}

export interface SalesByProductResponse {
  items: ProductSalesReportItem[];
  summary: {
    totalProducts: number;
    netQuantity: number;
    netRevenuePaisa: number;
    cogsPaisa: number;
    grossProfitPaisa: number;
  };
}

export interface SalesByCategoryItem {
  categoryId: string | null;
  categoryName: string;
  productCount: number;
  quantitySold: number;
  netRevenuePaisa: number;
  vatPaisa: number;
  cogsPaisa: number;
  grossProfitPaisa: number;
}

export interface SalesByCategoryResponse {
  items: SalesByCategoryItem[];
  summary: {
    netRevenuePaisa: number;
    cogsPaisa: number;
    grossProfitPaisa: number;
  };
}

export interface SalesByCashierItem {
  cashierId: string;
  cashierName: string;
  cashierEmail: string;
  salesCount: number;
  voidedCount: number;
  totalSalesPaisa: number;
  discountPaisa: number;
  vatPaisa: number;
  paidPaisa: number;
  duePaisa: number;
}

export interface SalesByCashierResponse {
  items: SalesByCashierItem[];
}

export interface SalesByBranchItem {
  branchId: string;
  branchName: string;
  branchCode: string;
  salesCount: number;
  netRevenuePaisa: number;
  vatPaisa: number;
  totalSalesPaisa: number;
  cogsPaisa: number;
  grossProfitPaisa: number;
}

export interface SalesByBranchResponse {
  items: SalesByBranchItem[];
}

export interface StockValuationItem {
  productId: string;
  productName: string;
  sku: string;
  categoryName: string;
  branchId: string;
  branchName: string;
  currentQuantity: number;
  unitCostPaisa: number;
  sellingPricePaisa: number;
  costValuationPaisa: number;
  retailValuationPaisa: number;
  potentialProfitPaisa: number;
}

export interface StockValuationResponse {
  items: StockValuationItem[];
  summary: {
    skuCount: number;
    totalUnits: number;
    totalCostValuationPaisa: number;
    totalRetailValuationPaisa: number;
    totalPotentialProfitPaisa: number;
  };
}

export interface DeadStockItem {
  productId: string;
  productName: string;
  sku: string;
  branchId: string;
  branchName: string;
  currentQuantity: number;
  costValuationPaisa: number;
  lastSoldAt: string | null;
  daysSinceLastSale: number | null;
}

export interface DeadStockResponse {
  thresholdDays: number;
  totalCount: number;
  totalDeadStockValuePaisa: number;
  items: DeadStockItem[];
}

export interface LowStockReportResponse {
  totalCount: number;
  items: LowStockReportItem[];
}

export interface VatSummaryResponse {
  period: {
    startDate: string | null;
    endDate: string | null;
    branchId: string | null;
  };
  grossTaxableSalesPaisa: number;
  grossOutputVatPaisa: number;
  returnedTaxablePaisa: number;
  returnedVatPaisa: number;
  netOutputVatPaisa: number;
  inputVatPaisa: number;
  netVatPayablePaisa: number;
  byRate: Array<{
    vatRatePercent: number;
    taxableSalesPaisa: number;
    outputVatPaisa: number;
  }>;
}

export interface SupplierPayablesReportResponse {
  summary: {
    supplierCount: number;
    suppliersWithPayableCount: number;
    totalPayablePaisa: number;
    totalAdvancePaisa: number;
  };
  items: Array<{
    supplierId: string;
    name: string;
    contactPerson: string | null;
    phone: string | null;
    openingBalancePaisa: number;
    currentBalancePaisa: number;
  }>;
}

export interface ShiftReportItem extends ShiftSummary {
  _count?: { sales: number };
}

export interface ReportExportRecord {
  id: string;
  tenant_id: string;
  requested_by: string;
  report_type: ReportType;
  format: ReportExportFormat;
  status: ReportExportStatus;
  filters: Record<string, unknown>;
  job_id: string | null;
  file_name: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  row_count: number | null;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLogItem {
  id: string;
  tenantId: string;
  userId: string | null;
  user: {
    id: string;
    name: string;
    email: string;
    role: Role;
  } | null;
  action: string;
  entityType: string;
  entityId: string;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  diffs?: import('@dokandesk/shared').AuditFieldDiff[];
  ipAddress: string | null;
  createdAt: string;
}

export interface NotificationLogItem {
  id: string;
  channel: NotificationChannel;
  type: string;
  recipient: string;
  subject: string | null;
  body: string;
  status: NotificationStatus;
  provider: string;
  providerId: string | null;
  error: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ReconciliationRunItem {
  id: string;
  tenantId: string;
  status: ReconciliationStatus;
  stockChecked: number;
  stockDiscrepancies: number;
  customersChecked: number;
  customerDiscrepancies: number;
  suppliersChecked: number;
  supplierDiscrepancies: number;
  accountsChecked: number;
  accountDiscrepancies: number;
  journalChecked?: number;
  journalDiscrepancies?: number;
  details: {
    stockDiscrepancies?: Array<Record<string, unknown>>;
    customerDiscrepancies?: Array<Record<string, unknown>>;
    supplierDiscrepancies?: Array<Record<string, unknown>>;
    accountDiscrepancies?: Array<Record<string, unknown>>;
    journalDiscrepancies?: Array<Record<string, unknown>>;
  } | null;
  triggeredBy: string;
  startedAt: string;
  completedAt: string | null;
}

export interface PlanItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  monthlyPricePaisa: number;
  maxBranches: number;
  maxUsers: number;
  maxProducts: number;
  features: PlanFeatures;
  isActive: boolean;
  tenantCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionSummary {
  plan: (TenantPlanSummary & { monthlyPricePaisa: number }) | null;
  features: PlanFeatures;
  usage: {
    branches: number;
    users: number;
    products: number;
    sales: number;
  };
}

export interface SuperAdminOverview {
  totalTenants: number;
  activeTenants: number;
  suspendedTenants: number;
  totalUsers: number;
  totalProducts: number;
  totalSalesCount: number;
  totalSalesVolumePaisa: number;
  plans: PlanItem[];
}

export interface SuperAdminTenantItem {
  id: string;
  name: string;
  slug: string;
  status: 'ACTIVE' | 'SUSPENDED';
  currency: string;
  suspendedAt: string | null;
  suspensionReason: string | null;
  plan: PlanItem | null;
  usage: {
    branches: number;
    users: number;
    products: number;
    sales: number;
    customers: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface SuperAdminTenantDetail extends SuperAdminTenantItem {
  usage: SuperAdminTenantItem['usage'] & {
    suppliers: number;
    grossSalesPaisa: number;
  };
  recentReconciliations: Array<Record<string, unknown>>;
  recentAuditLogs: Array<Record<string, unknown>>;
}

// ================= WHOLESALE & B2B (PHASE 23) =================

export interface CustomerGroup {
  id: string;
  tenant_id: string;
  name: string;
  code: string;
  description: string | null;
  default_credit_terms_days: number;
  is_default: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  _count?: { customers: number; price_lists: number };
}

export interface PriceListItem {
  id: string;
  price_list_id: string;
  product_id: string;
  variant_id: string | null;
  min_qty: number;
  unit_price_paisa: number;
  product?: { id: string; name: string; sku: string; selling_price: number };
  variant?: { id: string; name: string; sku: string; selling_price: number | null } | null;
}

export interface PriceList {
  id: string;
  tenant_id: string;
  customer_group_id: string | null;
  name: string;
  description: string | null;
  priority: number;
  valid_from: string | null;
  valid_to: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  customer_group?: { id: string; name: string; code: string } | null;
  items?: PriceListItem[];
  _count?: { items: number };
}

export interface ResolvedPriceItem {
  productId: string;
  variantId: string | null;
  quantity: number;
  unitPricePaisa: number;
  baseUnitPricePaisa: number;
  appliedPriceListId: string | null;
  appliedPriceListName: string | null;
  appliedMinQty: number | null;
  source: 'GROUP_PRICE_LIST' | 'GENERAL_PRICE_LIST' | 'BASE_PRICE';
}

export interface QuotationItem {
  id: string;
  quotation_id: string;
  product_id: string;
  variant_id: string | null;
  product_name: string;
  sku: string;
  quantity: number;
  unit_price_paisa: number;
  gross_paisa: number;
  discount_paisa: number;
  vat_rate_percent: number;
  vat_paisa: number;
  total_paisa: number;
}

export interface Quotation {
  id: string;
  tenant_id: string;
  branch_id: string;
  customer_id: string;
  quote_number: string;
  status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'CONVERTED' | 'EXPIRED' | 'CANCELLED';
  public_token: string | null;
  sent_at: string | null;
  valid_until: string | null;
  credit_terms_days: number | null;
  subtotal_paisa: number;
  line_discount_paisa: number;
  order_discount_paisa: number;
  discount_paisa: number;
  vat_paisa: number;
  total_paisa: number;
  notes: string | null;
  terms_and_conditions: string | null;
  converted_order_id: string | null;
  created_at: string;
  branch?: { id: string; name: string; code: string; address?: string | null; phone?: string | null };
  customer?: { id: string; name: string; phone: string | null; email?: string | null; address?: string | null };
  items?: QuotationItem[];
  _count?: { items: number };
}

export interface PublicQuotation {
  quoteNumber: string;
  status: string;
  createdAt: string;
  validUntil: string | null;
  creditTermsDays: number | null;
  tenant: { name: string; currency: string };
  branch: { name: string; code: string; address: string | null; phone: string | null };
  customerName: string;
  subtotalPaisa: number;
  discountPaisa: number;
  vatPaisa: number;
  totalPaisa: number;
  notes: string | null;
  termsAndConditions: string | null;
  items: Array<{
    productName: string;
    sku: string;
    quantity: number;
    unitPricePaisa: number;
    discountPaisa: number;
    vatPaisa: number;
    totalPaisa: number;
  }>;
}

export interface SalesOrderItem {
  id: string;
  sales_order_id: string;
  product_id: string;
  variant_id: string | null;
  product_name: string;
  sku: string;
  ordered_quantity: number;
  reserved_quantity: number;
  delivered_quantity: number;
  invoiced_quantity: number;
  unit_price_paisa: number;
  unit_cost_paisa: number;
  gross_paisa: number;
  discount_paisa: number;
  vat_rate_percent: number;
  vat_paisa: number;
  total_paisa: number;
}

export interface SalesOrder {
  id: string;
  tenant_id: string;
  branch_id: string;
  customer_id: string;
  quotation_id: string | null;
  order_number: string;
  status: 'DRAFT' | 'CONFIRMED' | 'PARTIALLY_DELIVERED' | 'DELIVERED' | 'CANCELLED';
  expected_delivery_date: string | null;
  credit_terms_days: number | null;
  subtotal_paisa: number;
  discount_paisa: number;
  vat_paisa: number;
  total_paisa: number;
  notes: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
  branch?: { id: string; name: string; code: string };
  customer?: { id: string; name: string; phone: string | null; address?: string | null };
  quotation?: { id: string; quote_number: string } | null;
  items?: SalesOrderItem[];
  challans?: Array<{ id: string; challan_number: string; status: string; dispatched_at: string }>;
  sales?: Array<{
    id: string;
    invoice_number: string;
    total_paisa: number;
    paid_paisa: number;
    due_paisa: number;
    status: string;
    created_at: string;
  }>;
  _count?: { items: number; challans: number; sales: number };
}

export interface DeliveryChallanItem {
  id: string;
  delivery_challan_id: string;
  sales_order_item_id: string;
  product_id: string;
  variant_id: string | null;
  product_name: string;
  sku: string;
  quantity: number;
  invoiced_quantity: number;
}

export interface DeliveryChallan {
  id: string;
  tenant_id: string;
  branch_id: string;
  customer_id: string;
  sales_order_id: string;
  challan_number: string;
  status: 'DISPATCHED' | 'PARTIALLY_INVOICED' | 'INVOICED' | 'CANCELLED';
  dispatched_at: string;
  delivery_address: string | null;
  driver_name: string | null;
  vehicle_number: string | null;
  notes: string | null;
  branch?: { id: string; name: string; code: string };
  customer?: { id: string; name: string; phone: string | null; address?: string | null };
  sales_order?: { id: string; order_number: string; status: string; credit_terms_days?: number | null };
  items: DeliveryChallanItem[];
  billings?: Array<{
    id: string;
    sale_id: string;
    delivery_challan_item_id: string;
    quantity: number;
    sale?: { id: string; invoice_number: string; total_paisa: number; due_date: string | null };
  }>;
}

// ================= PROMOTIONS & BUNDLES (PHASE 24) =================

export interface PromotionConditions {
  discountPercent?: number;
  discountAmountPaisa?: number;
  maxDiscountPaisa?: number | null;
  productIds?: string[];
  categoryIds?: string[];
  brandIds?: string[];
  customerGroupIds?: string[];
  buyQty?: number;
  getQty?: number;
  getDiscountPercent?: number;
  rewardProductIds?: string[];
}

export interface PromotionRecord {
  id: string;
  tenantId: string;
  name: string;
  code: string | null;
  description: string | null;
  type: 'PERCENTAGE_OFF' | 'AMOUNT_OFF' | 'BUY_X_GET_Y';
  scope: 'CART' | 'PRODUCT' | 'CATEGORY' | 'BRAND';
  conditions: PromotionConditions;
  priority: number;
  stackable: boolean;
  validFrom: string | null;
  validTo: string | null;
  happyHourStart: string | null;
  happyHourEnd: string | null;
  happyHourDays: number[] | null;
  minCartPaisa: number;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  redemptionCount: number;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PromotionPreviewResponse {
  subtotalPaisa: number;
  totalPromoDiscountPaisa: number;
  finalNetBeforeVatPaisa: number;
  lines: Array<{
    lineIndex: number;
    productId: string;
    variantId: string | null;
    grossPaisa: number;
    promoDiscountPaisa: number;
    netAfterPromoPaisa: number;
    appliedPromotions: Array<{
      promotionId: string;
      name: string;
      discountPaisa: number;
    }>;
  }>;
  appliedPromotions: Array<{
    promotionId: string;
    name: string;
    code: string | null;
    type: 'PERCENTAGE_OFF' | 'AMOUNT_OFF' | 'BUY_X_GET_Y';
    scope: 'CART' | 'PRODUCT' | 'CATEGORY' | 'BRAND';
    stackable: boolean;
    priority: number;
    discountPaisa: number;
  }>;
}

export interface ProductBundleRecord {
  id: string;
  tenantId: string;
  productId: string;
  notes: string | null;
  product: {
    id: string;
    name: string;
    sku: string;
    barcode: string | null;
    description: string | null;
    costPricePaisa: number;
    sellingPricePaisa: number;
    vatRatePercent: number;
    isActive: boolean;
    category: { id: string; name: string } | null;
    brand: { id: string; name: string } | null;
    unit: { id: string; name: string; code: string };
  };
  componentTotalCostPaisa: number;
  componentTotalSellingPaisa: number;
  savingsPaisa: number;
  items: Array<{
    id: string;
    componentProductId: string;
    quantity: number;
    componentProduct: {
      id: string;
      name: string;
      sku: string;
      costPricePaisa: number;
      sellingPricePaisa: number;
      unit: { id: string; name: string; code: string };
    };
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface BundleAvailabilityItem {
  bundleId: string;
  productId: string;
  availableQuantity: number;
}

export interface PromotionPerformanceResponse {
  items: Array<{
    promotionId: string;
    name: string;
    code: string | null;
    type: string;
    scope: string;
    isActive: boolean;
    redemptionsCount: number;
    uniqueCustomersCount: number;
    discountGivenPaisa: number;
    promoGrossSalesPaisa: number;
    promoNetSalesPaisa: number;
    avgOrderValuePaisa: number;
    incrementalLiftPaisa: number;
    netSalesAfterDiscountCostPaisa: number;
  }>;
  summary: {
    totalPromotions: number;
    totalRedemptions: number;
    totalDiscountGivenPaisa: number;
    totalPromoGrossSalesPaisa: number;
    totalPromoNetSalesPaisa: number;
    nonPromoSalesCount: number;
    nonPromoAvgOrderValuePaisa: number;
  };
}

// ================= SERIAL/IMEI TRACKING & WARRANTY (PHASE 25) =================

export type SerialNumberStatus =
  | 'IN_STOCK'
  | 'SOLD'
  | 'RETURNED_TO_SUPPLIER'
  | 'DAMAGED'
  | 'REPLACED'
  | 'IN_CLAIM';

export type WarrantyCoverageStatus = 'NO_WARRANTY' | 'UNSOLD' | 'ACTIVE' | 'EXPIRED';

export type WarrantyClaimStatus =
  | 'RECEIVED'
  | 'DIAGNOSED'
  | 'REPAIRED'
  | 'REPLACED'
  | 'DELIVERED'
  | 'REJECTED';

export interface SerialHistoryEvent {
  id: string;
  tenant_id: string;
  serial_id: string;
  product_id: string;
  branch_id: string | null;
  event_type: string;
  reference_type: string | null;
  reference_id: string | null;
  customer_id: string | null;
  supplier_id: string | null;
  notes: string | null;
  metadata: Record<string, unknown> | null;
  created_by: string | null;
  created_at: string;
  branch?: { id: string; name: string; code: string } | null;
}

export interface ProductSerialRecord {
  id: string;
  tenant_id: string;
  product_id: string;
  branch_id: string;
  serial_number: string;
  imei_secondary: string | null;
  status: SerialNumberStatus;
  supplier_id: string | null;
  purchase_invoice_id: string | null;
  cost_price_paisa: number;
  sale_id: string | null;
  sale_item_id: string | null;
  customer_id: string | null;
  received_at: string;
  sold_at: string | null;
  warranty_months: number;
  warranty_start_at: string | null;
  warranty_end_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  product?: {
    id: string;
    name: string;
    sku: string;
    warranty_months: number;
    warranty_terms?: string | null;
  };
  branch?: { id: string; name: string; code: string };
  customer?: { id: string; name: string; phone: string | null; email?: string | null } | null;
  supplier?: { id: string; name: string } | null;
  purchase_invoice?: { id: string; invoice_number: string; invoice_date: string } | null;
  sale?: { id: string; invoice_number: string; created_at?: string } | null;
  warrantyEvaluation?: {
    status: WarrantyCoverageStatus;
    remainingDays: number | null;
  };
  warranty_claims?: WarrantyClaimRecord[];
  history?: SerialHistoryEvent[];
}

export interface AvailableSerialItem {
  id: string;
  serial_number: string;
  branch_id: string;
  product_id: string;
  received_at: string;
}

export interface WarrantyClaimRecord {
  id: string;
  tenant_id: string;
  branch_id: string;
  claim_number: string;
  serial_id: string;
  product_id: string;
  customer_id: string | null;
  sale_id: string | null;
  replacement_serial_id: string | null;
  status: WarrantyClaimStatus;
  is_under_warranty: boolean;
  customer_name: string | null;
  customer_phone: string | null;
  issue_description: string;
  diagnosis_notes: string | null;
  resolution_notes: string | null;
  repair_cost_paisa: number;
  parts_cost_paisa: number;
  customer_charge_paisa: number;
  received_at: string;
  diagnosed_at: string | null;
  resolved_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
  branch?: { id: string; name: string; code: string };
  product?: {
    id: string;
    name: string;
    sku: string;
    warranty_months: number;
    warranty_terms?: string | null;
  };
  customer?: { id: string; name: string; phone: string | null; email?: string | null } | null;
  sale?: { id: string; invoice_number: string; created_at?: string } | null;
  serial?: ProductSerialRecord;
  replacement_serial?: { id: string; serial_number: string; status?: SerialNumberStatus } | null;
}

// ================= PHASE 26: PRODUCTION / RECIPES (BOM) =================

export type ProductionOrderStatus = 'DRAFT' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type WastageType = 'RAW_MATERIAL' | 'FINISHED_GOOD';
export type WastageReason =
  | 'SPOILAGE'
  | 'TRIMMING'
  | 'DEFECT'
  | 'SPILLAGE'
  | 'OVERCOOKED'
  | 'OTHER';

export interface RecipeItemRecord {
  id: string;
  tenant_id: string;
  recipe_id: string;
  raw_product_id: string;
  quantity: number;
  wastage_percent: number;
  notes: string | null;
  raw_product: {
    id: string;
    name: string;
    sku: string;
    cost_price: number;
    unit: { id: string; name: string; code: string };
  };
}

export interface RecipeRecord {
  id: string;
  tenant_id: string;
  finished_product_id: string;
  code: string;
  name: string;
  description: string | null;
  expected_yield_qty: number;
  default_additional_cost_paisa: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  finished_product: {
    id: string;
    name: string;
    sku: string;
    cost_price: number;
    selling_price: number;
    unit: { id: string; name: string; code: string };
  };
  items: RecipeItemRecord[];
  estimated_material_cost_paisa: number;
  estimated_total_cost_paisa: number;
  estimated_unit_cost_paisa: number;
}

export interface ProductionOrderItemRecord {
  id: string;
  tenant_id: string;
  production_order_id: string;
  raw_product_id: string;
  planned_qty: number;
  consumed_qty: number;
  wastage_qty: number;
  unit_cost_paisa: number;
  total_cost_paisa: number;
  raw_product: {
    id: string;
    name: string;
    sku: string;
    cost_price: number;
    unit: { id: string; name: string; code: string };
  };
}

export interface WastageLogRecord {
  id: string;
  tenant_id: string;
  branch_id: string;
  production_order_id: string | null;
  product_id: string;
  wastage_type: WastageType;
  reason: WastageReason;
  quantity: number;
  unit_cost_paisa: number;
  total_cost_paisa: number;
  notes: string | null;
  created_at: string;
  branch?: { id: string; name: string; code: string };
  product?: {
    id: string;
    name: string;
    sku: string;
    unit: { id: string; name: string; code: string };
  };
  production_order?: { id: string; order_number: string; status: ProductionOrderStatus } | null;
}

export interface ProductionOrderRecord {
  id: string;
  tenant_id: string;
  branch_id: string;
  recipe_id: string;
  finished_product_id: string;
  order_number: string;
  status: ProductionOrderStatus;
  planned_output_qty: number;
  actual_output_qty: number;
  wastage_output_qty: number;
  raw_material_cost_paisa: number;
  additional_cost_paisa: number;
  total_cost_paisa: number;
  unit_cost_paisa: number;
  previous_product_cost_paisa: number | null;
  new_product_cost_paisa: number | null;
  notes: string | null;
  started_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
  branch: { id: string; name: string; code: string };
  recipe: { id: string; code: string; name: string; expected_yield_qty: number };
  finished_product: {
    id: string;
    name: string;
    sku: string;
    cost_price: number;
    selling_price: number;
    unit: { id: string; name: string; code: string };
  };
  items: ProductionOrderItemRecord[];
  wastage_logs: WastageLogRecord[];
  yield_variance_qty: number;
  yield_rate_percent: number;
  yield_variance_percent: number;
  wastage_rate_percent: number;
}

export interface ProductionYieldVarianceItem {
  orderId: string;
  orderNumber: string;
  completedAt: string | null;
  branchId: string;
  branchName: string;
  recipeId: string;
  recipeCode: string;
  recipeName: string;
  finishedProductId: string;
  finishedProductName: string;
  finishedProductSku: string;
  unitCode: string;
  plannedOutputQty: number;
  actualOutputQty: number;
  wastageOutputQty: number;
  yieldVarianceQty: number;
  yieldRatePercent: number;
  yieldVariancePercent: number;
  wastageRatePercent: number;
  plannedRawQtyTotal: number;
  consumedRawQtyTotal: number;
  rawMaterialVarianceQty: number;
  rawMaterialWastageQty: number;
  rawMaterialCostPaisa: number;
  additionalCostPaisa: number;
  totalCostPaisa: number;
  unitCostPaisa: number;
  wastageCostPaisa: number;
}

export interface ProductionYieldVarianceResponse {
  items: ProductionYieldVarianceItem[];
  summary: {
    totalOrders: number;
    totalPlannedOutputQty: number;
    totalActualOutputQty: number;
    totalWastageOutputQty: number;
    totalYieldVarianceQty: number;
    averageYieldRatePercent: number;
    overallYieldVariancePercent: number;
    overallWastageRatePercent: number;
    totalProductionCostPaisa: number;
    totalWastageCostPaisa: number;
  };
}

// ================= PHASE 27: STAFF, ATTENDANCE & PAYROLL =================

export type EmploymentStatus = 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE' | 'TERMINATED';
export type AttendanceStatus =
  | 'PRESENT'
  | 'ABSENT'
  | 'HALF_DAY'
  | 'LATE'
  | 'PAID_LEAVE'
  | 'UNPAID_LEAVE'
  | 'HOLIDAY';
export type LeaveType = 'CASUAL' | 'SICK' | 'ANNUAL' | 'UNPAID' | 'OTHER';
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type AdvanceStatus = 'PENDING' | 'DISBURSED' | 'RECOVERING' | 'SETTLED' | 'CANCELLED';
export type CommissionBasis = 'SALES_REVENUE' | 'GROSS_PROFIT';
export type PayrollRunStatus = 'DRAFT' | 'REVIEWED' | 'APPROVED' | 'PAID' | 'CANCELLED';

export interface SalaryStructureRecord {
  id: string;
  employee_id: string;
  effective_from: string;
  base_salary_paisa: number;
  house_rent_paisa: number;
  transport_allowance_paisa: number;
  medical_allowance_paisa: number;
  other_allowance_paisa: number;
  tax_deduction_paisa: number;
  other_deduction_paisa: number;
  overtime_hourly_rate_paisa: number;
  is_active: boolean;
  notes: string | null;
}

export interface EmployeeRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  user_id: string | null;
  employee_code: string;
  name: string;
  phone: string | null;
  email: string | null;
  designation: string;
  department: string | null;
  status: EmploymentStatus;
  joined_at: string;
  terminated_at: string | null;
  has_kiosk_pin: boolean;
  notes: string | null;
  branch?: { id: string; name: string; code: string } | null;
  user?: { id: string; name: string; email: string; role: string } | null;
  salary_structures?: SalaryStructureRecord[];
}

export interface AttendanceRecordItem {
  id: string;
  employee_id: string;
  branch_id: string;
  attendance_date: string;
  status: AttendanceStatus;
  check_in_at: string | null;
  check_out_at: string | null;
  check_in_method: 'MANUAL' | 'KIOSK_PIN';
  worked_minutes: number;
  overtime_minutes: number;
  notes: string | null;
  employee: { id: string; employee_code: string; name: string; designation: string };
  branch: { id: string; name: string; code: string };
}

export interface LeaveRecordItem {
  id: string;
  employee_id: string;
  leave_type: LeaveType;
  status: LeaveStatus;
  start_date: string;
  end_date: string;
  total_days: number;
  is_paid: boolean;
  reason: string | null;
  decision_notes: string | null;
  employee: { id: string; employee_code: string; name: string; designation: string };
}

export interface SalaryAdvanceRecord {
  id: string;
  employee_id: string;
  branch_id: string | null;
  money_account_id: string | null;
  advance_number: string;
  amount_paisa: number;
  recovered_paisa: number;
  remaining_paisa: number;
  monthly_deduction_paisa: number | null;
  status: AdvanceStatus;
  issued_at: string;
  reason: string | null;
  employee: { id: string; employee_code: string; name: string; designation: string };
  branch?: { id: string; name: string; code: string } | null;
  money_account?: { id: string; name: string; type: string } | null;
}

export interface CommissionRuleRecord {
  id: string;
  employee_id: string | null;
  name: string;
  basis: CommissionBasis;
  rate_percent: number;
  min_threshold_paisa: number;
  max_cap_paisa: number | null;
  apply_on_excess_only: boolean;
  is_active: boolean;
  employee?: { id: string; employee_code: string; name: string; designation: string } | null;
}

export interface PayslipRecord {
  id: string;
  payroll_run_id: string;
  employee_id: string;
  payslip_number: string;
  year: number;
  month: number;
  total_days_in_month: number;
  payable_days: number;
  present_days: number;
  absent_days: number;
  paid_leave_days: number;
  unpaid_leave_days: number;
  overtime_minutes: number;
  base_salary_paisa: number;
  allowances_paisa: number;
  prorated_gross_paisa: number;
  overtime_paisa: number;
  bonus_paisa: number;
  sales_revenue_paisa: number;
  gross_profit_paisa: number;
  commission_paisa: number;
  total_earnings_paisa: number;
  tax_deduction_paisa: number;
  other_deductions_paisa: number;
  advance_recovery_paisa: number;
  total_deductions_paisa: number;
  net_pay_paisa: number;
  notes: string | null;
  employee: {
    id: string;
    employee_code: string;
    name: string;
    designation: string;
    department: string | null;
    branch?: { id: string; name: string; code: string } | null;
  };
}

export interface PayrollRunRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  run_number: string;
  year: number;
  month: number;
  status: PayrollRunStatus;
  total_employees: number;
  total_gross_paisa: number;
  total_commission_paisa: number;
  total_deductions_paisa: number;
  total_advance_recovery_paisa: number;
  total_net_paisa: number;
  money_account_id: string | null;
  expense_id: string | null;
  notes: string | null;
  reviewed_at: string | null;
  approved_at: string | null;
  paid_at: string | null;
  created_at: string;
  branch?: { id: string; name: string; code: string } | null;
  money_account?: { id: string; name: string; type: string } | null;
  expense?: { id: string; expense_number: string; amount_paisa: number; status: string } | null;
  payslips?: PayslipRecord[];
}

export interface PayrollSummaryReportItem {
  runId: string;
  runNumber: string;
  year: number;
  month: number;
  status: PayrollRunStatus;
  branchName: string;
  totalEmployees: number;
  totalGrossPaisa: number;
  totalCommissionPaisa: number;
  totalDeductionsPaisa: number;
  totalAdvanceRecoveryPaisa: number;
  totalNetPaisa: number;
  paidAt: string | null;
}

export interface PayrollSummaryReportResponse {
  items: PayrollSummaryReportItem[];
  summary: {
    totalRuns: number;
    totalEmployeesPaid: number;
    totalGrossPaisa: number;
    totalCommissionPaisa: number;
    totalDeductionsPaisa: number;
    totalAdvanceRecoveryPaisa: number;
    totalNetPaisa: number;
    paidNetPaisa: number;
  };
}

// ================= PHASE 28: DOUBLE-ENTRY ACCOUNTING =================

export interface ChartOfAccountRecord {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
  normal_balance: 'DEBIT' | 'CREDIT';
  parent_id: string | null;
  system_key: string | null;
  description: string | null;
  is_system: boolean;
  is_active: boolean;
  debitPaisa: number;
  creditPaisa: number;
  netBalancePaisa: number;
  parent?: { id: string; code: string; name: string } | null;
}

export interface JournalLineRecord {
  id: string;
  journal_entry_id: string;
  account_id: string;
  branch_id: string | null;
  debit_paisa: number;
  credit_paisa: number;
  description: string | null;
  line_order: number;
  account?: { id: string; code: string; name: string; type: string };
}

export interface JournalEntryRecord {
  id: string;
  tenant_id: string;
  branch_id: string | null;
  period_id: string | null;
  entry_number: string;
  entry_date: string;
  source: string;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'POSTED' | 'REJECTED' | 'REVERSED';
  reference_type: string | null;
  reference_id: string | null;
  description: string;
  total_debit_paisa: number;
  total_credit_paisa: number;
  reversed_entry_id: string | null;
  is_compensating: boolean;
  approved_by: string | null;
  approved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  posted_at: string | null;
  created_at: string;
  branch?: { id: string; name: string; code: string } | null;
  period?: { id: string; name: string; status: 'OPEN' | 'CLOSED' } | null;
  lines: JournalLineRecord[];
}

export interface AccountingPeriodRecord {
  id: string;
  tenant_id: string;
  year: number;
  month: number;
  name: string;
  start_date: string;
  end_date: string;
  status: 'OPEN' | 'CLOSED';
  closed_by: string | null;
  closed_at: string | null;
  notes: string | null;
  _count?: { journal_entries: number };
}

export interface TrialBalanceResponse {
  period: { startDate: string | null; asOfDate: string; branchId: string | null };
  rows: Array<{
    accountId: string;
    code: string;
    name: string;
    type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
    normalBalance: 'DEBIT' | 'CREDIT';
    debitPaisa: number;
    creditPaisa: number;
    netBalancePaisa: number;
    closingDebitPaisa: number;
    closingCreditPaisa: number;
  }>;
  totalDebitsPaisa: number;
  totalCreditsPaisa: number;
  totalClosingDebitPaisa: number;
  totalClosingCreditPaisa: number;
  isBalanced: boolean;
}

export interface GeneralLedgerResponse {
  account: {
    id: string;
    code: string;
    name: string;
    type: string;
    normalBalance: 'DEBIT' | 'CREDIT';
  } | null;
  openingBalancePaisa: number;
  periodDebitPaisa: number;
  periodCreditPaisa: number;
  closingBalancePaisa: number;
  entries: Array<{
    id: string;
    journalEntryId: string;
    entryNumber: string;
    entryDate: string;
    source: string;
    status: string;
    accountId?: string;
    accountCode?: string;
    accountName?: string;
    description: string;
    debitPaisa: number;
    creditPaisa: number;
    runningBalancePaisa: number | null;
  }>;
  meta: PaginationMeta;
}

export interface DoubleEntryPnlResponse {
  period: { startDate: string | null; endDate: string | null; branchId: string | null };
  revenueAccounts: Array<{
    accountId: string;
    code: string;
    name: string;
    systemKey: string | null;
    amountPaisa: number;
  }>;
  netRevenuePaisa: number;
  cogsAccounts: Array<{ accountId: string; code: string; name: string; amountPaisa: number }>;
  cogsPaisa: number;
  grossProfitPaisa: number;
  grossMarginPercent: number;
  operatingExpenseAccounts: Array<{
    accountId: string;
    code: string;
    name: string;
    amountPaisa: number;
  }>;
  operatingExpensesPaisa: number;
  netProfitPaisa: number;
  netMarginPercent: number;
}

export interface BalanceSheetResponse {
  asOfDate: string;
  branchId: string | null;
  assets: Array<{ accountId: string; code: string; name: string; balancePaisa: number }>;
  totalAssetsPaisa: number;
  liabilities: Array<{ accountId: string; code: string; name: string; balancePaisa: number }>;
  totalLiabilitiesPaisa: number;
  equity: Array<{ accountId: string; code: string; name: string; balancePaisa: number }>;
  currentNetIncomePaisa: number;
  totalEquityPaisa: number;
  totalLiabilitiesAndEquityPaisa: number;
  isBalanced: boolean;
}

export interface CashFlowSummaryResponse {
  period: { startDate: string | null; endDate: string | null; branchId: string | null };
  openingCashPaisa: number;
  totalInflowsPaisa: number;
  totalOutflowsPaisa: number;
  operatingNetPaisa: number;
  financingAndOtherNetPaisa: number;
  netCashChangePaisa: number;
  closingCashPaisa: number;
  breakdownBySource: Array<{
    source: string;
    inflowPaisa: number;
    outflowPaisa: number;
    netPaisa: number;
  }>;
}

export interface BankStatementLineRecord {
  id: string;
  statement_id: string;
  line_number: number;
  tx_date: string;
  description: string;
  reference: string | null;
  debit_paisa: number;
  credit_paisa: number;
  balance_paisa: number | null;
  status: 'UNMATCHED' | 'MATCHED' | 'EXCLUDED';
  matched_account_tx_id: string | null;
  matched_journal_entry_id: string | null;
  notes: string | null;
}

export interface BankReconciliationRecord {
  id: string;
  money_account_id: string;
  statement_id: string;
  reconciliation_date: string;
  statement_ending_balance_paisa: number;
  book_balance_paisa: number;
  matched_count: number;
  unmatched_statement_count: number;
  difference_paisa: number;
  status: 'IN_PROGRESS' | 'COMPLETED';
  notes: string | null;
  completed_at: string | null;
}

export interface BankStatementRecord {
  id: string;
  money_account_id: string;
  statement_name: string;
  file_name: string;
  period_start: string;
  period_end: string;
  opening_balance_paisa: number;
  closing_balance_paisa: number;
  total_lines: number;
  matched_lines: number;
  status: 'IMPORTED' | 'RECONCILING' | 'RECONCILED';
  created_at: string;
  money_account?: {
    id: string;
    name: string;
    type: MoneyAccountType;
    current_balance_paisa: number;
  };
  lines?: BankStatementLineRecord[];
  reconciliations?: BankReconciliationRecord[];
}

export interface BankStatementDetailResponse {
  statement: BankStatementRecord & { lines: BankStatementLineRecord[] };
  bookTransactions: Array<AccountTransaction & { isMatchedToThisStatement: boolean }>;
}

// ================= SOCIAL COMMERCE, COURIERS & COD (PHASE 29) =================

export interface PublicCatalogProduct {
  id: string;
  name: string;
  description: string | null;
  sku: string;
  sellingPricePaisa: number;
  mrpPaisa: number | null;
  vatRatePercent: number;
  imageUrl: string | null;
  isBundle: boolean;
  availableQty: number;
  inStock: boolean;
  category: { id: string; name: string } | null;
  brand: { id: string; name: string } | null;
  unit: { id: string; name: string; code: string };
  variants: Array<{
    id: string;
    name: string;
    sku: string;
    sellingPricePaisa: number;
    attributes: Record<string, unknown>;
  }>;
}

export interface PublicCatalogResponse {
  shop: {
    name: string;
    slug: string;
    currency: string;
    vatRatePercent: number;
    branches: Array<{
      id: string;
      name: string;
      code: string;
      isMain: boolean;
      address: string | null;
    }>;
  };
  categories: Array<{ id: string; name: string }>;
  items: PublicCatalogProduct[];
  meta: PaginationMeta;
}

export interface PublicOrderSubmitted {
  orderNumber: string;
  publicToken: string;
  status: 'PENDING' | 'CONFIRMED' | 'INVOICED' | 'CANCELLED';
  shopName: string;
  shopSlug: string;
  currency: string;
  subtotalPaisa: number;
  vatPaisa: number;
  deliveryChargePaisa: number;
  totalPaisa: number;
  createdAt: string;
  items: Array<{
    productName: string;
    sku: string;
    quantity: number;
    unitPricePaisa: number;
    vatPaisa: number;
    totalPaisa: number;
  }>;
}

export interface PublicOrderStatusResponse {
  orderNumber: string;
  status: 'PENDING' | 'CONFIRMED' | 'INVOICED' | 'CANCELLED';
  isCod: boolean;
  shop: { name: string; slug: string; currency: string };
  branch: { name: string; code: string };
  customerName: string;
  maskedPhone: string;
  subtotalPaisa: number;
  discountPaisa: number;
  deliveryChargePaisa: number;
  vatPaisa: number;
  totalPaisa: number;
  createdAt: string;
  items: Array<{
    productName: string;
    sku: string;
    quantity: number;
    unitPricePaisa: number;
    totalPaisa: number;
  }>;
  shipment: {
    shipmentNumber: string;
    providerCode: string;
    trackingCode: string;
    status: 'PENDING' | 'PICKED' | 'IN_TRANSIT' | 'DELIVERED' | 'RETURNED';
    deliveredAt: string | null;
    returnedAt: string | null;
  } | null;
}

export interface OnlineOrderItemRecord {
  id: string;
  product_id: string;
  variant_id: string | null;
  product_name: string;
  sku: string;
  quantity: number;
  unit_price_paisa: number;
  discount_paisa: number;
  vat_rate_percent: number;
  vat_paisa: number;
  total_paisa: number;
}

export interface OnlineOrderRecord {
  id: string;
  tenant_id: string;
  branch_id: string;
  customer_id: string | null;
  sale_id: string | null;
  order_number: string;
  public_token: string;
  source: 'PUBLIC_CATALOG' | 'FACEBOOK' | 'INSTAGRAM' | 'WHATSAPP' | 'PHONE' | 'OTHER';
  status: 'PENDING' | 'CONFIRMED' | 'INVOICED' | 'CANCELLED';
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  delivery_address: string;
  delivery_area: string | null;
  notes: string | null;
  is_cod: boolean;
  subtotal_paisa: number;
  discount_paisa: number;
  delivery_charge_paisa: number;
  vat_paisa: number;
  total_paisa: number;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
  branch?: { id: string; name: string; code: string };
  customer?: { id: string; name: string; phone: string | null; current_due_paisa: number } | null;
  sale?: {
    id: string;
    invoice_number: string;
    status: string;
    total_paisa: number;
    paid_paisa: number;
    due_paisa: number;
  } | null;
  items: OnlineOrderItemRecord[];
  shipments?: Array<{
    id: string;
    shipment_number: string;
    provider_code: string;
    tracking_code: string;
    status: string;
    cod_status: string;
    cod_expected_paisa: number;
    cod_collected_paisa: number;
    cod_remitted_paisa: number;
    dispute_status: string;
  }>;
}

export interface CourierProviderRecord {
  providerCode: string;
  displayName: string;
  isActive: boolean;
  supportsWebhook: boolean;
  defaultChargePaisa: number;
  hasWebhookSecret: boolean;
  configured: boolean;
}

export interface ShipmentEventRecord {
  id: string;
  status: 'PENDING' | 'PICKED' | 'IN_TRANSIT' | 'DELIVERED' | 'RETURNED';
  source: string;
  notes: string | null;
  occurred_at: string;
}

export interface ShipmentRecord {
  id: string;
  tenant_id: string;
  branch_id: string;
  online_order_id: string | null;
  sale_id: string | null;
  shipment_number: string;
  provider_code: string;
  tracking_code: string;
  recipient_name: string;
  recipient_phone: string;
  delivery_address: string;
  delivery_area: string | null;
  status: 'PENDING' | 'PICKED' | 'IN_TRANSIT' | 'DELIVERED' | 'RETURNED';
  cod_status:
    | 'NOT_APPLICABLE'
    | 'PENDING_COLLECTION'
    | 'COLLECTED'
    | 'PARTIALLY_REMITTED'
    | 'REMITTED'
    | 'DISPUTED'
    | 'CANCELLED';
  cod_expected_paisa: number;
  cod_collected_paisa: number;
  cod_remitted_paisa: number;
  courier_fee_paisa: number;
  dispute_status: 'NONE' | 'OPEN' | 'RESOLVED';
  dispute_reason: string | null;
  dispute_expected_paisa: number | null;
  dispute_actual_paisa: number | null;
  dispute_resolution: string | null;
  delivered_at: string | null;
  returned_at: string | null;
  rto_restocked_at: string | null;
  rto_sale_return_id: string | null;
  cod_remitted_at: string | null;
  notes: string | null;
  created_at: string;
  branch?: { id: string; name: string; code: string };
  online_order?: { id: string; order_number: string; source: string; status: string } | null;
  sale?: { id: string; invoice_number: string; status: string; due_paisa: number } | null;
  rto_sale_return?: { id: string; return_number: string; total_paisa: number } | null;
  events: ShipmentEventRecord[];
}

export interface CodReconciliationItem {
  id: string;
  shipmentNumber: string;
  providerCode: string;
  trackingCode: string;
  recipientName: string;
  recipientPhone: string;
  branch: { id: string; name: string; code: string };
  onlineOrder: { id: string; orderNumber: string } | null;
  sale: { id: string; invoiceNumber: string; duePaisa: number; totalPaisa: number } | null;
  status: ShipmentRecord['status'];
  codStatus: ShipmentRecord['cod_status'];
  disputeStatus: ShipmentRecord['dispute_status'];
  disputeReason: string | null;
  disputeResolution: string | null;
  codExpectedPaisa: number;
  codCollectedPaisa: number;
  codRemittedPaisa: number;
  courierFeePaisa: number;
  pendingCollectionPaisa: number;
  pendingRemittancePaisa: number;
  collectionVariancePaisa: number;
  remittanceVariancePaisa: number;
  hasMismatch: boolean;
  deliveredAt: string | null;
  codRemittedAt: string | null;
  createdAt: string;
}

export interface CodReconciliationResponse {
  summary: {
    totalShipments: number;
    totalExpectedPaisa: number;
    totalCollectedPaisa: number;
    totalRemittedPaisa: number;
    totalCourierFeePaisa: number;
    pendingCollectionPaisa: number;
    pendingRemittancePaisa: number;
    totalVariancePaisa: number;
    openDisputesCount: number;
  };
  items: CodReconciliationItem[];
  meta: PaginationMeta;
}

export interface CodRemittanceRecord {
  id: string;
  remittance_number: string;
  provider_code: string;
  reference_number: string | null;
  gross_cod_paisa: number;
  courier_fee_paisa: number;
  net_received_paisa: number;
  remitted_at: string;
  notes: string | null;
  branch?: { id: string; name: string; code: string } | null;
  money_account?: { id: string; name: string; type: MoneyAccountType };
  items: Array<{
    id: string;
    shipment_id: string;
    remitted_paisa: number;
    courier_fee_paisa: number;
    net_paisa: number;
    shipment?: { id: string; shipment_number: string; tracking_code: string };
  }>;
}

// ================= PHASE 30: CUSTOMER-FACING FEATURES & MESSAGING =================

export interface DigitalReceiptLinkRecord {
  id: string;
  saleId: string;
  isActive: boolean;
  expiresAt: string;
  revokedAt: string | null;
  lastAccessedAt: string | null;
  createdAt: string;
  token?: string;
  url?: string;
  qrSvg?: string;
}

export interface ReceiptFeedbackRecord {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: string;
}

export interface PublicDigitalReceipt {
  shop: {
    name: string;
    slug: string;
    currency: string;
  };
  branch: {
    name: string;
    code: string;
    address: string | null;
    phone: string | null;
  };
  invoice: {
    invoiceNumber: string;
    status: string;
    createdAt: string;
    cashierName: string;
    customerName: string;
    maskedCustomerPhone: string | null;
    subtotalPaisa: number;
    discountPaisa: number;
    vatPaisa: number;
    deliveryChargePaisa: number;
    totalPaisa: number;
    paidPaisa: number;
    duePaisa: number;
    changePaisa: number;
    notes: string | null;
    items: Array<{
      productName: string;
      sku: string;
      quantity: number;
      unitPricePaisa: number;
      discountPaisa: number;
      vatRatePercent: number;
      vatPaisa: number;
      totalPaisa: number;
      serialNumbers: string[];
    }>;
    payments: Array<{
      method: string;
      amountPaisa: number;
      referenceNumber: string | null;
    }>;
  };
  link: {
    expiresAt: string;
  };
  feedback: ReceiptFeedbackRecord | null;
}

export interface StatementLinkRecord {
  id: string;
  customerId: string;
  isActive: boolean;
  expiresAt: string;
  revokedAt: string | null;
  lastAccessedAt: string | null;
  createdAt: string;
  token?: string;
  url?: string;
  qrSvg?: string;
}

export interface PendingDueCollectionRecord {
  id: string;
  referenceCode: string;
  customerId?: string;
  customer?: {
    id: string;
    name: string;
    phone: string | null;
    current_due_paisa: number;
  };
  branch?: { id: string; name: string; code: string } | null;
  amountPaisa: number;
  paymentMethod: 'MOBILE_MONEY' | 'BANK' | 'CARD';
  providerName: string | null;
  payerReference: string | null;
  notes?: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  customerPaymentId?: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
}

export interface PublicCustomerStatement {
  shop: {
    name: string;
    slug: string;
    currency: string;
  };
  customer: {
    name: string;
    maskedPhone: string | null;
    currentDuePaisa: number;
    creditLimitPaisa: number | null;
    smsOptOut: boolean;
    whatsappOptOut: boolean;
  };
  period: {
    startDate: string | null;
    endDate: string | null;
  };
  summary: {
    openingBalancePaisa: number;
    totalChargesPaisa: number;
    totalCreditsPaisa: number;
    closingBalancePaisa: number;
  };
  aging: CustomerStatementData['aging'];
  entries: CustomerStatementData['entries'];
  pendingCollections: PendingDueCollectionRecord[];
  link: {
    expiresAt: string;
  };
}

export interface CustomerFeedbackItem {
  id: string;
  rating: number;
  comment: string | null;
  channel: string;
  createdAt: string;
  branch: { id: string; name: string; code: string };
  cashier: { id: string; name: string } | null;
  customer: { id: string; name: string } | null;
  sale: {
    id: string;
    invoiceNumber: string;
    totalPaisa: number;
    createdAt: string;
  };
}

export interface SatisfactionReportResponse {
  totalResponses: number;
  averageRating: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  positivePercent: number;
  neutralPercent: number;
  negativePercent: number;
  distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
  byBranch: Array<{
    branchId: string;
    branchName: string;
    count: number;
    averageRating: number;
  }>;
  byCashier: Array<{
    cashierId: string;
    cashierName: string;
    count: number;
    averageRating: number;
  }>;
  trend: Array<{
    date: string;
    count: number;
    averageRating: number;
  }>;
  recentComments: Array<{
    id: string;
    rating: number;
    comment: string | null;
    createdAt: string;
    invoiceNumber: string;
    branchName: string;
    cashierName: string | null;
    customerName: string;
  }>;
}

export interface MessagingProviderRecord {
  code: string;
  channel: 'SMS' | 'WHATSAPP';
  displayName: string;
  isMock: boolean;
}

export interface MessagingOptOutRecord {
  id: string;
  channel: 'SMS' | 'WHATSAPP';
  customerId: string | null;
  customerName: string | null;
  phoneMasked: string;
  reason: string | null;
  source: string;
  isActive: boolean;
  optedOutAt: string;
  optedInAt: string | null;
}

export interface MessageDispatchResult {
  skipped: boolean;
  reason: string | null;
  log: NotificationLogItem;
  receiptUrl?: string;
  statementUrl?: string | null;
}

// ================= PHASE 31: PUBLIC API, API KEYS & WEBHOOKS =================

export interface ApiKeyRecord {
  id: string;
  tenant_id: string;
  name: string;
  description: string | null;
  key_prefix: string;
  scopes: string[];
  rate_limit_per_minute: number;
  status: 'ACTIVE' | 'REVOKED';
  expires_at: string | null;
  last_used_at: string | null;
  last_used_ip: string | null;
  rotated_from_id: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateApiKeyResponse {
  apiKey: ApiKeyRecord;
  rawKey: string;
}

export interface RotateApiKeyResponse {
  apiKey: ApiKeyRecord;
  rawKey: string;
  rotatedFromId: string;
}

export interface WebhookEndpointRecord {
  id: string;
  tenant_id: string;
  name: string;
  url: string;
  events: string[];
  secret_prefix: string;
  is_active: boolean;
  max_retries: number;
  timeout_ms: number;
  last_triggered_at: string | null;
  last_success_at: string | null;
  last_failure_at: string | null;
  consecutive_failures: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateWebhookEndpointResponse {
  endpoint: WebhookEndpointRecord;
  signingSecret: string;
}

export interface RotateWebhookSecretResponse {
  endpoint: WebhookEndpointRecord;
  signingSecret: string;
}

export interface WebhookDeliveryRecord {
  id: string;
  tenant_id: string;
  webhook_endpoint_id: string;
  event_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'RETRYING' | 'DELIVERED' | 'FAILED';
  attempt_count: number;
  max_attempts: number;
  next_retry_at: string | null;
  last_attempt_at: string | null;
  delivered_at: string | null;
  response_status: number | null;
  response_body: string | null;
  error_message: string | null;
  duration_ms: number | null;
  manual_redelivery_count: number;
  created_at: string;
  updated_at: string;
  webhook_endpoint?: {
    id: string;
    name: string;
    url: string;
    is_active: boolean;
  };
}

// ================= PHASE 32: INSIGHTS & FRAUD SIGNALS =================

export interface AbcAnalysisItemRecord {
  productId: string;
  productName: string;
  sku: string;
  categoryName: string;
  quantitySold: number;
  netRevenuePaisa: number;
  cogsPaisa: number;
  grossProfitPaisa: number;
  rank: number;
  metricValue: number;
  sharePercent: number;
  cumulativePercent: number;
  abcClass: 'A' | 'B' | 'C';
  marginPercent: number;
}

export interface AbcClassSummaryRecord {
  abcClass: 'A' | 'B' | 'C';
  skuCount: number;
  skuSharePercent: number;
  metricTotal: number;
  metricSharePercent: number;
  netRevenuePaisa: number;
  grossProfitPaisa: number;
}

export interface AbcAnalysisResponse {
  metric: 'revenue' | 'profit' | 'quantity';
  aThresholdPct: number;
  bThresholdPct: number;
  totalMetricValue: number;
  totalNetRevenuePaisa: number;
  totalGrossProfitPaisa: number;
  items: AbcAnalysisItemRecord[];
  summaryByClass: AbcClassSummaryRecord[];
}

export interface MarginAnalysisResponse {
  minMarginPercent: number;
  summary: {
    skuCount: number;
    totalNetRevenuePaisa: number;
    totalCogsPaisa: number;
    totalGrossProfitPaisa: number;
    totalDiscountGivenPaisa: number;
    weightedMarginPercent: number;
    lowMarginCount: number;
    lossMakingCount: number;
  };
  categories: Array<{
    categoryName: string;
    skuCount: number;
    netRevenuePaisa: number;
    cogsPaisa: number;
    grossProfitPaisa: number;
    marginPercent: number;
  }>;
  items: Array<{
    productId: string;
    productName: string;
    sku: string;
    categoryName: string;
    quantitySold: number;
    returnedQuantity: number;
    grossRevenuePaisa: number;
    discountGivenPaisa: number;
    netRevenuePaisa: number;
    cogsPaisa: number;
    grossProfitPaisa: number;
    marginPercent: number;
    markupPercent: number;
    returnRatePercent: number;
    isLowMargin: boolean;
    isLossMaking: boolean;
  }>;
}

export interface StockAgingResponse {
  asOfDate: string;
  totalSkus: number;
  totalCostValuationPaisa: number;
  slowAndDeadValuePaisa: number;
  buckets: Array<{
    bucket: 'ACTIVE_0_30' | 'SLOW_31_60' | 'AGING_61_90' | 'DEAD_90_PLUS';
    label: string;
    skuCount: number;
    totalUnits: number;
    costValuationPaisa: number;
    retailValuationPaisa: number;
    shareOfValuePercent: number;
  }>;
  items: Array<{
    productId: string;
    productName: string;
    sku: string;
    categoryName: string;
    branchId: string;
    branchName: string;
    currentQuantity: number;
    costValuationPaisa: number;
    retailValuationPaisa: number;
    lastSoldAt: string | null;
    neverSold: boolean;
    daysSinceLastActivity: number;
    agingBucket: 'ACTIVE_0_30' | 'SLOW_31_60' | 'AGING_61_90' | 'DEAD_90_PLUS';
    velocityPerDay: number;
    estimatedDaysToClear: number | null;
  }>;
}

export interface BasketAnalysisResponse {
  totalBaskets: number;
  multiItemBaskets: number;
  rules: Array<{
    sourceProductId: string;
    sourceProductName: string;
    sourceSku: string;
    targetProductId: string;
    targetProductName: string;
    targetSku: string;
    coOccurrenceCount: number;
    sourceCount: number;
    targetCount: number;
    support: number;
    confidence: number;
    lift: number;
  }>;
}

export interface PosSuggestionItem {
  productId: string;
  productName: string;
  sku: string;
  sellingPricePaisa: number;
  currentQuantity: number;
  isAvailable: boolean;
  confidence: number;
  lift: number;
  coOccurrenceCount: number;
  basedOnProductNames: string[];
}

export interface DemandForecastResponse {
  asOfDate: string;
  lookbackDays: number;
  leadTimeDays: number;
  safetyDays: number;
  horizonDays: number;
  summary: {
    totalProducts: number;
    reorderNeededCount: number;
    criticalCount: number;
    highCount: number;
    totalEstimatedOrderCostPaisa: number;
  };
  items: Array<{
    productId: string;
    productName: string;
    sku: string;
    categoryName: string;
    currentStock: number;
    reorderPoint: number;
    lookbackTotalUnits: number;
    deseasonalizedDailyRate: number;
    projectedDailyDemand: number;
    forecastedHorizonDemand: number;
    daysOfStockRemaining: number | null;
    suggestedOrderQty: number;
    estimatedOrderCostPaisa: number;
    urgency: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'OK';
    peakDayOfWeek: string;
    dayOfWeekIndices: number[];
  }>;
}

export interface CashierAnomaliesResponse {
  periodStart: string;
  periodEnd: string;
  businessHours: { startHour: number; endHour: number };
  thresholds: {
    voidRatePercent: number;
    voidMinCount: number;
    discountRatePercent: number;
    returnRatePercent: number;
    returnMinCount: number;
    cashVariancePaisa: number;
    afterHoursMinCount: number;
  };
  peerBaselines: {
    avgVoidRatePercent: number;
    avgDiscountRatePercent: number;
    avgReturnRatePercent: number;
    avgAbsShiftVariancePaisa: number;
    avgAfterHoursCount: number;
  };
  cashiers: Array<{
    cashierId: string;
    cashierName: string;
    cashierEmail: string;
    totalSalesCount: number;
    grossSalesPaisa: number;
    voidRatePercent: number;
    discountRatePercent: number;
    returnRatePercent: number;
    netShiftVariancePaisa: number;
    maxAbsShiftVariancePaisa: number;
    afterHoursSalesCount: number;
    riskScore: number;
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    signalsCount: number;
  }>;
  signals: Array<{
    cashierId: string;
    cashierName: string;
    cashierEmail: string;
    signalType: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    metricValue: number;
    thresholdValue: number;
    peerAverage: number;
    summary: string;
    evidence: Record<string, number | string>;
  }>;
}

export interface InsightAlertRuleRecord {
  id: string;
  tenantId: string;
  name: string;
  signalType: string;
  isEnabled: boolean;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  thresholdValue: number;
  thresholdUnit: 'PERCENT' | 'COUNT' | 'PAISA' | 'HOURS';
  lookbackDays: number;
  businessStartHour: number | null;
  businessEndHour: number | null;
  notifyEmail: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InsightAlertRecord {
  id: string;
  tenantId: string;
  ruleId: string | null;
  branchId: string | null;
  branchName: string | null;
  cashierId: string | null;
  cashierName: string | null;
  signalType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED';
  title: string;
  message: string;
  metricValue: number;
  thresholdValue: number;
  fingerprint: string;
  metadata: Record<string, unknown> | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

// ================= PHASE 33: SECURITY+, SESSIONS, APPROVALS & RETENTION =================

export interface TwoFactorStatusResponse {
  eligible: boolean;
  enabled: boolean;
  verifiedAt: string | null;
  remainingRecoveryCodesCount: number;
}

export interface TwoFactorSetupResponse {
  secret: string;
  otpauthUri: string;
  qrSvg: string;
}

export interface UserSessionItem {
  id: string;
  deviceName: string;
  userAgent: string | null;
  ipAddress: string | null;
  lastActiveAt: string;
  expiresAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
  createdAt: string;
  isActive: boolean;
  isCurrent: boolean;
}

export interface ApprovalRuleRecord {
  id: string;
  tenantId: string;
  name: string;
  actionType: import('@dokandesk/shared').ApprovalActionType;
  isEnabled: boolean;
  thresholdValue: number;
  thresholdOperator: import('@dokandesk/shared').ApprovalThresholdOperator;
  approverRoles: Role[];
  description: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalRequestRecord {
  id: string;
  tenantId: string;
  ruleId: string | null;
  rule: {
    id: string;
    name: string;
    thresholdValue: number;
    thresholdOperator: string;
  } | null;
  branchId: string | null;
  actionType: import('@dokandesk/shared').ApprovalActionType;
  status: import('@dokandesk/shared').ApprovalRequestStatus;
  entityType: string;
  entityId: string | null;
  title: string;
  reason: string | null;
  metricValue: number;
  thresholdValue: number;
  payload: Record<string, unknown>;
  beforeSnapshot: Record<string, unknown> | null;
  requestedBy: string;
  requester: { id: string; name: string; email: string; role: Role } | null;
  requestedAt: string;
  reviewedBy: string | null;
  reviewer: { id: string; name: string; email: string; role: Role } | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  executedAt: string | null;
  executionResult: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalNotificationRecord {
  id: string;
  approvalRequestId: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  approvalRequest: {
    id: string;
    actionType: string;
    status: string;
    title: string;
    metricValue: number;
  } | null;
}

export interface RetentionSettingsResponse {
  auditLogRetentionDays: number;
  notificationLogRetentionDays: number;
  sessionRetentionDays: number;
  inactiveCustomerRetentionDays: number | null;
  lastRetentionCleanupAt: string | null;
  stats: {
    totalAuditLogs: number;
    totalNotificationLogs: number;
    purgableNotificationLogs: number;
    purgableSessions: number;
  };
}

export interface TenantDeletionRequestRecord {
  id: string;
  tenantId: string;
  requestedBy: string;
  requester: { id: string; name: string; email: string; role: Role } | null;
  status: 'PENDING' | 'SCHEDULED' | 'CANCELLED' | 'COMPLETED';
  reason: string;
  gracePeriodDays: number;
  scheduledFor: string;
  exportGeneratedAt: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  completedBy: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
