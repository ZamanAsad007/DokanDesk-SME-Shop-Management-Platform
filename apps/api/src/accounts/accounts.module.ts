import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AccountingCoreModule } from '../accounting/accounting-core.module.js';
import { AccountsController } from './accounts.controller.js';
import { AccountsService } from './accounts.service.js';
import { ExpenseAttachmentService } from './services/expense-attachment.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AccountingCoreModule],
  controllers: [AccountsController],
  providers: [AccountsService, ExpenseAttachmentService],
  exports: [AccountsService],
})
export class AccountsModule {}
