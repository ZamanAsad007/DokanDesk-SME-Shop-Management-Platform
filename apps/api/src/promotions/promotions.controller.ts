import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  Inject,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PromotionsService } from './promotions.service.js';
import {
  createPromotionSchema,
  updatePromotionSchema,
  promotionQuerySchema,
  previewPromotionsSchema,
  createBundleSchema,
  updateBundleSchema,
  bundleQuerySchema,
} from './dto/promotions.dto.js';
import type {
  CreatePromotionInput,
  UpdatePromotionInput,
  PromotionQueryInput,
  PreviewPromotionsInput,
  CreateBundleInput,
  UpdateBundleInput,
  BundleQueryInput,
} from './dto/promotions.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Permission } from '@dokandesk/shared';

@ApiTags('Promotions & Bundles')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller()
export class PromotionsController {
  constructor(@Inject(PromotionsService) private readonly promotionsService: PromotionsService) {}

  // ================= PROMOTIONS =================

  @Get('promotions')
  @RequireAnyPermissions(
    Permission.PROMOTIONS_MANAGE,
    Permission.SALES_CREATE,
    Permission.CATALOG_VIEW,
  )
  @ApiOperation({ summary: 'List promotions for the shop' })
  async listPromotions(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(promotionQuerySchema)) query: PromotionQueryInput,
  ) {
    return this.promotionsService.listPromotions(tenantId, query);
  }

  @Post('promotions/preview')
  @HttpCode(HttpStatus.OK)
  @RequireAnyPermissions(Permission.SALES_CREATE, Permission.PROMOTIONS_MANAGE)
  @ApiOperation({ summary: 'Preview applicable promotions on a POS cart' })
  async previewPromotions(
    @CurrentTenant() tenantId: string,
    @Body(new ZodValidationPipe(previewPromotionsSchema)) dto: PreviewPromotionsInput,
  ) {
    return this.promotionsService.previewCartPromotions(tenantId, dto);
  }

  @Get('promotions/:id')
  @RequireAnyPermissions(
    Permission.PROMOTIONS_MANAGE,
    Permission.SALES_CREATE,
    Permission.CATALOG_VIEW,
  )
  @ApiOperation({ summary: 'Get promotion details' })
  async getPromotion(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.promotionsService.getPromotion(tenantId, id);
  }

  @Post('promotions')
  @RequirePermissions(Permission.PROMOTIONS_MANAGE)
  @ApiOperation({ summary: 'Create a promotion rule' })
  async createPromotion(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createPromotionSchema)) dto: CreatePromotionInput,
  ) {
    return this.promotionsService.createPromotion(tenantId, user.sub, dto);
  }

  @Patch('promotions/:id')
  @RequirePermissions(Permission.PROMOTIONS_MANAGE)
  @ApiOperation({ summary: 'Update a promotion rule' })
  async updatePromotion(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updatePromotionSchema)) dto: UpdatePromotionInput,
  ) {
    return this.promotionsService.updatePromotion(tenantId, user.sub, id, dto);
  }

  @Delete('promotions/:id')
  @RequirePermissions(Permission.PROMOTIONS_MANAGE)
  @ApiOperation({ summary: 'Delete an unused promotion' })
  async deletePromotion(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.promotionsService.deletePromotion(tenantId, user.sub, id);
  }

  // ================= BUNDLES / KITS =================

  @Get('bundles')
  @RequireAnyPermissions(
    Permission.PROMOTIONS_MANAGE,
    Permission.CATALOG_VIEW,
    Permission.SALES_CREATE,
  )
  @ApiOperation({ summary: 'List product bundles and kits' })
  async listBundles(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(bundleQuerySchema)) query: BundleQueryInput,
  ) {
    return this.promotionsService.listBundles(tenantId, query);
  }

  @Get('bundles/availability')
  @RequireAnyPermissions(
    Permission.SALES_CREATE,
    Permission.INVENTORY_VIEW,
    Permission.CATALOG_VIEW,
    Permission.PROMOTIONS_MANAGE,
  )
  @ApiOperation({ summary: 'Get available bundle quantities in a branch from component stock' })
  async getBundleAvailability(
    @CurrentTenant() tenantId: string,
    @Query('branchId', ParseUUIDPipe) branchId: string,
  ) {
    return this.promotionsService.getBundleAvailability(tenantId, branchId);
  }

  @Get('bundles/:id')
  @RequireAnyPermissions(
    Permission.PROMOTIONS_MANAGE,
    Permission.CATALOG_VIEW,
    Permission.SALES_CREATE,
  )
  @ApiOperation({ summary: 'Get bundle details by bundle ID or product ID' })
  async getBundle(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.promotionsService.getBundle(tenantId, id);
  }

  @Post('bundles')
  @RequireAnyPermissions(Permission.PROMOTIONS_MANAGE, Permission.CATALOG_MANAGE)
  @ApiOperation({ summary: 'Create a product bundle or kit' })
  async createBundle(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createBundleSchema)) dto: CreateBundleInput,
  ) {
    return this.promotionsService.createBundle(tenantId, user.sub, dto);
  }

  @Patch('bundles/:id')
  @RequireAnyPermissions(Permission.PROMOTIONS_MANAGE, Permission.CATALOG_MANAGE)
  @ApiOperation({ summary: 'Update bundle pricing, status, or component items' })
  async updateBundle(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateBundleSchema)) dto: UpdateBundleInput,
  ) {
    return this.promotionsService.updateBundle(tenantId, user.sub, id, dto);
  }

  @Delete('bundles/:id')
  @RequireAnyPermissions(Permission.PROMOTIONS_MANAGE, Permission.CATALOG_MANAGE)
  @ApiOperation({ summary: 'Delete bundle definition (unmarks product as bundle)' })
  async deleteBundle(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.promotionsService.deleteBundle(tenantId, user.sub, id);
  }
}
