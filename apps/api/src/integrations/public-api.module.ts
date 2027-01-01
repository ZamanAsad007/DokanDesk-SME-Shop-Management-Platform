import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { CommerceModule } from '../commerce/commerce.module.js';
import { ApiKeyRateLimitService } from './api-key-rate-limit.service.js';
import { ApiKeyGuard } from './guards/api-key.guard.js';
import { ApiKeyTenantInterceptor } from './interceptors/api-key-tenant.interceptor.js';
import { PublicApiService } from './public-api.service.js';
import { PublicApiController } from './public-api.controller.js';

@Module({
  imports: [PrismaModule, CommerceModule],
  controllers: [PublicApiController],
  providers: [
    ApiKeyRateLimitService,
    ApiKeyGuard,
    ApiKeyTenantInterceptor,
    PublicApiService,
  ],
  exports: [PublicApiService],
})
export class PublicApiModule {}
