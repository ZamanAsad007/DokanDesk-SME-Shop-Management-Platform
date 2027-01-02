import { Permission } from '@dokandesk/shared';
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Boxes,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Factory,
  FileSpreadsheet,
  FileText,
  HandCoins,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  Package,
  Percent,
  QrCode,
  Receipt,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Tags,
  Truck,
  UserCheck,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  labelKey?: string;
  to: string;
  icon: LucideIcon;
  anyPermission?: readonly Permission[];
  requireSuperAdmin?: boolean;
}

export interface NavGroup {
  title: string;
  titleKey?: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Overview',
    titleKey: 'nav.groups.overview',
    items: [
      {
        label: 'Dashboard',
        labelKey: 'nav.items.dashboard',
        to: '/',
        icon: LayoutDashboard,
      },
      {
        label: 'POS Terminal',
        labelKey: 'nav.items.posTerminal',
        to: '/pos',
        icon: ShoppingCart,
        anyPermission: [Permission.SALES_CREATE],
      },
      {
        label: 'Reports Hub',
        labelKey: 'nav.items.reportsHub',
        to: '/reports',
        icon: BarChart3,
        anyPermission: [
          Permission.REPORTS_ALL,
          Permission.REPORTS_FINANCIAL,
          Permission.REPORTS_STOCK,
          Permission.REPORTS_OWN_SHIFT,
        ],
      },
      {
        label: 'Insights & Fraud Signals',
        labelKey: 'nav.items.insights',
        to: '/insights',
        icon: Sparkles,
        anyPermission: [
          Permission.INSIGHTS_VIEW,
          Permission.REPORTS_ALL,
          Permission.REPORTS_FINANCIAL,
          Permission.REPORTS_STOCK,
        ],
      },
      {
        label: 'Approvals Inbox',
        labelKey: 'nav.items.approvals',
        to: '/approvals',
        icon: ClipboardCheck,
      },
    ],
  },
  {
    title: 'Finance & Accounts',
    titleKey: 'nav.groups.finance',
    items: [
      {
        label: 'Expenses',
        labelKey: 'nav.items.expenses',
        to: '/accounts/expenses',
        icon: Wallet,
        anyPermission: [Permission.EXPENSES_VIEW, Permission.EXPENSES_MANAGE],
      },
      {
        label: 'Money Accounts',
        labelKey: 'nav.items.moneyAccounts',
        to: '/accounts',
        icon: Landmark,
        anyPermission: [Permission.ACCOUNTS_VIEW, Permission.ACCOUNTS_MANAGE],
      },
      {
        label: 'Cash Book & P&L',
        labelKey: 'nav.items.cashBook',
        to: '/accounts/cash-book',
        icon: BookOpen,
        anyPermission: [Permission.ACCOUNTS_VIEW],
      },
      {
        label: 'Chart of Accounts',
        labelKey: 'nav.items.chartOfAccounts',
        to: '/accounting/chart-of-accounts',
        icon: Layers,
        anyPermission: [Permission.ACCOUNTS_VIEW, Permission.ACCOUNTING_JOURNAL],
      },
      {
        label: 'Journal Entries',
        labelKey: 'nav.items.journalEntries',
        to: '/accounting/journal',
        icon: FileText,
        anyPermission: [Permission.ACCOUNTS_VIEW, Permission.ACCOUNTING_JOURNAL],
      },
      {
        label: 'Financial Statements',
        labelKey: 'nav.items.financialStatements',
        to: '/accounting/reports',
        icon: FileSpreadsheet,
        anyPermission: [
          Permission.ACCOUNTS_VIEW,
          Permission.ACCOUNTING_JOURNAL,
          Permission.REPORTS_FINANCIAL,
          Permission.REPORTS_ALL,
        ],
      },
      {
        label: 'Accounting Periods',
        labelKey: 'nav.items.accountingPeriods',
        to: '/accounting/periods',
        icon: ClipboardCheck,
        anyPermission: [
          Permission.ACCOUNTS_VIEW,
          Permission.ACCOUNTING_JOURNAL,
          Permission.ACCOUNTING_CLOSE_PERIOD,
        ],
      },
      {
        label: 'Bank Reconciliation',
        labelKey: 'nav.items.bankReconciliation',
        to: '/accounting/reconciliation',
        icon: ArrowLeftRight,
        anyPermission: [Permission.ACCOUNTS_MANAGE, Permission.ACCOUNTING_JOURNAL],
      },
    ],
  },
  {
    title: 'Sales & Shifts',
    titleKey: 'nav.groups.sales',
    items: [
      {
        label: 'Sales History',
        labelKey: 'nav.items.salesHistory',
        to: '/sales',
        icon: Receipt,
        anyPermission: [Permission.SALES_VIEW],
      },
      {
        label: 'Shifts & Register',
        labelKey: 'nav.items.shifts',
        to: '/shifts',
        icon: Clock,
        anyPermission: [Permission.SALES_SHIFT_MANAGE],
      },
      {
        label: 'Warranty Desk',
        labelKey: 'nav.items.warrantyDesk',
        to: '/warranty',
        icon: ShieldAlert,
        anyPermission: [Permission.WARRANTY_VIEW, Permission.WARRANTY_MANAGE],
      },
    ],
  },
  {
    title: 'Social Commerce',
    titleKey: 'nav.groups.commerce',
    items: [
      {
        label: 'Online Orders',
        labelKey: 'nav.items.onlineOrders',
        to: '/commerce/orders',
        icon: ShoppingBag,
        anyPermission: [Permission.COMMERCE_VIEW, Permission.COMMERCE_MANAGE],
      },
      {
        label: 'Courier Shipments',
        labelKey: 'nav.items.courierShipments',
        to: '/commerce/shipments',
        icon: Truck,
        anyPermission: [Permission.COMMERCE_VIEW, Permission.COURIER_MANAGE],
      },
      {
        label: 'COD Reconciliation',
        labelKey: 'nav.items.codReconciliation',
        to: '/commerce/cod',
        icon: HandCoins,
        anyPermission: [Permission.COMMERCE_VIEW, Permission.COD_RECONCILE],
      },
    ],
  },
  {
    title: 'Customers & Dues',
    titleKey: 'nav.groups.customers',
    items: [
      {
        label: 'Customers',
        labelKey: 'nav.items.customers',
        to: '/customers',
        icon: Users,
        anyPermission: [Permission.CUSTOMERS_VIEW],
      },
      {
        label: 'Due Aging',
        labelKey: 'nav.items.dueAging',
        to: '/customers/aging',
        icon: HandCoins,
        anyPermission: [Permission.CUSTOMERS_VIEW],
      },
      {
        label: 'Pending Due Payments',
        labelKey: 'nav.items.pendingCollections',
        to: '/customers/pending-collections',
        icon: ClipboardCheck,
        anyPermission: [Permission.CUSTOMERS_VIEW, Permission.DUES_COLLECT],
      },
      {
        label: 'Satisfaction Report',
        labelKey: 'nav.items.customerSatisfaction',
        to: '/customers/satisfaction',
        icon: Sparkles,
        anyPermission: [Permission.CUSTOMERS_VIEW, Permission.REPORTS_ALL],
      },
      {
        label: 'Customer Groups',
        labelKey: 'nav.items.customerGroups',
        to: '/b2b/customer-groups',
        icon: Layers,
        anyPermission: [Permission.PRICELISTS_MANAGE],
      },
    ],
  },
  {
    title: 'Wholesale & B2B',
    titleKey: 'nav.groups.b2b',
    items: [
      {
        label: 'Quotations',
        labelKey: 'nav.items.quotations',
        to: '/b2b/quotations',
        icon: FileText,
        anyPermission: [Permission.QUOTES_MANAGE, Permission.ORDERS_MANAGE],
      },
      {
        label: 'Sales Orders',
        labelKey: 'nav.items.salesOrders',
        to: '/b2b/orders',
        icon: ClipboardCheck,
        anyPermission: [Permission.ORDERS_MANAGE],
      },
      {
        label: 'Delivery Challans',
        labelKey: 'nav.items.deliveryChallans',
        to: '/b2b/challans',
        icon: Truck,
        anyPermission: [Permission.ORDERS_MANAGE],
      },
      {
        label: 'Price Lists',
        labelKey: 'nav.items.priceLists',
        to: '/b2b/price-lists',
        icon: Tags,
        anyPermission: [Permission.PRICELISTS_MANAGE],
      },
    ],
  },
  {
    title: 'Purchasing',
    titleKey: 'nav.groups.purchasing',
    items: [
      {
        label: 'Suppliers & Payables',
        labelKey: 'nav.items.suppliers',
        to: '/purchasing/suppliers',
        icon: Truck,
        anyPermission: [Permission.PURCHASING_VIEW],
      },
      {
        label: 'Purchase Invoices',
        labelKey: 'nav.items.purchaseInvoices',
        to: '/purchasing/invoices',
        icon: FileText,
        anyPermission: [Permission.PURCHASING_VIEW],
      },
    ],
  },
  {
    title: 'Catalog',
    titleKey: 'nav.groups.catalog',
    items: [
      {
        label: 'Products',
        labelKey: 'nav.items.products',
        to: '/catalog/products',
        icon: Package,
        anyPermission: [Permission.CATALOG_VIEW, Permission.CATALOG_MANAGE],
      },
      {
        label: 'Categories & Units',
        labelKey: 'nav.items.categoriesUnits',
        to: '/catalog/metadata',
        icon: Tags,
        anyPermission: [Permission.CATALOG_VIEW, Permission.CATALOG_MANAGE],
      },
      {
        label: 'CSV Import / Export',
        labelKey: 'nav.items.csvImportExport',
        to: '/catalog/import',
        icon: FileSpreadsheet,
        anyPermission: [Permission.CATALOG_MANAGE],
      },
      {
        label: 'Promotions',
        labelKey: 'nav.items.promotions',
        to: '/promotions',
        icon: Sparkles,
        anyPermission: [Permission.PROMOTIONS_MANAGE, Permission.CATALOG_VIEW],
      },
      {
        label: 'Bundles & Kits',
        labelKey: 'nav.items.bundles',
        to: '/bundles',
        icon: Percent,
        anyPermission: [Permission.PROMOTIONS_MANAGE, Permission.CATALOG_VIEW],
      },
    ],
  },
  {
    title: 'Inventory',
    titleKey: 'nav.groups.inventory',
    items: [
      {
        label: 'Stock Levels',
        labelKey: 'nav.items.stockLevels',
        to: '/inventory/levels',
        icon: Boxes,
        anyPermission: [Permission.INVENTORY_VIEW],
      },
      {
        label: 'Stock Movements',
        labelKey: 'nav.items.stockMovements',
        to: '/inventory/movements',
        icon: ClipboardList,
        anyPermission: [Permission.INVENTORY_VIEW],
      },
      {
        label: 'Adjustments & Transfers',
        labelKey: 'nav.items.adjustmentsTransfers',
        to: '/inventory/operations',
        icon: ArrowLeftRight,
        anyPermission: [
          Permission.INVENTORY_VIEW,
          Permission.INVENTORY_ADJUST,
          Permission.INVENTORY_TRANSFER,
        ],
      },
      {
        label: 'Serial / IMEI Registry',
        labelKey: 'nav.items.serialRegistry',
        to: '/inventory/serials',
        icon: QrCode,
        anyPermission: [Permission.INVENTORY_VIEW],
      },
      {
        label: 'Production & Recipes',
        labelKey: 'nav.items.production',
        to: '/inventory/production',
        icon: Factory,
        anyPermission: [Permission.PRODUCTION_VIEW, Permission.PRODUCTION_MANAGE],
      },
    ],
  },
  {
    title: 'Settings',
    titleKey: 'nav.groups.settings',
    items: [
      {
        label: 'Shop Profile',
        labelKey: 'nav.items.shopProfile',
        to: '/settings/shop',
        icon: Settings,
        anyPermission: [Permission.SETTINGS_VIEW, Permission.SETTINGS_MANAGE],
      },
      {
        label: 'Staff & Payroll',
        labelKey: 'nav.items.hrPayroll',
        to: '/hr',
        icon: UserCheck,
        anyPermission: [Permission.HR_VIEW, Permission.HR_ATTENDANCE, Permission.HR_PAYROLL],
      },
      {
        label: 'Staff & Roles',
        labelKey: 'nav.items.staffRoles',
        to: '/settings/users',
        icon: Users,
        anyPermission: [Permission.USERS_VIEW, Permission.USERS_MANAGE],
      },
      {
        label: 'Branches',
        labelKey: 'nav.items.branches',
        to: '/settings/branches',
        icon: Building2,
        anyPermission: [Permission.BRANCHES_VIEW, Permission.BRANCHES_MANAGE],
      },
      {
        label: 'Audit Logs',
        labelKey: 'nav.items.auditLogs',
        to: '/settings/audit-logs',
        icon: ShieldCheck,
        anyPermission: [Permission.AUDIT_VIEW],
      },
      {
        label: 'Jobs & Reconciliation',
        labelKey: 'nav.items.jobsReconciliation',
        to: '/settings/jobs',
        icon: Activity,
        anyPermission: [Permission.SETTINGS_VIEW, Permission.REPORTS_ALL],
      },
      {
        label: 'API Keys & Webhooks',
        labelKey: 'nav.items.apiKeysWebhooks',
        to: '/settings/integrations',
        icon: KeyRound,
        anyPermission: [Permission.API_KEYS_MANAGE, Permission.WEBHOOKS_MANAGE],
      },
      {
        label: 'Security & 2FA',
        labelKey: 'nav.items.securitySettings',
        to: '/settings/security',
        icon: ShieldAlert,
      },
    ],
  },
  {
    title: 'Platform Admin',
    titleKey: 'nav.groups.platformAdmin',
    items: [
      {
        label: 'Super-Admin Console',
        labelKey: 'nav.items.superAdmin',
        to: '/super-admin',
        icon: ShieldCheck,
        requireSuperAdmin: true,
      },
    ],
  },
];

export function filterNavGroupsByPermissions(
  groups: NavGroup[],
  hasAnyPermission: (perms: readonly Permission[]) => boolean,
  isSuperAdmin = false,
): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          (!item.requireSuperAdmin || isSuperAdmin) &&
          (!item.anyPermission || hasAnyPermission(item.anyPermission)),
      ),
    }))
    .filter((group) => group.items.length > 0);
}

export const SETTINGS_ICON_FALLBACK = SlidersHorizontal;
