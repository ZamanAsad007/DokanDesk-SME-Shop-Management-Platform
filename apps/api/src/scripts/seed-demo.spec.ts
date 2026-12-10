import { describe, it, expect, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { runDemoSeed } from './seed-demo.js';

describe('seed-demo script', () => {
  it('skips cleanly and remains idempotent when demo-shop already exists', async () => {
    const findUnique = vi.fn().mockResolvedValue({ id: 'existing-tenant-uuid' });
    const createTenant = vi.fn();

    const mockPrisma = {
      tenant: {
        findUnique,
        create: createTenant,
      },
    } as unknown as PrismaClient;

    const result = await runDemoSeed(mockPrisma);

    expect(result.skipped).toBe(true);
    expect(result.tenantId).toBe('existing-tenant-uuid');
    expect(createTenant).not.toHaveBeenCalled();
  });
});
