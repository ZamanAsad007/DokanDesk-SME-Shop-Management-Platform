import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { ApiKeyStatus, TenantStatus } from '@prisma/client';
import {
  ApiErrorCode,
  hasRequiredApiScopes,
  type ApiKeyScope,
} from '@dokandesk/shared';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { API_SCOPES_KEY } from '../decorators/require-api-scopes.decorator.js';
import type { ApiKeyRequestContext } from '../decorators/current-api-key.decorator.js';
import {
  hashApiKey,
  isApiKeyFormatValid,
  verifyApiKeyHash,
} from '../integrations.crypto.js';
import { ApiKeyRateLimitService } from '../api-key-rate-limit.service.js';

function extractApiKeyFromRequest(req: Request): string | null {
  const headerKey = req.headers['x-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  if (Array.isArray(headerKey) && headerKey[0]?.trim()) {
    return headerKey[0].trim();
  }

  const authHeader = req.headers['authorization'];
  if (typeof authHeader === 'string') {
    if (authHeader.startsWith('ApiKey ')) {
      return authHeader.slice(7).trim();
    }
    if (authHeader.startsWith('Bearer ddk_')) {
      return authHeader.slice(7).trim();
    }
  }

  return null;
}

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApiKeyRateLimitService) private readonly rateLimiter: ApiKeyRateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { apiKeyContext?: ApiKeyRequestContext }>();
    const response = http.getResponse<Response>();

    const rawKey = extractApiKeyFromRequest(request);
    if (!rawKey || !isApiKeyFormatValid(rawKey)) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Valid x-api-key header is required',
      });
    }

    const keyHash = hashApiKey(rawKey);
    const keyRecord = await this.prisma.apiKey.findUnique({
      where: { key_hash: keyHash },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            currency: true,
            status: true,
          },
        },
      },
    });

    if (!keyRecord || !verifyApiKeyHash(rawKey, keyRecord.key_hash)) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid API key',
      });
    }

    if (keyRecord.status !== ApiKeyStatus.ACTIVE || keyRecord.revoked_at !== null) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'API key has been revoked',
      });
    }

    if (keyRecord.expires_at && keyRecord.expires_at.getTime() <= Date.now()) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'API key has expired',
      });
    }

    if (keyRecord.tenant.status === TenantStatus.SUSPENDED) {
      throw new ForbiddenException({
        code: ApiErrorCode.TENANT_SUSPENDED,
        message: 'This shop has been suspended. Please contact platform support.',
      });
    }

    const requiredScopes =
      this.reflector.getAllAndOverride<ApiKeyScope[] | undefined>(API_SCOPES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    if (!hasRequiredApiScopes(keyRecord.scopes, requiredScopes)) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: `API key missing required scope(s): ${requiredScopes.join(', ')}`,
      });
    }

    const rateLimit = await this.rateLimiter.consume(
      keyRecord.id,
      keyRecord.rate_limit_per_minute,
    );

    response.setHeader('X-RateLimit-Limit', String(rateLimit.limit));
    response.setHeader('X-RateLimit-Remaining', String(rateLimit.remaining));
    response.setHeader('X-RateLimit-Reset', String(rateLimit.resetEpochSec));

    if (!rateLimit.allowed) {
      response.setHeader('Retry-After', String(rateLimit.retryAfterSec));
      throw new HttpException(
        {
          code: ApiErrorCode.TOO_MANY_REQUESTS,
          message: `API key rate limit exceeded (${rateLimit.limit} requests/minute)`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const clientIp =
      (typeof request.headers['x-forwarded-for'] === 'string'
        ? request.headers['x-forwarded-for'].split(',')[0]?.trim()
        : undefined) ||
      request.ip ||
      null;

    // Update last-used tracking without blocking response
    await this.prisma.apiKey
      .update({
        where: { id: keyRecord.id },
        data: {
          last_used_at: new Date(),
          last_used_ip: clientIp ? clientIp.slice(0, 64) : null,
        },
      })
      .catch(() => undefined);

    request.apiKeyContext = {
      id: keyRecord.id,
      tenantId: keyRecord.tenant.id,
      tenantSlug: keyRecord.tenant.slug,
      tenantName: keyRecord.tenant.name,
      currency: keyRecord.tenant.currency,
      keyPrefix: keyRecord.key_prefix,
      scopes: keyRecord.scopes as ApiKeyScope[],
      rateLimitPerMinute: keyRecord.rate_limit_per_minute,
    };

    return true;
  }
}
