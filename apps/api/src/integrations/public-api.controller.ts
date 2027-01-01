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
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiHeader,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import {
  ApiKeyScope,
  publicApiCreateOrderSchema,
  publicOrdersQuerySchema,
  publicProductsQuerySchema,
  publicSalesQuerySchema,
  publicStockQuerySchema,
  type PublicApiCreateOrderInput,
  type PublicOrdersQueryInput,
  type PublicProductsQueryInput,
  type PublicSalesQueryInput,
  type PublicStockQueryInput,
} from '@dokandesk/shared';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ApiKeyGuard } from './guards/api-key.guard.js';
import { ApiKeyTenantInterceptor } from './interceptors/api-key-tenant.interceptor.js';
import { RequireApiScopes } from './decorators/require-api-scopes.decorator.js';
import {
  CurrentApiKey,
  type ApiKeyRequestContext,
} from './decorators/current-api-key.decorator.js';
import { PublicApiService } from './public-api.service.js';

@ApiTags('Public API v1')
@ApiSecurity('api-key')
@ApiHeader({
  name: 'x-api-key',
  description: 'Tenant API key (shown once on creation)',
  required: true,
})
@SkipThrottle()
@UseGuards(ApiKeyGuard)
@UseInterceptors(ApiKeyTenantInterceptor)
@Controller('public/v1')
export class PublicApiController {
  constructor(@Inject(PublicApiService) private readonly publicApiService: PublicApiService) {}

  @Get('products')
  @RequireApiScopes(ApiKeyScope.PRODUCTS_READ)
  @ApiOperation({ summary: 'List tenant products (requires products:read scope)' })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'categoryId', required: false })
  @ApiQuery({ name: 'brandId', required: false })
  @ApiQuery({ name: 'activeOnly', required: false, type: Boolean })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Paginated product list' })
  @ApiResponse({ status: 401, description: 'Missing, invalid, expired, or revoked API key' })
  @ApiResponse({ status: 403, description: 'Missing required scope products:read' })
  @ApiResponse({ status: 429, description: 'Per-key rate limit exceeded' })
  async listProducts(
    @CurrentApiKey() apiKey: ApiKeyRequestContext,
    @Query(new ZodValidationPipe(publicProductsQuerySchema)) query: PublicProductsQueryInput,
  ) {
    return this.publicApiService.listProducts(apiKey.tenantId, query);
  }

  @Get('products/:id')
  @RequireApiScopes(ApiKeyScope.PRODUCTS_READ)
  @ApiOperation({ summary: 'Get a single product by ID (requires products:read scope)' })
  @ApiResponse({ status: 200, description: 'Product details' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  async getProduct(
    @CurrentApiKey() apiKey: ApiKeyRequestContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.publicApiService.getProduct(apiKey.tenantId, id);
  }

  @Get('stock')
  @RequireApiScopes(ApiKeyScope.STOCK_READ)
  @ApiOperation({ summary: 'Read stock levels across branches (requires stock:read scope)' })
  @ApiQuery({ name: 'branchId', required: false })
  @ApiQuery({ name: 'productId', required: false })
  @ApiQuery({ name: 'lowStockOnly', required: false, type: Boolean })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Paginated branch stock levels' })
  async listStock(
    @CurrentApiKey() apiKey: ApiKeyRequestContext,
    @Query(new ZodValidationPipe(publicStockQuerySchema)) query: PublicStockQueryInput,
  ) {
    return this.publicApiService.listStock(apiKey.tenantId, query);
  }

  @Post('orders')
  @RequireApiScopes(ApiKeyScope.ORDERS_CREATE)
  @ApiOperation({
    summary: 'Create an online order via API key (requires orders:create scope)',
  })
  @ApiResponse({ status: 201, description: 'Order created and order.created webhook queued' })
  async createOrder(
    @CurrentApiKey() apiKey: ApiKeyRequestContext,
    @Body(new ZodValidationPipe(publicApiCreateOrderSchema)) dto: PublicApiCreateOrderInput,
  ) {
    return this.publicApiService.createOrder(apiKey.tenantId, apiKey.id, dto);
  }

  @Get('orders')
  @RequireApiScopes(ApiKeyScope.ORDERS_READ)
  @ApiOperation({ summary: 'List online orders (requires orders:read scope)' })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Paginated order list' })
  async listOrders(
    @CurrentApiKey() apiKey: ApiKeyRequestContext,
    @Query(new ZodValidationPipe(publicOrdersQuerySchema)) query: PublicOrdersQueryInput,
  ) {
    return this.publicApiService.listOrders(apiKey.tenantId, query);
  }

  @Get('orders/:id')
  @RequireApiScopes(ApiKeyScope.ORDERS_READ)
  @ApiOperation({ summary: 'Get a single order by ID (requires orders:read scope)' })
  @ApiResponse({ status: 200, description: 'Order details' })
  @ApiResponse({ status: 404, description: 'Order not found' })
  async getOrder(
    @CurrentApiKey() apiKey: ApiKeyRequestContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.publicApiService.getOrder(apiKey.tenantId, id);
  }

  @Get('sales')
  @RequireApiScopes(ApiKeyScope.SALES_READ)
  @ApiOperation({
    summary: 'List sales invoices for reporting/export (requires sales:read scope)',
  })
  @ApiQuery({ name: 'branchId', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiResponse({ status: 200, description: 'Paginated sales summary' })
  async listSales(
    @CurrentApiKey() apiKey: ApiKeyRequestContext,
    @Query(new ZodValidationPipe(publicSalesQuerySchema)) query: PublicSalesQueryInput,
  ) {
    return this.publicApiService.listSales(apiKey.tenantId, query);
  }
}
