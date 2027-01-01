import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApiKeyStatus, Prisma } from '@prisma/client';
import {
  ApiErrorCode,
  type ApiKeyQueryInput,
  type CreateApiKeyInput,
  type RotateApiKeyInput,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { generateApiKeyPair } from './integrations.crypto.js';

const API_KEY_PUBLIC_SELECT = {
  id: true,
  tenant_id: true,
  name: true,
  description: true,
  key_prefix: true,
  scopes: true,
  rate_limit_per_minute: true,
  status: true,
  expires_at: true,
  last_used_at: true,
  last_used_ip: true,
  rotated_from_id: true,
  revoked_at: true,
  revoked_by: true,
  created_by: true,
  created_at: true,
  updated_at: true,
} satisfies Prisma.ApiKeySelect;

export type SafeApiKeyRecord = Prisma.ApiKeyGetPayload<{
  select: typeof API_KEY_PUBLIC_SELECT;
}>;

@Injectable()
export class ApiKeysService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listApiKeys(tenantId: string, query: ApiKeyQueryInput) {
    const where: Prisma.ApiKeyWhereInput = {
      tenant_id: tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { key_prefix: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.apiKey.count({ where }),
      this.prisma.apiKey.findMany({
        where,
        select: API_KEY_PUBLIC_SELECT,
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getApiKey(tenantId: string, id: string): Promise<SafeApiKeyRecord> {
    const key = await this.prisma.apiKey.findFirst({
      where: { id, tenant_id: tenantId },
      select: API_KEY_PUBLIC_SELECT,
    });
    if (!key) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'API key not found',
      });
    }
    return key;
  }

  async createApiKey(tenantId: string, userId: string, dto: CreateApiKeyInput) {
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (expiresAt && expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'API key expiration must be in the future',
      });
    }

    const { rawKey, keyPrefix, keyHash } = generateApiKeyPair();

    const apiKey = await this.prisma.$transaction(async (tx) => {
      const created = await tx.apiKey.create({
        data: {
          tenant_id: tenantId,
          name: dto.name,
          description: dto.description ?? null,
          key_prefix: keyPrefix,
          key_hash: keyHash,
          scopes: dto.scopes,
          rate_limit_per_minute: dto.rateLimitPerMinute,
          status: ApiKeyStatus.ACTIVE,
          expires_at: expiresAt,
          created_by: userId,
        },
        select: API_KEY_PUBLIC_SELECT,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'API_KEY_CREATED',
          entity_type: 'ApiKey',
          entity_id: created.id,
          new_values: {
            name: created.name,
            keyPrefix: created.key_prefix,
            scopes: created.scopes,
            rateLimitPerMinute: created.rate_limit_per_minute,
          },
        },
      });

      return created;
    });

    return {
      apiKey,
      rawKey,
    };
  }

  async rotateApiKey(tenantId: string, userId: string, id: string, dto: RotateApiKeyInput) {
    const existing = await this.prisma.apiKey.findFirst({
      where: { id, tenant_id: tenantId },
    });

    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'API key not found',
      });
    }

    if (existing.status === ApiKeyStatus.REVOKED || existing.revoked_at) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Cannot rotate a revoked API key',
      });
    }

    const nextExpiresAt =
      dto.expiresAt !== undefined
        ? dto.expiresAt
          ? new Date(dto.expiresAt)
          : null
        : existing.expires_at;

    if (nextExpiresAt && nextExpiresAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'API key expiration must be in the future',
      });
    }

    const { rawKey, keyPrefix, keyHash } = generateApiKeyPair();

    const rotated = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.apiKey.update({
        where: { id: existing.id },
        data: {
          status: ApiKeyStatus.REVOKED,
          revoked_at: now,
          revoked_by: userId,
        },
      });

      const created = await tx.apiKey.create({
        data: {
          tenant_id: tenantId,
          name: dto.name ?? existing.name,
          description: existing.description,
          key_prefix: keyPrefix,
          key_hash: keyHash,
          scopes: existing.scopes,
          rate_limit_per_minute: existing.rate_limit_per_minute,
          status: ApiKeyStatus.ACTIVE,
          expires_at: nextExpiresAt,
          rotated_from_id: existing.id,
          created_by: userId,
        },
        select: API_KEY_PUBLIC_SELECT,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'API_KEY_ROTATED',
          entity_type: 'ApiKey',
          entity_id: created.id,
          old_values: {
            previousKeyId: existing.id,
            previousPrefix: existing.key_prefix,
          },
          new_values: {
            newKeyId: created.id,
            newPrefix: created.key_prefix,
            scopes: created.scopes,
          },
        },
      });

      return created;
    });

    return {
      apiKey: rotated,
      rawKey,
      rotatedFromId: existing.id,
    };
  }

  async revokeApiKey(tenantId: string, userId: string, id: string): Promise<SafeApiKeyRecord> {
    const existing = await this.prisma.apiKey.findFirst({
      where: { id, tenant_id: tenantId },
    });

    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'API key not found',
      });
    }

    if (existing.status === ApiKeyStatus.REVOKED) {
      return this.getApiKey(tenantId, id);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.apiKey.update({
        where: { id: existing.id },
        data: {
          status: ApiKeyStatus.REVOKED,
          revoked_at: new Date(),
          revoked_by: userId,
        },
        select: API_KEY_PUBLIC_SELECT,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'API_KEY_REVOKED',
          entity_type: 'ApiKey',
          entity_id: updated.id,
          new_values: {
            name: updated.name,
            keyPrefix: updated.key_prefix,
          },
        },
      });

      return updated;
    });
  }
}
