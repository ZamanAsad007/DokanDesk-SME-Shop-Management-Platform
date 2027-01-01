import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { WebhooksService } from './webhooks.service.js';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [WebhooksService],
  exports: [WebhooksService],
})
export class WebhooksCoreModule {}
