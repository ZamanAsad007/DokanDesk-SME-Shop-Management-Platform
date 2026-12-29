import { Module } from '@nestjs/common';
import { PurchasingService } from './purchasing.service.js';
import { PurchasingController } from './purchasing.controller.js';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AccountingCoreModule } from '../accounting/accounting-core.module.js';

@Module({
  imports: [PrismaModule, AuthModule, InventoryModule, AccountsModule, AccountingCoreModule],
  controllers: [PurchasingController],
  providers: [PurchasingService],
  exports: [PurchasingService],
})
export class PurchasingModule {}
