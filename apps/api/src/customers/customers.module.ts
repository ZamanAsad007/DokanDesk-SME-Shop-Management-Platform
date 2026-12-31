import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AccountingCoreModule } from '../accounting/accounting-core.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { CustomersController } from './customers.controller.js';
import { CustomersPublicController } from './customers-public.controller.js';
import { CustomersService } from './customers.service.js';
import { CustomerStatementPdfService } from './services/customer-statement-pdf.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AccountsModule, AccountingCoreModule, NotificationsModule],
  controllers: [CustomersController, CustomersPublicController],
  providers: [CustomersService, CustomerStatementPdfService],
  exports: [CustomersService],
})
export class CustomersModule {}
