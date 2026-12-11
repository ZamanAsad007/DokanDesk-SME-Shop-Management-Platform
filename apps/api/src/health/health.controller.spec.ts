import { describe, it, expect, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('health() returns ok status with uptime and timestamp', () => {
    const controller = new HealthController();
    const result = controller.health();
    expect(result.status).toBe('ok');
    expect(result.uptime).toBeGreaterThanOrEqual(0);
    expect(result.timestamp).toBeDefined();
  });

  it('ready() returns ok status when database and redis are healthy', async () => {
    const mockPrisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) } as any;
    const mockRedisPing = vi.fn().mockResolvedValue(true);
    const controller = new HealthController(mockPrisma, mockRedisPing);
    const mockRes: any = { status: vi.fn() };

    const result = await controller.ready(mockRes);
    expect(mockRes.status).not.toHaveBeenCalled();
    expect(result.status).toBe('ok');
    expect(result.checks.database).toBe('up');
    expect(result.checks.redis).toBe('up');
  });

  it('ready() returns 503 when database or redis is unavailable', async () => {
    const mockPrisma = { $queryRaw: vi.fn().mockRejectedValue(new Error('DB down')) } as any;
    const mockRedisPing = vi.fn().mockResolvedValue(true);
    const controller = new HealthController(mockPrisma, mockRedisPing);
    const mockRes: any = { status: vi.fn() };

    const result = await controller.ready(mockRes);
    expect(mockRes.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(result.status).toBe('error');
    expect(result.checks.database).toBe('down');
    expect(result.checks.redis).toBe('up');
  });
});
