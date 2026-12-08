import { describe, it, expect } from 'vitest';
import {
  createPlanSchema,
  maskPhoneNumber,
  planFeaturesSchema,
  triggerJobSchema,
  JobType,
} from './platform.js';

describe('platform schemas and helpers', () => {
  it('validates plan creation with defaults', () => {
    const parsed = createPlanSchema.parse({
      code: 'pro',
      name: 'Pro Plan',
    });

    expect(parsed.code).toBe('PRO');
    expect(parsed.maxBranches).toBe(5);
    expect(parsed.features.backupExport).toBe(true);
  });

  it('validates plan features', () => {
    const features = planFeaturesSchema.parse({
      backupExport: false,
      dueReminders: true,
    });
    expect(features.backupExport).toBe(false);
    expect(features.dueReminders).toBe(true);
    expect(features.multiBranch).toBe(true);
  });

  it('validates scheduled job trigger payload', () => {
    const parsed = triggerJobSchema.parse({
      jobType: JobType.RECONCILIATION,
    });
    expect(parsed.jobType).toBe(JobType.RECONCILIATION);
    expect(parsed.minDueDays).toBe(0);
  });

  it('masks phone numbers safely without exposing full digits', () => {
    expect(maskPhoneNumber('+8801712345678')).toBe('+880****78');
    expect(maskPhoneNumber('0171')).toBe('****');
  });
});
