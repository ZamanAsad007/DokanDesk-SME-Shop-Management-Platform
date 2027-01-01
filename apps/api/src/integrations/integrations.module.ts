import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ApiKeysService } from './api-keys.service.js';
import { ApiKeysController } from './api-keys.controller.js';
import { WebhooksController } from './webhooks.controller.js';
import { PublicApiModule } from './public-api.module.js';

@Module({
  imports: [PrismaModule, AuthModule, PublicApiModule],
  controllers: [ApiKeysController, WebhooksController],
  providers: [ApiKeysService],
  exports: [ApiKeysService, PublicApiModule],
})
export class IntegrationsModule {}
