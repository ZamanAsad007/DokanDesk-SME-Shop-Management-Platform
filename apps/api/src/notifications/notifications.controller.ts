import {
  Body,
  Controller,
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
  Permission,
  createMessagingOptOutSchema,
  messagingOptOutQuerySchema,
  notificationLogsQuerySchema,
  type CreateMessagingOptOutInput,
  type MessagingOptOutQueryInput,
  type NotificationLogsQueryInput,
} from '@dokandesk/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { RequireAnyPermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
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

  @Get('providers')
  @RequireAnyPermissions(
    Permission.SETTINGS_VIEW,
    Permission.REPORTS_ALL,
    Permission.AUDIT_VIEW,
    Permission.CUSTOMERS_VIEW,
  )
  @ApiOperation({ summary: 'List configured SMS & WhatsApp messaging providers' })
  listProviders() {
    return this.notificationsService.listProviders();
  }

  @Get('logs')
  @RequireAnyPermissions(Permission.SETTINGS_VIEW, Permission.REPORTS_ALL, Permission.AUDIT_VIEW)
  @ApiOperation({
    summary: 'List email, SMS, and WhatsApp notification delivery logs for current tenant',
  })
  async listLogs(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(notificationLogsQuerySchema)) query: NotificationLogsQueryInput,
  ) {
    return this.notificationsService.listLogs(tenantId, query);
  }

  @Get('opt-outs')
  @RequireAnyPermissions(
    Permission.SETTINGS_VIEW,
    Permission.CUSTOMERS_VIEW,
    Permission.AUDIT_VIEW,
  )
  @ApiOperation({ summary: 'List SMS & WhatsApp opt-out records for current tenant' })
  async listOptOuts(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(messagingOptOutQuerySchema)) query: MessagingOptOutQueryInput,
  ) {
    return this.notificationsService.listOptOuts(tenantId, query);
  }

  @Post('opt-outs')
  @RequireAnyPermissions(Permission.SETTINGS_MANAGE, Permission.CUSTOMERS_MANAGE)
  @ApiOperation({ summary: 'Record an SMS or WhatsApp opt-out for a customer or phone number' })
  async recordOptOut(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createMessagingOptOutSchema)) dto: CreateMessagingOptOutInput,
  ) {
    return this.notificationsService.recordOptOut(tenantId, user.sub, dto, 'STAFF');
  }

  @Post('opt-outs/:id/opt-in')
  @RequireAnyPermissions(Permission.SETTINGS_MANAGE, Permission.CUSTOMERS_MANAGE)
  @ApiOperation({ summary: 'Opt a customer or phone number back into SMS/WhatsApp notifications' })
  async optIn(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationsService.optInById(tenantId, id);
  }
}
