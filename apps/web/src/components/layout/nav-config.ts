import { Permission } from '@dokandesk/shared';
import {
  ArrowLeftRight,
  Boxes,
  Building2,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  FileText,
  HandCoins,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  SlidersHorizontal,
  Tags,
  Truck,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  anyPermission?: readonly Permission[];
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Overview',
    items: [
      {
        label: 'Dashboard',
        to: '/',
        icon: LayoutDashboard,
      },
      {
        label: 'POS Terminal',
        to: '/pos',
        icon: ShoppingCart,
        anyPermission: [Permission.SALES_CREATE],
      },
    ],
  },
  {
    title: 'Sales & Shifts',
    items: [
      {
        label: 'Sales History',
        to: '/sales',
        icon: Receipt,
        anyPermission: [Permission.SALES_VIEW],
      },
      {
        label: 'Shifts & Register',
        to: '/shifts',
        icon: Clock,
        anyPermission: [Permission.SALES_SHIFT_MANAGE],
      },
    ],
  },
  {
    title: 'Customers & Dues',
    items: [
      {
        label: 'Customers',
        to: '/customers',
        icon: Users,
        anyPermission: [Permission.CUSTOMERS_VIEW],
      },
      {
        label: 'Due Aging',
        to: '/customers/aging',
        icon: HandCoins,
        anyPermission: [Permission.CUSTOMERS_VIEW],
      },
    ],
  },
  {
    title: 'Purchasing',
    items: [
      {
        label: 'Suppliers & Payables',
        to: '/purchasing/suppliers',
        icon: Truck,
        anyPermission: [Permission.PURCHASING_VIEW],
      },
      {
        label: 'Purchase Invoices',
        to: '/purchasing/invoices',
        icon: FileText,
        anyPermission: [Permission.PURCHASING_VIEW],
      },
    ],
  },
  {
    title: 'Catalog',
    items: [
      {
        label: 'Products',
        to: '/catalog/products',
        icon: Package,
        anyPermission: [Permission.CATALOG_VIEW, Permission.CATALOG_MANAGE],
      },
      {
        label: 'Categories & Units',
        to: '/catalog/metadata',
        icon: Tags,
        anyPermission: [Permission.CATALOG_VIEW, Permission.CATALOG_MANAGE],
      },
      {
        label: 'CSV Import / Export',
        to: '/catalog/import',
        icon: FileSpreadsheet,
        anyPermission: [Permission.CATALOG_MANAGE],
      },
    ],
  },
  {
    title: 'Inventory',
    items: [
      {
        label: 'Stock Levels',
        to: '/inventory/levels',
        icon: Boxes,
        anyPermission: [Permission.INVENTORY_VIEW],
      },
      {
        label: 'Stock Movements',
        to: '/inventory/movements',
        icon: ClipboardList,
        anyPermission: [Permission.INVENTORY_VIEW],
      },
      {
        label: 'Adjustments & Transfers',
        to: '/inventory/operations',
        icon: ArrowLeftRight,
        anyPermission: [
          Permission.INVENTORY_VIEW,
          Permission.INVENTORY_ADJUST,
          Permission.INVENTORY_TRANSFER,
        ],
      },
    ],
  },
  {
    title: 'Settings',
    items: [
      {
        label: 'Shop Profile',
        to: '/settings/shop',
        icon: Settings,
        anyPermission: [Permission.SETTINGS_VIEW, Permission.SETTINGS_MANAGE],
      },
      {
        label: 'Staff & Roles',
        to: '/settings/users',
        icon: Users,
        anyPermission: [Permission.USERS_VIEW, Permission.USERS_MANAGE],
      },
      {
        label: 'Branches',
        to: '/settings/branches',
        icon: Building2,
        anyPermission: [Permission.BRANCHES_VIEW, Permission.BRANCHES_MANAGE],
      },
    ],
  },
];

export function filterNavGroupsByPermissions(
  groups: NavGroup[],
  hasAnyPermission: (perms: readonly Permission[]) => boolean,
): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => !item.anyPermission || hasAnyPermission(item.anyPermission),
      ),
    }))
    .filter((group) => group.items.length > 0);
}

export const SETTINGS_ICON_FALLBACK = SlidersHorizontal;
