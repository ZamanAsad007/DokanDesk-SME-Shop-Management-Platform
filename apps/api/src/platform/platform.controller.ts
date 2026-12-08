import { Controller, Get, Inject, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  auditLogQuerySchema,
  Permission,
  type AuditLogQueryInput,
} from '@dokandesk/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { PlatformService } from './platform.service.js';

@ApiTags('Platform')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('platform')
export class PlatformController {
  constructor(@Inject(PlatformService) private readonly platformService: PlatformService) {}

  @Get('audit-logs')
  @RequirePermissions(Permission.AUDIT_VIEW)
  @ApiOperation({ summary: 'List tenant audit logs with filters and pagination' })
  async listAuditLogs(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(auditLogQuerySchema)) query: AuditLogQueryInput,
  ) {
    return this.platformService.listAuditLogs(tenantId, query);
  }

  @Get('subscription')
  @RequirePermissions(Permission.SETTINGS_VIEW)
  @ApiOperation({ summary: 'Get current tenant plan limits, feature flags, and usage' })
  async getSubscription(@CurrentTenant() tenantId: string) {
    return this.platformService.getSubscriptionSummary(tenantId);
  }

  @Get('backup')
  @RequirePermissions(Permission.SETTINGS_MANAGE)
  @ApiProduces('application/zip')
  @ApiOperation({ summary: 'Download full tenant data backup as a ZIP archive' })
  async downloadBackup(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    const { fileName, buffer } = await this.platformService.exportTenantBackupZip(
      tenantId,
      user.sub,
    );

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', buffer.length.toString());
    res.send(buffer);
  }
}
