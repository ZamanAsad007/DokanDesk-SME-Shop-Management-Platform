import {
  Body,
  Controller,
  Delete,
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
  Permission,
  approvalRequestsQuerySchema,
  createApprovalRequestSchema,
  createApprovalRuleSchema,
  reviewApprovalRequestSchema,
  updateApprovalRuleSchema,
  type ApprovalRequestsQueryInput,
  type CreateApprovalRequestInput,
  type CreateApprovalRuleInput,
  type ReviewApprovalRequestInput,
  type UpdateApprovalRuleInput,
} from '@dokandesk/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { ApprovalsService } from './approvals.service.js';

@ApiTags('Approvals')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('approvals')
export class ApprovalsController {
  constructor(@Inject(ApprovalsService) private readonly approvalsService: ApprovalsService) {}

  // ================= RULES =================

  @Get('rules')
  @RequirePermissions(Permission.APPROVALS_VIEW)
  @ApiOperation({ summary: 'List maker-checker approval rules for the tenant' })
  async listRules(@CurrentTenant() tenantId: string) {
    return this.approvalsService.listRules(tenantId);
  }

  @Post('rules')
  @RequirePermissions(Permission.APPROVALS_MANAGE)
  @ApiOperation({ summary: 'Create a maker-checker approval rule' })
  async createRule(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createApprovalRuleSchema)) dto: CreateApprovalRuleInput,
  ) {
    return this.approvalsService.createRule(tenantId, user.sub, dto);
  }

  @Patch('rules/:id')
  @RequirePermissions(Permission.APPROVALS_MANAGE)
  @ApiOperation({ summary: 'Update a maker-checker approval rule' })
  async updateRule(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateApprovalRuleSchema)) dto: UpdateApprovalRuleInput,
  ) {
    return this.approvalsService.updateRule(tenantId, user.sub, id, dto);
  }

  @Delete('rules/:id')
  @RequirePermissions(Permission.APPROVALS_MANAGE)
  @ApiOperation({ summary: 'Delete a maker-checker approval rule' })
  async deleteRule(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.approvalsService.deleteRule(tenantId, user.sub, id);
  }

  // ================= REQUESTS & INBOX =================

  @Get('requests')
  @ApiOperation({ summary: 'List approval requests (inbox for reviewers, or own requests for makers)' })
  async listRequests(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Query(new ZodValidationPipe(approvalRequestsQuerySchema)) query: ApprovalRequestsQueryInput,
  ) {
    return this.approvalsService.listRequests(tenantId, user, query);
  }

  @Post('requests')
  @ApiOperation({ summary: 'Submit a maker-checker approval request explicitly' })
  async submitRequest(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createApprovalRequestSchema)) dto: CreateApprovalRequestInput,
  ) {
    return this.approvalsService.submitRequest(tenantId, user, dto);
  }

  @Get('requests/:id')
  @ApiOperation({ summary: 'Get approval request details' })
  async getRequestById(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.approvalsService.getRequestById(tenantId, user, id);
  }

  @Post('requests/:id/approve')
  @RequirePermissions(Permission.APPROVALS_REVIEW)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve a pending request (executes once; self-approval blocked; double-approve is no-op)' })
  async approveRequest(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewApprovalRequestSchema)) dto: ReviewApprovalRequestInput,
  ) {
    return this.approvalsService.approveRequest(tenantId, user, id, dto);
  }

  @Post('requests/:id/reject')
  @RequirePermissions(Permission.APPROVALS_REVIEW)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject a pending approval request' })
  async rejectRequest(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reviewApprovalRequestSchema)) dto: ReviewApprovalRequestInput,
  ) {
    return this.approvalsService.rejectRequest(tenantId, user, id, dto);
  }

  @Post('requests/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel own pending approval request' })
  async cancelRequest(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.approvalsService.cancelRequest(tenantId, user, id);
  }

  // ================= NOTIFICATIONS =================

  @Get('notifications')
  @ApiOperation({ summary: 'List approval inbox notifications for current user' })
  async listNotifications(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Query('unreadOnly') unreadOnly?: string,
  ) {
    return this.approvalsService.listNotifications(
      tenantId,
      user.sub,
      unreadOnly === 'true',
    );
  }

  @Post('notifications/:id/read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark an approval notification as read' })
  async markNotificationRead(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.approvalsService.markNotificationRead(tenantId, user.sub, id);
  }

  @Post('notifications/read-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark all approval notifications as read for current user' })
  async markAllNotificationsRead(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
  ) {
    return this.approvalsService.markAllNotificationsRead(tenantId, user.sub);
  }
}
