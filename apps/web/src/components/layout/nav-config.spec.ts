import { describe, expect, it } from 'vitest';
import { getRolePermissions, Role, type Permission } from '@dokandesk/shared';
import { NAV_GROUPS, filterNavGroupsByPermissions } from './nav-config';

function labelsForRole(role: Role, isSuperAdmin = false): string[] {
  const perms = getRolePermissions(role);
  const groups = filterNavGroupsByPermissions(
    NAV_GROUPS,
    (required: readonly Permission[]) => required.some((p) => perms.includes(p)),
    isSuperAdmin,
  );
  return groups.flatMap((g) => g.items.map((item) => item.label));
}

describe('Permission-aware navigation filtering', () => {
  it('shows all catalog, inventory, POS, purchasing, customers, sales, shifts, and settings routes to OWNER', () => {
    const labels = labelsForRole(Role.OWNER);
    expect(labels).toContain('Dashboard');
    expect(labels).toContain('POS Terminal');
    expect(labels).toContain('Reports Hub');
    expect(labels).toContain('Insights & Fraud Signals');
    expect(labels).toContain('Expenses');
    expect(labels).toContain('Money Accounts');
    expect(labels).toContain('Cash Book & P&L');
    expect(labels).toContain('Chart of Accounts');
    expect(labels).toContain('Journal Entries');
    expect(labels).toContain('Financial Statements');
    expect(labels).toContain('Accounting Periods');
    expect(labels).toContain('Bank Reconciliation');
    expect(labels).toContain('Sales History');
    expect(labels).toContain('Shifts & Register');
    expect(labels).toContain('Warranty Desk');
    expect(labels).toContain('Online Orders');
    expect(labels).toContain('Courier Shipments');
    expect(labels).toContain('COD Reconciliation');
    expect(labels).toContain('Customers');
    expect(labels).toContain('Due Aging');
    expect(labels).toContain('Pending Due Payments');
    expect(labels).toContain('Satisfaction Report');
    expect(labels).toContain('Suppliers & Payables');
    expect(labels).toContain('Purchase Invoices');
    expect(labels).toContain('Products');
    expect(labels).toContain('CSV Import / Export');
    expect(labels).toContain('Stock Levels');
    expect(labels).toContain('Serial / IMEI Registry');
    expect(labels).toContain('Production & Recipes');
    expect(labels).toContain('Staff & Payroll');
    expect(labels).toContain('Shop Profile');
    expect(labels).toContain('Staff & Roles');
    expect(labels).toContain('Branches');
    expect(labels).toContain('Audit Logs');
    expect(labels).toContain('Jobs & Reconciliation');
    expect(labels).toContain('API Keys & Webhooks');
    expect(labels).toContain('Approvals Inbox');
    expect(labels).toContain('Security & 2FA');
    expect(labels).not.toContain('Super-Admin Console');
  });

  it('shows Super-Admin Console only when isSuperAdmin is true', () => {
    const labels = labelsForRole(Role.OWNER, true);
    expect(labels).toContain('Super-Admin Console');
  });

  it('allows CASHIER to access POS, sales, shifts, customers, and products while hiding purchasing and settings', () => {
    const labels = labelsForRole(Role.CASHIER);
    expect(labels).toContain('Dashboard');
    expect(labels).toContain('POS Terminal');
    expect(labels).toContain('Reports Hub');
    expect(labels).not.toContain('Insights & Fraud Signals');
    expect(labels).not.toContain('Expenses');
    expect(labels).not.toContain('Money Accounts');
    expect(labels).not.toContain('Cash Book & P&L');
    expect(labels).not.toContain('Chart of Accounts');
    expect(labels).not.toContain('Journal Entries');
    expect(labels).not.toContain('Bank Reconciliation');
    expect(labels).toContain('Sales History');
    expect(labels).toContain('Shifts & Register');
    expect(labels).toContain('Warranty Desk');
    expect(labels).toContain('Online Orders');
    expect(labels).toContain('Courier Shipments');
    expect(labels).toContain('COD Reconciliation');
    expect(labels).toContain('Customers');
    expect(labels).toContain('Products');
    expect(labels).not.toContain('Suppliers & Payables');
    expect(labels).not.toContain('Purchase Invoices');
    expect(labels).not.toContain('CSV Import / Export');
    expect(labels).not.toContain('Stock Levels');
    expect(labels).not.toContain('Production & Recipes');
    expect(labels).not.toContain('Staff & Payroll');
    expect(labels).not.toContain('Shop Profile');
    expect(labels).not.toContain('Staff & Roles');
    expect(labels).not.toContain('API Keys & Webhooks');
  });

  it('allows STOREKEEPER to manage catalog, inventory, and purchasing without POS, sales, or settings access', () => {
    const labels = labelsForRole(Role.STOREKEEPER);
    expect(labels).not.toContain('POS Terminal');
    expect(labels).not.toContain('Sales History');
    expect(labels).toContain('Reports Hub');
    expect(labels).toContain('Insights & Fraud Signals');
    expect(labels).not.toContain('Expenses');
    expect(labels).not.toContain('Money Accounts');
    expect(labels).toContain('Suppliers & Payables');
    expect(labels).toContain('Purchase Invoices');
    expect(labels).toContain('Products');
    expect(labels).toContain('CSV Import / Export');
    expect(labels).toContain('Stock Levels');
    expect(labels).toContain('Serial / IMEI Registry');
    expect(labels).toContain('Production & Recipes');
    expect(labels).toContain('Adjustments & Transfers');
    expect(labels).not.toContain('Shop Profile');
    expect(labels).not.toContain('Staff & Roles');
    expect(labels).not.toContain('API Keys & Webhooks');
  });

  it('allows ACCOUNTANT to view purchasing, customers, accounts, and reports without POS or shift access', () => {
    const labels = labelsForRole(Role.ACCOUNTANT);
    expect(labels).toContain('Reports Hub');
    expect(labels).toContain('Insights & Fraud Signals');
    expect(labels).toContain('Expenses');
    expect(labels).toContain('Money Accounts');
    expect(labels).toContain('Cash Book & P&L');
    expect(labels).toContain('Chart of Accounts');
    expect(labels).toContain('Journal Entries');
    expect(labels).toContain('Financial Statements');
    expect(labels).toContain('Accounting Periods');
    expect(labels).toContain('Bank Reconciliation');
    expect(labels).toContain('Staff & Payroll');
    expect(labels).toContain('Suppliers & Payables');
    expect(labels).toContain('Purchase Invoices');
    expect(labels).toContain('Customers');
    expect(labels).toContain('Due Aging');
    expect(labels).toContain('Pending Due Payments');
    expect(labels).toContain('Satisfaction Report');
    expect(labels).not.toContain('POS Terminal');
    expect(labels).not.toContain('Shifts & Register');
  });
});
