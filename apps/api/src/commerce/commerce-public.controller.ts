import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  PUBLIC_CATALOG_THROTTLE_LIMIT,
  PUBLIC_CATALOG_THROTTLE_TTL_MS,
  PUBLIC_ORDER_THROTTLE_LIMIT,
  PUBLIC_ORDER_THROTTLE_TTL_MS,
} from '../common/security/security.config.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  publicCatalogQuerySchema,
  submitPublicOrderSchema,
  type PublicCatalogQueryInput,
  type SubmitPublicOrderInput,
} from './dto/commerce.dto.js';
import { OnlineOrdersService } from './online-orders.service.js';

@ApiTags('Public Shop Catalog & Orders')
@Controller('public')
export class CommercePublicController {
  constructor(
    @Inject(OnlineOrdersService) private readonly onlineOrdersService: OnlineOrdersService,
  ) {}

  @Get('catalog/:slug')
  @Throttle({
    default: { limit: PUBLIC_CATALOG_THROTTLE_LIMIT, ttl: PUBLIC_CATALOG_THROTTLE_TTL_MS },
  })
  @ApiOperation({ summary: 'Browse a shop public catalog by slug with search and pagination' })
  async getPublicCatalog(
    @Param('slug') slug: string,
    @Query(new ZodValidationPipe(publicCatalogQuerySchema)) query: PublicCatalogQueryInput,
  ) {
    return this.onlineOrdersService.getPublicCatalogBySlug(slug, query);
  }

  @Post('catalog/:slug/orders')
  @Throttle({
    default: { limit: PUBLIC_ORDER_THROTTLE_LIMIT, ttl: PUBLIC_ORDER_THROTTLE_TTL_MS },
  })
  @ApiOperation({ summary: 'Submit an online order request from a shop public catalog' })
  async submitPublicOrder(
    @Param('slug') slug: string,
    @Body(new ZodValidationPipe(submitPublicOrderSchema)) dto: SubmitPublicOrderInput,
  ) {
    return this.onlineOrdersService.submitPublicOrder(slug, dto);
  }

  @Get('orders/:token')
  @Throttle({
    default: { limit: PUBLIC_CATALOG_THROTTLE_LIMIT, ttl: PUBLIC_CATALOG_THROTTLE_TTL_MS },
  })
  @ApiOperation({ summary: 'Check public online order status via opaque token (no PII in URL)' })
  async getPublicOrderStatus(@Param('token') token: string) {
    return this.onlineOrdersService.getPublicOrderStatus(token);
  }
}
