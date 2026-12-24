import { Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { WarrantyController } from './warranty.controller.js';
import { WarrantyService } from './warranty.service.js';

@Module({
  imports: [PrismaModule, AuthModule, InventoryModule],
  controllers: [WarrantyController],
  providers: [WarrantyService],
  exports: [WarrantyService],
})
export class WarrantyModule {}
