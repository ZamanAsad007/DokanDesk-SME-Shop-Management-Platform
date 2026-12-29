import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AccountingCoreModule } from '../accounting/accounting-core.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { B2bService } from './b2b.service.js';
import { B2bController } from './b2b.controller.js';
import { B2bPublicController } from './b2b-public.controller.js';
import { B2bDocumentPdfService } from './services/b2b-document-pdf.service.js';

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
  controllers: [B2bController, B2bPublicController],
  providers: [B2bService, B2bDocumentPdfService],
  exports: [B2bService],
})
export class B2bModule {}
