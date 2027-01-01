import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  apiKeyQuerySchema,
  createApiKeySchema,
  Permission,
  rotateApiKeySchema,
  type ApiKeyQueryInput,
  type CreateApiKeyInput,
  type RotateApiKeyInput,
} from '@dokandesk/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ApiKeysService } from './api-keys.service.js';

@ApiTags('Integrations — API Keys')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('integrations/api-keys')
export class ApiKeysController {
  constructor(@Inject(ApiKeysService) private readonly apiKeysService: ApiKeysService) {}

  @Get()
  @RequirePermissions(Permission.API_KEYS_MANAGE)
  @ApiOperation({ summary: 'List tenant API keys (prefix and metadata only; never hashes or raw keys)' })
  async list(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(apiKeyQuerySchema)) query: ApiKeyQueryInput,
  ) {
    return this.apiKeysService.listApiKeys(tenantId, query);
  }

  @Get(':id')
  @RequirePermissions(Permission.API_KEYS_MANAGE)
  @ApiOperation({ summary: 'Get API key metadata by ID' })
  async getOne(
    @CurrentTenant() tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.apiKeysService.getApiKey(tenantId, id);
  }

  @Post()
  @RequirePermissions(Permission.API_KEYS_MANAGE)
  @ApiOperation({ summary: 'Create a hashed tenant API key (rawKey is shown once)' })
  async create(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createApiKeySchema)) dto: CreateApiKeyInput,
  ) {
    return this.apiKeysService.createApiKey(tenantId, user.sub, dto);
  }

  @Post(':id/rotate')
  @RequirePermissions(Permission.API_KEYS_MANAGE)
  @ApiOperation({ summary: 'Rotate an active API key (revokes old key and returns new rawKey once)' })
  async rotate(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(rotateApiKeySchema)) dto: RotateApiKeyInput,
  ) {
    return this.apiKeysService.rotateApiKey(tenantId, user.sub, id, dto);
  }

  @Post(':id/revoke')
  @RequirePermissions(Permission.API_KEYS_MANAGE)
  @ApiOperation({ summary: 'Revoke an API key immediately' })
  async revoke(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.apiKeysService.revokeApiKey(tenantId, user.sub, id);
  }

  @Delete(':id')
  @RequirePermissions(Permission.API_KEYS_MANAGE)
  @ApiOperation({ summary: 'Revoke an API key immediately (DELETE alias)' })
  async remove(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.apiKeysService.revokeApiKey(tenantId, user.sub, id);
  }
}
