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
  page: number;
  limit: number;
  total: number;
  totalPages: number;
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
}

export interface ShiftSummary {
  id: string;
  branch_id: string;
  cashier_id: string;
  status: 'OPEN' | 'CLOSED';
  opening_float_paisa: number;
  opened_at: string;
  closed_at: string | null;
  notes: string | null;
  branch?: { id: string; name: string; code: string };
  cashier?: { id: string; name: string; role: Role };
}
