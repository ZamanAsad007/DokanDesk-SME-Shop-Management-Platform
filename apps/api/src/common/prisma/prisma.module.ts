import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import { PlanLimitsService } from '../platform/plan-limits.service.js';

@Global()
@Module({
  providers: [PrismaService, PlanLimitsService],
  exports: [PrismaService, PlanLimitsService],
})
export class PrismaModule {}
