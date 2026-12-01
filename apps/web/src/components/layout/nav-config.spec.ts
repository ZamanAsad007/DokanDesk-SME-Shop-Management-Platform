import { describe, expect, it } from 'vitest';
import { getRolePermissions, Role, type Permission } from '@dokandesk/shared';
import { NAV_GROUPS, filterNavGroupsByPermissions } from './nav-config';

function labelsForRole(role: Role): string[] {
  const perms = getRolePermissions(role);
  const groups = filterNavGroupsByPermissions(NAV_GROUPS, (required: readonly Permission[]) =>
    required.some((p) => perms.includes(p)),
  );
  return groups.flatMap((g) => g.items.map((item) => item.label));
}

describe('Permission-aware navigation filtering', () => {
  it('shows all catalog, inventory, POS, and settings routes to OWNER', () => {
    const labels = labelsForRole(Role.OWNER);
    expect(labels).toContain('Dashboard');
    expect(labels).toContain('POS Terminal');
    expect(labels).toContain('Products');
    expect(labels).toContain('CSV Import / Export');
    expect(labels).toContain('Stock Levels');
    expect(labels).toContain('Shop Profile');
    expect(labels).toContain('Staff & Roles');
    expect(labels).toContain('Branches');
  });

  it('allows CASHIER to access POS Terminal and Products while hiding inventory and settings', () => {
    const labels = labelsForRole(Role.CASHIER);
    expect(labels).toContain('Dashboard');
    expect(labels).toContain('POS Terminal');
    expect(labels).toContain('Products');
    expect(labels).not.toContain('CSV Import / Export');
    expect(labels).not.toContain('Stock Levels');
    expect(labels).not.toContain('Shop Profile');
    expect(labels).not.toContain('Staff & Roles');
  });

  it('allows STOREKEEPER to manage catalog and inventory without POS or settings access', () => {
    const labels = labelsForRole(Role.STOREKEEPER);
    expect(labels).not.toContain('POS Terminal');
    expect(labels).toContain('Products');
    expect(labels).toContain('CSV Import / Export');
    expect(labels).toContain('Stock Levels');
    expect(labels).toContain('Adjustments & Transfers');
    expect(labels).not.toContain('Shop Profile');
    expect(labels).not.toContain('Staff & Roles');
  });
});
