import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createPlanSchema,
  superAdminTenantsQuerySchema,
  triggerJobSchema,
  updatePlanSchema,
  updateTenantPlanSchema,
  updateTenantStatusSchema,
  type CreatePlanInput,
  type SuperAdminTenantsQueryInput,
  type TriggerJobInput,
  type UpdatePlanInput,
  type UpdateTenantPlanInput,
  type UpdateTenantStatusInput,
} from '@dokandesk/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { SuperAdminGuard } from '../auth/guards/super-admin.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { SuperAdminService } from './super-admin.service.js';
import { JobsService } from '../jobs/jobs.service.js';

@ApiTags('Super Admin')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@Controller('super-admin')
export class SuperAdminController {
  constructor(
    @Inject(SuperAdminService) private readonly superAdminService: SuperAdminService,
    @Inject(JobsService) private readonly jobsService: JobsService,
  ) {}

  @Get('overview')
  @ApiOperation({ summary: 'Get platform-wide super-admin metrics and plan breakdown' })
  async getOverview() {
    return this.superAdminService.getOverview();
  }

  @Get('tenants')
  @ApiOperation({ summary: 'List all tenants with plan, status, and usage stats' })
  async listTenants(
    @Query(new ZodValidationPipe(superAdminTenantsQuerySchema)) query: SuperAdminTenantsQueryInput,
  ) {
    return this.superAdminService.listTenants(query);
  }

  @Get('tenants/:id')
  @ApiOperation({ summary: 'Get detailed tenant overview, usage, and health logs' })
  async getTenant(@Param('id', ParseUUIDPipe) id: string) {
    return this.superAdminService.getTenantDetail(id);
  }

  @Patch('tenants/:id/plan')
  @ApiOperation({ summary: 'Assign a subscription plan to a tenant' })
  async updateTenantPlan(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(updateTenantPlanSchema)) dto: UpdateTenantPlanInput,
  ) {
    return this.superAdminService.updateTenantPlan(id, dto, user.email);
  }

  @Patch('tenants/:id/status')
  @ApiOperation({ summary: 'Suspend or reactivate a tenant shop' })
  async updateTenantStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(updateTenantStatusSchema)) dto: UpdateTenantStatusInput,
  ) {
    return this.superAdminService.updateTenantStatus(id, dto, user.email);
  }

  @Get('plans')
  @ApiOperation({ summary: 'List all subscription plans and feature flags' })
  async listPlans() {
    return this.superAdminService.listPlans();
  }

  @Post('plans')
  @ApiOperation({ summary: 'Create a new subscription plan' })
  async createPlan(@Body(new ZodValidationPipe(createPlanSchema)) dto: CreatePlanInput) {
    return this.superAdminService.createPlan(dto);
  }

  @Patch('plans/:id')
  @ApiOperation({ summary: 'Update subscription plan limits or feature flags' })
  async updatePlan(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updatePlanSchema)) dto: UpdatePlanInput,
  ) {
    return this.superAdminService.updatePlan(id, dto);
  }

  @Post('jobs/run')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Trigger a scheduled platform job across all or selected tenant' })
  async runPlatformJob(
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(triggerJobSchema)) dto: TriggerJobInput,
  ) {
    return this.jobsService.executeJob({
      jobType: dto.jobType,
      tenantId: dto.tenantId,
      minDueDays: dto.minDueDays,
      triggeredBy: `SUPER_ADMIN:${user.email}`,
    });
  }

  @Post('tenants/:id/deletion-requests/:requestId/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Execute/complete a scheduled tenant deletion request' })
  async completeDeletionRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: AuthTokenPayload,
  ) {
    return this.superAdminService.completeDeletionRequest(id, requestId, user.email);
  }
}
