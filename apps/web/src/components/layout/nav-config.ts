import { Permission } from '@dokandesk/shared';
import {
  ArrowLeftRight,
  Boxes,
  Building2,
  ClipboardList,
  FileSpreadsheet,
  LayoutDashboard,
  Package,
  Settings,
  ShoppingCart,
  SlidersHorizontal,
  Tags,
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
