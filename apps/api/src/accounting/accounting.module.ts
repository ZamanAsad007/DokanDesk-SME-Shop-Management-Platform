import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AccountingCoreModule } from './accounting-core.module.js';
import { AccountingController } from './accounting.controller.js';
import { BankReconciliationService } from './services/bank-reconciliation.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AccountingCoreModule, AccountsModule],
  controllers: [AccountingController],
  providers: [BankReconciliationService],
  exports: [AccountingCoreModule, BankReconciliationService],
})
export class AccountingModule {}
