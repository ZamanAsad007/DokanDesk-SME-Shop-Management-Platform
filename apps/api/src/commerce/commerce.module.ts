import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AccountingCoreModule } from '../accounting/accounting-core.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OnlineOrdersService } from './online-orders.service.js';
import { ShipmentsService } from './shipments.service.js';
import { CodReconciliationService } from './cod-reconciliation.service.js';
import { CourierProviderRegistry } from './providers/mock-courier.providers.js';
import { CommerceController } from './commerce.controller.js';
import { CommercePublicController } from './commerce-public.controller.js';
import { CommerceWebhookController } from './commerce-webhook.controller.js';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    InventoryModule,
    CustomersModule,
    AccountsModule,
    AccountingCoreModule,
    NotificationsModule,
  ],
  controllers: [CommerceController, CommercePublicController, CommerceWebhookController],
  providers: [
    OnlineOrdersService,
    ShipmentsService,
    CodReconciliationService,
    CourierProviderRegistry,
  ],
  exports: [OnlineOrdersService, ShipmentsService, CodReconciliationService],
})
export class CommerceModule {}
