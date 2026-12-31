import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AccountingCoreModule } from '../accounting/accounting-core.module.js';
import { PromotionsModule } from '../promotions/promotions.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SalesController } from './sales.controller.js';
import { SalesPublicController } from './sales-public.controller.js';
import { SalesService } from './sales.service.js';
import { SaleInvoicePdfService } from './services/sale-invoice-pdf.service.js';

@Module({
  imports: [PrismaModule, AuthModule, InventoryModule, CustomersModule, AccountsModule, AccountingCoreModule, PromotionsModule, NotificationsModule],
  controllers: [SalesController, SalesPublicController],
  providers: [SalesService, SaleInvoicePdfService],
  exports: [SalesService],
})
export class SalesModule {}
