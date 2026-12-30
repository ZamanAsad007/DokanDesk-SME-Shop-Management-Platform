import {
  Body,
  Controller,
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
import { Permission } from '@dokandesk/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { BranchAccessGuard } from '../auth/guards/branch-access.guard.js';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  cancelOnlineOrderSchema,
  convertOnlineOrderToInvoiceSchema,
  createOnlineOrderSchema,
  createShipmentSchema,
  onlineOrderQuerySchema,
  shipmentQuerySchema,
  simulateCourierWebhookSchema,
  updateOnlineOrderSchema,
  upsertCourierProviderConfigSchema,
  type CancelOnlineOrderInput,
  type ConvertOnlineOrderToInvoiceInput,
  type CreateOnlineOrderInput,
  type CreateShipmentInput,
  type OnlineOrderQueryInput,
  type ShipmentQueryInput,
  type SimulateCourierWebhookInput,
  type UpdateOnlineOrderInput,
  type UpsertCourierProviderConfigInput,
} from './dto/commerce.dto.js';
import { OnlineOrdersService } from './online-orders.service.js';
import { ShipmentsService } from './shipments.service.js';

@ApiTags('Social Commerce, Couriers & COD')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard, BranchAccessGuard)
@Controller('commerce')
export class CommerceController {
  constructor(
    @Inject(OnlineOrdersService) private readonly onlineOrdersService: OnlineOrdersService,
    @Inject(ShipmentsService) private readonly shipmentsService: ShipmentsService,
  ) {}

  // ================= ONLINE ORDERS INBOX =================

  @Get('orders')
  @RequirePermissions(Permission.COMMERCE_VIEW)
  @ApiOperation({ summary: 'List incoming online and social commerce orders' })
  async listOnlineOrders(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(onlineOrderQuerySchema)) query: OnlineOrderQueryInput,
  ) {
    return this.onlineOrdersService.listOnlineOrders(tenantId, query);
  }

  @Post('orders')
  @RequirePermissions(Permission.COMMERCE_MANAGE)
  @ApiOperation({ summary: 'Create an incoming social commerce order manually' })
  async createOnlineOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createOnlineOrderSchema)) dto: CreateOnlineOrderInput,
  ) {
    return this.onlineOrdersService.createOnlineOrder(tenantId, user.sub, dto);
  }

  @Get('orders/:id')
  @RequirePermissions(Permission.COMMERCE_VIEW)
  @ApiOperation({ summary: 'Get online order details by ID' })
  async getOnlineOrder(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.onlineOrdersService.getOnlineOrderById(tenantId, id);
  }

  @Patch('orders/:id')
  @RequirePermissions(Permission.COMMERCE_MANAGE)
  @ApiOperation({ summary: 'Edit a pending or confirmed online order' })
  async updateOnlineOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateOnlineOrderSchema)) dto: UpdateOnlineOrderInput,
  ) {
    return this.onlineOrdersService.updateOnlineOrder(tenantId, user.sub, id, dto);
  }

  @Post('orders/:id/confirm')
  @RequirePermissions(Permission.COMMERCE_MANAGE)
  @ApiOperation({ summary: 'Confirm a pending online order' })
  async confirmOnlineOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.onlineOrdersService.confirmOnlineOrder(tenantId, user.sub, id);
  }

  @Post('orders/:id/cancel')
  @RequirePermissions(Permission.COMMERCE_MANAGE)
  @ApiOperation({ summary: 'Cancel an online order before invoicing' })
  async cancelOnlineOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(cancelOnlineOrderSchema)) dto: CancelOnlineOrderInput,
  ) {
    return this.onlineOrdersService.cancelOnlineOrder(tenantId, user.sub, id, dto);
  }

  @Post('orders/:id/convert-to-invoice')
  @RequirePermissions(Permission.COMMERCE_MANAGE, Permission.SALES_CREATE)
  @ApiOperation({ summary: 'Convert an online order into a Sale invoice and deduct stock' })
  async convertOnlineOrderToInvoice(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(convertOnlineOrderToInvoiceSchema))
    dto: ConvertOnlineOrderToInvoiceInput,
  ) {
    return this.onlineOrdersService.convertOnlineOrderToInvoice(tenantId, user.sub, id, dto);
  }

  // ================= COURIER PROVIDERS & SHIPMENTS =================

  @Get('providers')
  @RequirePermissions(Permission.COMMERCE_VIEW)
  @ApiOperation({ summary: 'List registered courier providers and tenant configurations' })
  async listCourierProviders(@CurrentTenant() tenantId: string) {
    return this.shipmentsService.listProviders(tenantId);
  }

  @Post('providers/config')
  @RequirePermissions(Permission.COURIER_MANAGE)
  @ApiOperation({ summary: 'Create or update courier provider configuration for this shop' })
  async upsertCourierProviderConfig(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(upsertCourierProviderConfigSchema))
    dto: UpsertCourierProviderConfigInput,
  ) {
    return this.shipmentsService.upsertProviderConfig(tenantId, user.sub, dto);
  }

  @Get('shipments')
  @RequirePermissions(Permission.COMMERCE_VIEW)
  @ApiOperation({ summary: 'List courier shipments with tracking and COD status filters' })
  async listShipments(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(shipmentQuerySchema)) query: ShipmentQueryInput,
  ) {
    return this.shipmentsService.listShipments(tenantId, query);
  }

  @Post('shipments')
  @RequirePermissions(Permission.COURIER_MANAGE)
  @ApiOperation({ summary: 'Book a new shipment with a courier provider' })
  async createShipment(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createShipmentSchema)) dto: CreateShipmentInput,
  ) {
    return this.shipmentsService.createShipment(tenantId, user.sub, dto);
  }

  @Get('shipments/:id')
  @RequirePermissions(Permission.COMMERCE_VIEW)
  @ApiOperation({ summary: 'Get shipment details and tracking event timeline' })
  async getShipment(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.shipmentsService.getShipmentById(tenantId, id);
  }

  @Post('shipments/:id/simulate-webhook')
  @RequirePermissions(Permission.COURIER_MANAGE)
  @ApiOperation({ summary: 'Simulate a courier tracking webhook status update' })
  async simulateWebhook(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(simulateCourierWebhookSchema)) dto: SimulateCourierWebhookInput,
  ) {
    return this.shipmentsService.simulateWebhook(tenantId, user.sub, id, dto);
  }
}
