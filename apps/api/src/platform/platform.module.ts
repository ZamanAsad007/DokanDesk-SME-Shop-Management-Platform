import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { PlatformService } from './platform.service.js';
import { SuperAdminService } from './super-admin.service.js';
import { PlatformController } from './platform.controller.js';
import { SuperAdminController } from './super-admin.controller.js';

@Module({
  imports: [AuthModule, JobsModule],
  controllers: [PlatformController, SuperAdminController],
  providers: [PlatformService, SuperAdminService],
  exports: [PlatformService, SuperAdminService],
})
export class PlatformModule {}
