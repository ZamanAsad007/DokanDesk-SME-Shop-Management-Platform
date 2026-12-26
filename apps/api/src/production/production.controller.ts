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
import { ProductionService } from './production.service.js';
import {
  createRecipeSchema,
  updateRecipeSchema,
  recipeQuerySchema,
  createProductionOrderSchema,
  productionOrderQuerySchema,
  completeProductionOrderSchema,
  cancelProductionOrderSchema,
  recordWastageLogSchema,
  wastageQuerySchema,
  productionYieldReportQuerySchema,
} from './dto/production.dto.js';
import type {
  CreateRecipeInput,
  UpdateRecipeInput,
  RecipeQueryInput,
  CreateProductionOrderInput,
  ProductionOrderQueryInput,
  CompleteProductionOrderInput,
  CancelProductionOrderInput,
  RecordWastageLogInput,
  WastageQueryInput,
  ProductionYieldReportQueryInput,
} from './dto/production.dto.js';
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

@ApiTags('Production & Recipes')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('production')
export class ProductionController {
  constructor(@Inject(ProductionService) private readonly productionService: ProductionService) {}

  // ================= RECIPES (BOM) =================

  @Get('recipes')
  @RequireAnyPermissions(Permission.PRODUCTION_VIEW, Permission.PRODUCTION_MANAGE)
  @ApiOperation({ summary: 'List BOM recipes with estimated batch and unit costs' })
  async listRecipes(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(recipeQuerySchema)) query: RecipeQueryInput,
  ) {
    return this.productionService.listRecipes(tenantId, query);
  }

  @Get('recipes/:id')
  @RequireAnyPermissions(Permission.PRODUCTION_VIEW, Permission.PRODUCTION_MANAGE)
  @ApiOperation({ summary: 'Get recipe (BOM) details' })
  async getRecipe(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.productionService.getRecipeById(tenantId, id);
  }

  @Post('recipes')
  @RequirePermissions(Permission.PRODUCTION_MANAGE)
  @ApiOperation({ summary: 'Create a BOM recipe for a finished product' })
  async createRecipe(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createRecipeSchema)) dto: CreateRecipeInput,
  ) {
    return this.productionService.createRecipe(tenantId, user.sub, dto);
  }

  @Patch('recipes/:id')
  @RequirePermissions(Permission.PRODUCTION_MANAGE)
  @ApiOperation({ summary: 'Update a BOM recipe' })
  async updateRecipe(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateRecipeSchema)) dto: UpdateRecipeInput,
  ) {
    return this.productionService.updateRecipe(tenantId, id, dto);
  }

  @Delete('recipes/:id')
  @RequirePermissions(Permission.PRODUCTION_MANAGE)
  @ApiOperation({ summary: 'Delete an unused recipe or deactivate a recipe with existing orders' })
  async deleteRecipe(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.productionService.deleteRecipe(tenantId, id);
  }

  // ================= PRODUCTION ORDERS =================

  @Get('orders')
  @RequireAnyPermissions(Permission.PRODUCTION_VIEW, Permission.PRODUCTION_MANAGE)
  @ApiOperation({ summary: 'List production orders' })
  async listOrders(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(productionOrderQuerySchema)) query: ProductionOrderQueryInput,
  ) {
    return this.productionService.listOrders(tenantId, query);
  }

  @Get('orders/:id')
  @RequireAnyPermissions(Permission.PRODUCTION_VIEW, Permission.PRODUCTION_MANAGE)
  @ApiOperation({ summary: 'Get production order details with materials and wastage logs' })
  async getOrder(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.productionService.getOrderById(tenantId, id);
  }

  @Post('orders')
  @RequirePermissions(Permission.PRODUCTION_MANAGE)
  @ApiOperation({ summary: 'Create a draft production order from a recipe' })
  async createOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createProductionOrderSchema)) dto: CreateProductionOrderInput,
  ) {
    return this.productionService.createOrder(tenantId, user.sub, dto);
  }

  @Post('orders/:id/start')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTION_MANAGE)
  @ApiOperation({ summary: 'Start production order and atomically consume planned raw materials' })
  async startOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.productionService.startOrder(tenantId, user.sub, id);
  }

  @Post('orders/:id/complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTION_MANAGE)
  @ApiOperation({
    summary:
      'Atomically consume/reconcile raw materials, produce finished goods, log wastage, and roll up weighted-average cost',
  })
  async completeOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(completeProductionOrderSchema)) dto: CompleteProductionOrderInput,
  ) {
    return this.productionService.completeOrder(tenantId, user.sub, id, dto);
  }

  @Post('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PRODUCTION_MANAGE)
  @ApiOperation({
    summary: 'Cancel a draft or in-progress production order (reversing consumed raw materials)',
  })
  async cancelOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(cancelProductionOrderSchema)) dto: CancelProductionOrderInput,
  ) {
    return this.productionService.cancelOrder(tenantId, user.sub, id, dto);
  }

  // ================= WASTAGE LOGS & YIELD REPORT =================

  @Get('wastage')
  @RequireAnyPermissions(Permission.PRODUCTION_VIEW, Permission.PRODUCTION_MANAGE)
  @ApiOperation({ summary: 'List production wastage logs' })
  async listWastage(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(wastageQuerySchema)) query: WastageQueryInput,
  ) {
    return this.productionService.listWastageLogs(tenantId, query);
  }

  @Post('wastage')
  @RequirePermissions(Permission.PRODUCTION_MANAGE)
  @ApiOperation({ summary: 'Record a production wastage log entry' })
  async recordWastage(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(recordWastageLogSchema)) dto: RecordWastageLogInput,
  ) {
    return this.productionService.recordWastageLog(tenantId, user.sub, dto);
  }

  @Get('reports/yield-variance')
  @RequireAnyPermissions(
    Permission.PRODUCTION_VIEW,
    Permission.PRODUCTION_MANAGE,
    Permission.REPORTS_ALL,
    Permission.REPORTS_STOCK,
  )
  @ApiOperation({ summary: 'Get planned vs actual production yield variance report' })
  async getYieldVariance(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(productionYieldReportQuerySchema))
    query: ProductionYieldReportQueryInput,
  ) {
    return this.productionService.getYieldVarianceReport(tenantId, query);
  }
}
