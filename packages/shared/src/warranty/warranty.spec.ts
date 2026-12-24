import { describe, expect, it } from 'vitest';
import {
  WarrantyCoverageStatus,
  computeWarrantyEndDate,
  evaluateWarrantyStatus,
  normalizeSerialNumber,
  parseSerialInputBatch,
} from './warranty.js';

describe('Serial & Warranty Shared Helpers', () => {
  it('normalizes serial numbers and parses scan/paste/CSV batches cleanly', () => {
    expect(normalizeSerialNumber('  "imei-356938035643809"  ')).toBe('IMEI-356938035643809');

    const raw = [
      'serial_number',
      'sn-001, sn-002',
      'SN-001; SN-003',
      '"sn-004"\tbad serial!',
    ].join('\n');

    const parsed = parseSerialInputBatch(raw);
    expect(parsed.serials).toEqual(['SN-001', 'SN-002', 'SN-003', 'SN-004']);
    expect(parsed.duplicates).toEqual(['SN-001']);
    expect(parsed.invalid).toEqual(['BAD SERIAL!']);
  });

  it('computes warranty end date accurately across month lengths and leap years', () => {
    const jan31 = new Date('2025-01-31T10:00:00.000Z');
    const febEnd = computeWarrantyEndDate(jan31, 1);
    expect(febEnd?.toISOString().slice(0, 10)).toBe('2025-02-28');

    const leapEnd = computeWarrantyEndDate(new Date('2024-01-31T10:00:00.000Z'), 1);
    expect(leapEnd?.toISOString().slice(0, 10)).toBe('2024-02-29');

    const twelveMonths = computeWarrantyEndDate(new Date('2026-03-15T12:00:00.000Z'), 12);
    expect(twelveMonths?.toISOString().slice(0, 10)).toBe('2027-03-15');

    expect(computeWarrantyEndDate(jan31, 0)).toBeNull();
  });

  it('evaluates warranty status correctly for no-warranty, unsold, active, and expired states', () => {
    expect(
      evaluateWarrantyStatus({
        warrantyMonths: 0,
        warrantyStartAt: null,
        warrantyEndAt: null,
      }).status,
    ).toBe(WarrantyCoverageStatus.NO_WARRANTY);

    expect(
      evaluateWarrantyStatus({
        warrantyMonths: 12,
        warrantyStartAt: null,
        warrantyEndAt: null,
      }).status,
    ).toBe(WarrantyCoverageStatus.UNSOLD);

    const active = evaluateWarrantyStatus({
      warrantyMonths: 12,
      warrantyStartAt: new Date('2026-01-01T00:00:00.000Z'),
      warrantyEndAt: new Date('2027-01-01T00:00:00.000Z'),
      asOf: new Date('2026-12-22T00:00:00.000Z'),
    });
    expect(active.status).toBe(WarrantyCoverageStatus.ACTIVE);
    expect(active.remainingDays).toBe(10);

    const expired = evaluateWarrantyStatus({
      warrantyMonths: 12,
      warrantyStartAt: new Date('2025-01-01T00:00:00.000Z'),
      warrantyEndAt: new Date('2026-01-01T00:00:00.000Z'),
      asOf: new Date('2026-01-02T00:00:00.000Z'),
    });
    expect(expired.status).toBe(WarrantyCoverageStatus.EXPIRED);
    expect(expired.remainingDays).toBe(0);
  });
});
