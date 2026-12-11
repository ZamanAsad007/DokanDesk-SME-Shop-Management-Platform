import { Controller, Get, HttpStatus, Inject, Optional, Res } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import { Redis } from 'ioredis';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { env } from '../config/env.js';

export const REDIS_HEALTH_CHECK = 'REDIS_HEALTH_CHECK';
export type RedisHealthCheckFn = () => Promise<boolean>;

async function pingRedisDefault(): Promise<boolean> {
  const redisUrl = process.env.REDIS_URL || env.REDIS_URL;
  if (!redisUrl) return false;

  const client = new Redis(redisUrl, {
    lazyConnect: true,
    connectTimeout: 1500,
    commandTimeout: 1500,
    maxRetriesPerRequest: 0,
    enableReadyCheck: false,
    retryStrategy: () => null,
  });

  try {
    await client.connect();
    const pong = await client.ping();
    return pong === 'PONG';
  } catch {
    return false;
  } finally {
    client.disconnect();
  }
}

@ApiTags('Health')
@Controller()
export class HealthController {
  constructor(
    @Optional() @Inject(PrismaService) private readonly prisma?: PrismaService,
    @Optional() @Inject(REDIS_HEALTH_CHECK) private readonly redisPing?: RedisHealthCheckFn,
  ) {}

  @Get('health')
  @ApiOperation({ summary: 'Liveness probe endpoint' })
  @ApiResponse({ status: 200, description: 'Application is live' })
  health() {
    return {
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    };
  }

  private async checkDatabase(): Promise<boolean> {
    if (!this.prisma || typeof this.prisma.$queryRaw !== 'function') {
      return false;
    }
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  private async checkRedis(): Promise<boolean> {
    const checker = this.redisPing ?? pingRedisDefault;
    return checker();
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe endpoint' })
  @ApiResponse({ status: 200, description: 'Application is ready to receive traffic' })
  @ApiResponse({ status: 503, description: 'Application dependencies unavailable' })
  async ready(@Res({ passthrough: true }) res: Response) {
    const [dbUp, redisUp] = await Promise.all([this.checkDatabase(), this.checkRedis()]);
    const isReady = dbUp && redisUp;

    if (!isReady) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
      return {
        status: 'error',
        checks: {
          database: dbUp ? 'up' : 'down',
          redis: redisUp ? 'up' : 'down',
        },
        timestamp: new Date().toISOString(),
      };
    }

    return {
      status: 'ok',
      checks: {
        database: 'up',
        redis: 'up',
      },
      timestamp: new Date().toISOString(),
    };
  }
}
