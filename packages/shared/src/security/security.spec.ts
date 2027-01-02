import { describe, it, expect } from 'vitest';
import {
  ApprovalThresholdOperator,
  computeAuditDiffs,
  doesValueTriggerRule,
  isTotpEligibleRole,
} from './security.js';
import { Role } from '../permissions/permissions.js';

describe('Phase 33 Security & Audit Helpers', () => {
  it('identifies TOTP-eligible privileged roles correctly', () => {
    expect(isTotpEligibleRole(Role.OWNER)).toBe(true);
    expect(isTotpEligibleRole(Role.MANAGER)).toBe(true);
    expect(isTotpEligibleRole(Role.ACCOUNTANT)).toBe(true);
    expect(isTotpEligibleRole(Role.CASHIER)).toBe(false);
    expect(isTotpEligibleRole(Role.STOREKEEPER)).toBe(false);
  });

  it('evaluates approval threshold operators properly', () => {
    expect(doesValueTriggerRule(10, 10, ApprovalThresholdOperator.GT)).toBe(false);
    expect(doesValueTriggerRule(10.01, 10, ApprovalThresholdOperator.GT)).toBe(true);
    expect(doesValueTriggerRule(10, 10, ApprovalThresholdOperator.GTE)).toBe(true);
    expect(doesValueTriggerRule(9, 10, ApprovalThresholdOperator.GTE)).toBe(false);
  });

  it('computes field-level before/after diffs including nested objects and BigInts', () => {
    const diffs = computeAuditDiffs(
      {
        name: 'Shop A',
        vatRatePercent: 5,
        sellingPricePaisa: 10000n,
        unchanged: 'same',
        removedKey: 'old',
        nested: { a: 1, b: 2 },
      },
      {
        name: 'Shop B',
        vatRatePercent: 7.5,
        sellingPricePaisa: 12000n,
        unchanged: 'same',
        addedKey: 'new',
        nested: { a: 1, b: 3 },
      },
    );

    expect(diffs).toEqual([
      { field: 'addedKey', before: null, after: 'new', changeType: 'ADDED' },
      { field: 'name', before: 'Shop A', after: 'Shop B', changeType: 'MODIFIED' },
      { field: 'nested.b', before: 2, after: 3, changeType: 'MODIFIED' },
      { field: 'removedKey', before: 'old', after: null, changeType: 'REMOVED' },
      {
        field: 'sellingPricePaisa',
        before: 10000,
        after: 12000,
        changeType: 'MODIFIED',
      },
      { field: 'vatRatePercent', before: 5, after: 7.5, changeType: 'MODIFIED' },
    ]);
  });

  it('returns empty diff array when snapshots match', () => {
    expect(computeAuditDiffs({ a: 1, b: 'ok' }, { a: 1, b: 'ok' })).toEqual([]);
  });
});
