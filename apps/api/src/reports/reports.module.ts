import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AccountingCoreModule } from '../accounting/accounting-core.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { ProductionModule } from '../production/production.module.js';
import { HrModule } from '../hr/hr.module.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';
import { ReportExportService } from './services/report-export.service.js';
import { ReportExportRendererService } from './services/report-export-renderer.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AccountsModule, AccountingCoreModule, CustomersModule, ProductionModule, HrModule],
  controllers: [ReportsController],
  providers: [ReportsService, ReportExportService, ReportExportRendererService],
  exports: [ReportsService, ReportExportService],
})
export class ReportsModule {}
