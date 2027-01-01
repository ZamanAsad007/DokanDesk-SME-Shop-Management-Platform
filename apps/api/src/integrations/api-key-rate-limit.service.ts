import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';

export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetEpochSec: number;
  retryAfterSec: number;
}

@Injectable()
export class ApiKeyRateLimitService implements OnModuleInit, OnModuleDestroy {
  private redis: Redis | null = null;
  private readonly memoryBuckets = new Map<string, { count: number; expiresAtMs: number }>();

  onModuleInit(): void {
    const redisUrl = process.env.REDIS_URL;
    if (!redisUrl) return;

    this.redis = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableReadyCheck: false,
    });
    this.redis.on('error', () => {
      // Fallback to in-memory limiter when Redis is unavailable
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => undefined);
      this.redis = null;
    }
  }

  async consume(apiKeyId: string, limitPerMinute: number): Promise<RateLimitCheckResult> {
    const nowMs = Date.now();
    const bucket = Math.floor(nowMs / 60_000);
    const resetEpochSec = (bucket + 1) * 60;
    const retryAfterSec = Math.max(1, resetEpochSec - Math.floor(nowMs / 1000));
    const bucketKey = `dokandesk:ratelimit:apikey:${apiKeyId}:${bucket}`;

    if (this.redis) {
      try {
        if (this.redis.status === 'wait') {
          await this.redis.connect();
        }
        const tx = this.redis.multi();
        tx.incr(bucketKey);
        tx.pexpire(bucketKey, 65_000);
        const results = await tx.exec();
        const count = Number(results?.[0]?.[1] ?? 1);
        const allowed = count <= limitPerMinute;
        return {
          allowed,
          limit: limitPerMinute,
          remaining: Math.max(0, limitPerMinute - count),
          resetEpochSec,
          retryAfterSec,
        };
      } catch {
        // Fallback to in-memory limiter if Redis command fails
      }
    }

    // In-memory fallback
    const existing = this.memoryBuckets.get(bucketKey);
    const expiresAtMs = (bucket + 1) * 60_000 + 5_000;
    const nextCount = existing && existing.expiresAtMs > nowMs ? existing.count + 1 : 1;
    this.memoryBuckets.set(bucketKey, { count: nextCount, expiresAtMs });

    if (this.memoryBuckets.size > 2000) {
      for (const [k, v] of this.memoryBuckets.entries()) {
        if (v.expiresAtMs <= nowMs) {
          this.memoryBuckets.delete(k);
        }
      }
    }

    return {
      allowed: nextCount <= limitPerMinute,
      limit: limitPerMinute,
      remaining: Math.max(0, limitPerMinute - nextCount),
      resetEpochSec,
      retryAfterSec,
    };
  }
}
