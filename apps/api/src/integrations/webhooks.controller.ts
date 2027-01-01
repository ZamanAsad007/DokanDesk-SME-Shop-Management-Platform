import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createWebhookEndpointSchema,
  Permission,
  updateWebhookEndpointSchema,
  webhookDeliveryQuerySchema,
  type CreateWebhookEndpointInput,
  type UpdateWebhookEndpointInput,
  type WebhookDeliveryQueryInput,
} from '@dokandesk/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { WebhooksService } from './webhooks.service.js';

@ApiTags('Integrations — Webhooks')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('integrations/webhooks')
export class WebhooksController {
  constructor(@Inject(WebhooksService) private readonly webhooksService: WebhooksService) {}

  @Get('endpoints')
  @RequirePermissions(Permission.WEBHOOKS_MANAGE)
  @ApiOperation({ summary: 'List tenant webhook endpoints (never exposes signing secrets)' })
  async listEndpoints(@CurrentTenant() tenantId: string) {
    return this.webhooksService.listEndpoints(tenantId);
  }

  @Get('endpoints/:id')
  @RequirePermissions(Permission.WEBHOOKS_MANAGE)
  @ApiOperation({ summary: 'Get webhook endpoint details' })
  async getEndpoint(
    @CurrentTenant() tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.webhooksService.getEndpoint(tenantId, id);
  }

  @Post('endpoints')
  @RequirePermissions(Permission.WEBHOOKS_MANAGE)
  @ApiOperation({ summary: 'Create a webhook subscription endpoint (signingSecret shown once)' })
  async createEndpoint(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createWebhookEndpointSchema)) dto: CreateWebhookEndpointInput,
  ) {
    return this.webhooksService.createEndpoint(tenantId, user.sub, dto);
  }

  @Patch('endpoints/:id')
  @RequirePermissions(Permission.WEBHOOKS_MANAGE)
  @ApiOperation({ summary: 'Update a webhook subscription endpoint' })
  async updateEndpoint(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(updateWebhookEndpointSchema)) dto: UpdateWebhookEndpointInput,
  ) {
    return this.webhooksService.updateEndpoint(tenantId, user.sub, id, dto);
  }

  @Post('endpoints/:id/rotate-secret')
  @RequirePermissions(Permission.WEBHOOKS_MANAGE)
  @ApiOperation({ summary: 'Rotate webhook endpoint signing secret (shown once)' })
  async rotateSecret(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.webhooksService.rotateEndpointSecret(tenantId, user.sub, id);
  }

  @Post('endpoints/:id/test')
  @RequirePermissions(Permission.WEBHOOKS_MANAGE)
  @ApiOperation({ summary: 'Send a signed test webhook delivery to an endpoint' })
  async sendTest(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.webhooksService.sendTestEvent(tenantId, user.sub, id);
  }

  @Delete('endpoints/:id')
  @RequirePermissions(Permission.WEBHOOKS_MANAGE)
  @ApiOperation({ summary: 'Delete a webhook subscription endpoint' })
  async deleteEndpoint(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.webhooksService.deleteEndpoint(tenantId, user.sub, id);
  }

  @Get('deliveries')
  @RequirePermissions(Permission.WEBHOOKS_MANAGE)
  @ApiOperation({ summary: 'List webhook delivery log entries with pagination and filters' })
  async listDeliveries(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(webhookDeliveryQuerySchema)) query: WebhookDeliveryQueryInput,
  ) {
    return this.webhooksService.listDeliveries(tenantId, query);
  }

  @Get('deliveries/:id')
  @RequirePermissions(Permission.WEBHOOKS_MANAGE)
  @ApiOperation({ summary: 'Get webhook delivery attempt details' })
  async getDelivery(
    @CurrentTenant() tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.webhooksService.getDelivery(tenantId, id);
  }

  @Post('deliveries/:id/redeliver')
  @RequirePermissions(Permission.WEBHOOKS_MANAGE)
  @ApiOperation({ summary: 'Manually redeliver a webhook event immediately' })
  async redeliver(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.webhooksService.redeliver(tenantId, user.sub, id);
  }
}
