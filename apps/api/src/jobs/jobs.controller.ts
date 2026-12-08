import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  offsetPaginationSchema,
  Permission,
  triggerJobSchema,
  type OffsetPaginationInput,
  type TriggerJobInput,
} from '@dokandesk/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { JobsService } from './jobs.service.js';

@ApiTags('Jobs')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('jobs')
export class JobsController {
  constructor(@Inject(JobsService) private readonly jobsService: JobsService) {}

  @Get('reconciliations')
  @RequireAnyPermissions(Permission.SETTINGS_VIEW, Permission.REPORTS_ALL, Permission.AUDIT_VIEW)
  @ApiOperation({ summary: 'List stock and financial ledger reconciliation runs for current tenant' })
  async listReconciliations(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(offsetPaginationSchema)) query: OffsetPaginationInput,
  ) {
    return this.jobsService.listReconciliations(tenantId, query.page, query.limit);
  }

  @Post('run')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.SETTINGS_MANAGE)
  @ApiOperation({ summary: 'Manually run a scheduled job for the current tenant' })
  async runJob(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(triggerJobSchema)) dto: TriggerJobInput,
  ) {
    return this.jobsService.triggerTenantJob(tenantId, dto, `MANUAL:${user.email}`);
  }
}
