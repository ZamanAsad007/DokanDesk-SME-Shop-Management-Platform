import type { Permission, Role } from '@dokandesk/shared';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
}

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  currency: string;
  vatRatePercent: number;
  allowNegativeStock: boolean;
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
  permissions: readonly Permission[];
  branches?: BranchSummary[];
}

export interface AuthResponse {
  tenant: TenantSummary;
  branch?: BranchSummary;
  user: AuthUser;
  tokens: AuthTokens;
}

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
  isActive: boolean;
  category: { id: string; name: string } | null;
  brand: { id: string; name: string } | null;
  unit: { id: string; name: string; code: string };
  variantsCount: number;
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
  | 'OPENING';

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
  credit_limit_paisa: number | null;
  opening_due_paisa: number;
  current_due_paisa: number;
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
  totalAdvanceCreditPaisa: number;
  customers: Array<{
    customerId: string;
    name: string;
    phone: string | null;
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
