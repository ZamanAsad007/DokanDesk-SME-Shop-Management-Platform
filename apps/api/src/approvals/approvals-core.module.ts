import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../common/prisma/prisma.module.js';
import { ApprovalsCoreService } from './approvals-core.service.js';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [ApprovalsCoreService],
  exports: [ApprovalsCoreService],
})
export class ApprovalsCoreModule {}
