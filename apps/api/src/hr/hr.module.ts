import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AccountingCoreModule } from '../accounting/accounting-core.module.js';
import { HrController } from './hr.controller.js';
import { HrService } from './hr.service.js';
import { PayslipPdfService } from './services/payslip-pdf.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AccountsModule, AccountingCoreModule],
  controllers: [HrController],
  providers: [HrService, PayslipPdfService],
  exports: [HrService],
})
export class HrModule {}
