import { describe, it, expect } from 'vitest';
import {
  Role,
  Permission,
  ROLE_PERMISSIONS,
  hasPermission,
  hasAllPermissions,
  hasAnyPermission,
  getRolePermissions,
} from './permissions.js';

describe('RBAC Permissions Matrix', () => {
  it('Owner has all permissions', () => {
    const allPermissions = Object.values(Permission);
    for (const permission of allPermissions) {
      expect(hasPermission(Role.OWNER, permission)).toBe(true);
    }
  });

  it('Cashier can create sales and collect dues but cannot view audit logs or manage settings', () => {
    expect(hasPermission(Role.CASHIER, Permission.SALES_CREATE)).toBe(true);
    expect(hasPermission(Role.CASHIER, Permission.DUES_COLLECT)).toBe(true);
    expect(hasPermission(Role.CASHIER, Permission.AUDIT_VIEW)).toBe(false);
    expect(hasPermission(Role.CASHIER, Permission.SETTINGS_MANAGE)).toBe(false);
    expect(hasPermission(Role.CASHIER, Permission.INVENTORY_ADJUST)).toBe(false);
  });

  it('Accountant has financial reports and accounts permissions but cannot create sales', () => {
    expect(hasPermission(Role.ACCOUNTANT, Permission.REPORTS_FINANCIAL)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.ACCOUNTS_MANAGE)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.SALES_CREATE)).toBe(false);
  });

  it('Storekeeper can adjust inventory and receive purchases but cannot view prices', () => {
    expect(hasPermission(Role.STOREKEEPER, Permission.INVENTORY_ADJUST)).toBe(true);
    expect(hasPermission(Role.STOREKEEPER, Permission.PURCHASING_RECEIVE)).toBe(true);
    expect(hasPermission(Role.STOREKEEPER, Permission.CATALOG_PRICING_VIEW)).toBe(false);
  });

  it('hasAllPermissions checks all required permissions correctly', () => {
    expect(
      hasAllPermissions(Role.CASHIER, [Permission.SALES_CREATE, Permission.DUES_COLLECT]),
    ).toBe(true);

    expect(
      hasAllPermissions(Role.CASHIER, [Permission.SALES_CREATE, Permission.SETTINGS_MANAGE]),
    ).toBe(false);
  });

  it('hasAnyPermission returns true if at least one permission matches', () => {
    expect(
      hasAnyPermission(Role.CASHIER, [Permission.SETTINGS_MANAGE, Permission.SALES_CREATE]),
    ).toBe(true);

    expect(
      hasAnyPermission(Role.CASHIER, [Permission.SETTINGS_MANAGE, Permission.AUDIT_VIEW]),
    ).toBe(false);
  });

  it('Manager has promotions management permission while Cashier does not', () => {
    expect(hasPermission(Role.MANAGER, Permission.PROMOTIONS_MANAGE)).toBe(true);
    expect(hasPermission(Role.CASHIER, Permission.PROMOTIONS_MANAGE)).toBe(false);
  });

  it('Manager and Storekeeper can manage production while Accountant can only view and Cashier cannot access', () => {
    expect(hasPermission(Role.MANAGER, Permission.PRODUCTION_MANAGE)).toBe(true);
    expect(hasPermission(Role.STOREKEEPER, Permission.PRODUCTION_MANAGE)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.PRODUCTION_VIEW)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.PRODUCTION_MANAGE)).toBe(false);
    expect(hasPermission(Role.CASHIER, Permission.PRODUCTION_VIEW)).toBe(false);
  });

  it('Manager has HR attendance & payroll, Accountant has HR payroll, Storekeeper has HR attendance, Cashier has none', () => {
    expect(hasPermission(Role.MANAGER, Permission.HR_ATTENDANCE)).toBe(true);
    expect(hasPermission(Role.MANAGER, Permission.HR_PAYROLL)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.HR_PAYROLL)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.HR_ATTENDANCE)).toBe(false);
    expect(hasPermission(Role.STOREKEEPER, Permission.HR_ATTENDANCE)).toBe(true);
    expect(hasPermission(Role.STOREKEEPER, Permission.HR_PAYROLL)).toBe(false);
    expect(hasPermission(Role.CASHIER, Permission.HR_VIEW)).toBe(false);
  });

  it('Owner and Accountant can close accounting periods while Manager can manage journals only', () => {
    expect(hasPermission(Role.OWNER, Permission.ACCOUNTING_JOURNAL)).toBe(true);
    expect(hasPermission(Role.OWNER, Permission.ACCOUNTING_CLOSE_PERIOD)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.ACCOUNTING_JOURNAL)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.ACCOUNTING_CLOSE_PERIOD)).toBe(true);
    expect(hasPermission(Role.MANAGER, Permission.ACCOUNTING_JOURNAL)).toBe(true);
    expect(hasPermission(Role.MANAGER, Permission.ACCOUNTING_CLOSE_PERIOD)).toBe(false);
    expect(hasPermission(Role.CASHIER, Permission.ACCOUNTING_JOURNAL)).toBe(false);
  });

  it('Commerce, courier, and COD reconciliation permissions follow role separation', () => {
    expect(hasPermission(Role.MANAGER, Permission.COMMERCE_MANAGE)).toBe(true);
    expect(hasPermission(Role.MANAGER, Permission.COURIER_MANAGE)).toBe(true);
    expect(hasPermission(Role.MANAGER, Permission.COD_RECONCILE)).toBe(true);
    expect(hasPermission(Role.CASHIER, Permission.COMMERCE_MANAGE)).toBe(true);
    expect(hasPermission(Role.CASHIER, Permission.COURIER_MANAGE)).toBe(false);
    expect(hasPermission(Role.CASHIER, Permission.COD_RECONCILE)).toBe(false);
    expect(hasPermission(Role.STOREKEEPER, Permission.COURIER_MANAGE)).toBe(true);
    expect(hasPermission(Role.STOREKEEPER, Permission.COD_RECONCILE)).toBe(false);
    expect(hasPermission(Role.ACCOUNTANT, Permission.COD_RECONCILE)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.COURIER_MANAGE)).toBe(false);
  });

  it('getRolePermissions returns an immutable list of permissions', () => {
    const cashierPerms = getRolePermissions(Role.CASHIER);
    expect(cashierPerms).toContain(Permission.SALES_CREATE);
    expect(cashierPerms.length).toBeGreaterThan(0);
  });

  it('only Owner can manage API keys and webhooks', () => {
    expect(hasPermission(Role.OWNER, Permission.API_KEYS_MANAGE)).toBe(true);
    expect(hasPermission(Role.OWNER, Permission.WEBHOOKS_MANAGE)).toBe(true);
    expect(hasPermission(Role.MANAGER, Permission.API_KEYS_MANAGE)).toBe(false);
    expect(hasPermission(Role.MANAGER, Permission.WEBHOOKS_MANAGE)).toBe(false);
    expect(hasPermission(Role.CASHIER, Permission.API_KEYS_MANAGE)).toBe(false);
  });

  it('Insights permissions grant view to Manager/Accountant/Storekeeper and manage to Owner/Manager only', () => {
    expect(hasPermission(Role.OWNER, Permission.INSIGHTS_VIEW)).toBe(true);
    expect(hasPermission(Role.OWNER, Permission.INSIGHTS_MANAGE)).toBe(true);
    expect(hasPermission(Role.MANAGER, Permission.INSIGHTS_VIEW)).toBe(true);
    expect(hasPermission(Role.MANAGER, Permission.INSIGHTS_MANAGE)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.INSIGHTS_VIEW)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.INSIGHTS_MANAGE)).toBe(false);
    expect(hasPermission(Role.STOREKEEPER, Permission.INSIGHTS_VIEW)).toBe(true);
    expect(hasPermission(Role.STOREKEEPER, Permission.INSIGHTS_MANAGE)).toBe(false);
    expect(hasPermission(Role.CASHIER, Permission.INSIGHTS_VIEW)).toBe(false);
    expect(hasPermission(Role.CASHIER, Permission.INSIGHTS_MANAGE)).toBe(false);
  });

  it('Approvals and security permissions separate Owner, Manager, Accountant, and Cashier', () => {
    expect(hasPermission(Role.OWNER, Permission.SECURITY_MANAGE)).toBe(true);
    expect(hasPermission(Role.OWNER, Permission.APPROVALS_MANAGE)).toBe(true);
    expect(hasPermission(Role.OWNER, Permission.APPROVALS_REVIEW)).toBe(true);
    expect(hasPermission(Role.MANAGER, Permission.APPROVALS_MANAGE)).toBe(true);
    expect(hasPermission(Role.MANAGER, Permission.APPROVALS_REVIEW)).toBe(true);
    expect(hasPermission(Role.MANAGER, Permission.SECURITY_MANAGE)).toBe(false);
    expect(hasPermission(Role.ACCOUNTANT, Permission.APPROVALS_REVIEW)).toBe(true);
    expect(hasPermission(Role.ACCOUNTANT, Permission.APPROVALS_MANAGE)).toBe(false);
    expect(hasPermission(Role.CASHIER, Permission.APPROVALS_REVIEW)).toBe(false);
    expect(hasPermission(Role.STOREKEEPER, Permission.APPROVALS_REVIEW)).toBe(false);
  });
});
