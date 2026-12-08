import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  Permission,
  notificationLogsQuerySchema,
  type NotificationLogsQueryInput,
} from '@dokandesk/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { RequireAnyPermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('Notifications')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(
    @Inject(NotificationsService) private readonly notificationsService: NotificationsService,
  ) {}

  @Get('logs')
  @RequireAnyPermissions(Permission.SETTINGS_VIEW, Permission.REPORTS_ALL, Permission.AUDIT_VIEW)
  @ApiOperation({ summary: 'List email and SMS notification delivery logs for current tenant' })
  async listLogs(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(notificationLogsQuerySchema)) query: NotificationLogsQueryInput,
  ) {
    return this.notificationsService.listLogs(tenantId, query);
  }
}
