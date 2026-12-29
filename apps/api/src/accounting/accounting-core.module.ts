import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AccountingService } from './accounting.service.js';
import { AccountingReportsService } from './services/accounting-reports.service.js';

@Module({
  imports: [PrismaModule, AuthModule],
  providers: [AccountingService, AccountingReportsService],
  exports: [AccountingService, AccountingReportsService],
})
export class AccountingCoreModule {}
