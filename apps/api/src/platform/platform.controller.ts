import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  Permission,
  auditLogExportQuerySchema,
  auditLogQuerySchema,
  cancelTenantDeletionRequestSchema,
  createTenantDeletionRequestSchema,
  updateRetentionSettingsSchema,
  type AuditLogExportQueryInput,
  type AuditLogQueryInput,
  type CancelTenantDeletionRequestInput,
  type CreateTenantDeletionRequestInput,
  type UpdateRetentionSettingsInput,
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
  @ApiOperation({ summary: 'List tenant audit logs with field-level diffs and filters' })
  async listAuditLogs(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(auditLogQuerySchema)) query: AuditLogQueryInput,
  ) {
    return this.platformService.listAuditLogs(tenantId, query);
  }

  @Get('audit-logs/export')
  @RequirePermissions(Permission.AUDIT_VIEW)
  @ApiOperation({ summary: 'Export tenant audit logs with field-level diffs as CSV or JSON' })
  async exportAuditLogs(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Query(new ZodValidationPipe(auditLogExportQuerySchema)) query: AuditLogExportQueryInput,
    @Res() res: Response,
  ) {
    const { fileName, contentType, buffer } = await this.platformService.exportAuditLogs(
      tenantId,
      user.sub,
      query,
    );
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', buffer.length.toString());
    res.send(buffer);
  }

  @Get('audit-logs/:id')
  @RequirePermissions(Permission.AUDIT_VIEW)
  @ApiOperation({ summary: 'Get a single audit log entry with field-level before/after diffs' })
  async getAuditLog(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.platformService.getAuditLogById(tenantId, id);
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

  @Get('data-export')
  @RequirePermissions(Permission.SETTINGS_MANAGE)
  @ApiProduces('application/zip')
  @ApiOperation({ summary: 'Download full tenant compliance data export ZIP (data portability)' })
  async downloadDataExport(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    const { fileName, buffer } = await this.platformService.exportTenantBackupZip(
      tenantId,
      user.sub,
      { bypassPlanGate: true },
    );

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', buffer.length.toString());
    res.send(buffer);
  }

  @Get('retention')
  @RequirePermissions(Permission.SETTINGS_VIEW)
  @ApiOperation({ summary: 'Get data retention policy settings and purgable record counts' })
  async getRetentionSettings(@CurrentTenant() tenantId: string) {
    return this.platformService.getRetentionSettings(tenantId);
  }

  @Patch('retention')
  @RequirePermissions(Permission.SETTINGS_MANAGE)
  @ApiOperation({ summary: 'Update data retention policy settings' })
  async updateRetentionSettings(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(updateRetentionSettingsSchema)) dto: UpdateRetentionSettingsInput,
  ) {
    return this.platformService.updateRetentionSettings(tenantId, user.sub, dto);
  }

  @Post('retention/run')
  @RequirePermissions(Permission.SETTINGS_MANAGE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Run retention cleanup for expired sessions, tokens, and old notifications' })
  async runRetentionCleanup(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
  ) {
    return this.platformService.runRetentionCleanup(tenantId, user.sub);
  }

  @Get('deletion-requests')
  @RequirePermissions(Permission.SETTINGS_VIEW)
  @ApiOperation({ summary: 'List tenant data deletion requests' })
  async listDeletionRequests(@CurrentTenant() tenantId: string) {
    return this.platformService.listDeletionRequests(tenantId);
  }

  @Post('deletion-requests')
  @RequirePermissions(Permission.SETTINGS_MANAGE)
  @ApiOperation({ summary: 'Request scheduled tenant account and data deletion (Owner only)' })
  async createDeletionRequest(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createTenantDeletionRequestSchema))
    dto: CreateTenantDeletionRequestInput,
  ) {
    return this.platformService.createDeletionRequest(tenantId, user.sub, dto);
  }

  @Post('deletion-requests/:id/cancel')
  @RequirePermissions(Permission.SETTINGS_MANAGE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel a scheduled tenant deletion request' })
  async cancelDeletionRequest(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(cancelTenantDeletionRequestSchema))
    dto: CancelTenantDeletionRequestInput,
  ) {
    return this.platformService.cancelDeletionRequest(tenantId, user.sub, id, dto);
  }
}
