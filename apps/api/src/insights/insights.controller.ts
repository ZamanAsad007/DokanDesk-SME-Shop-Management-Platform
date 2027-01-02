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
  abcAnalysisQuerySchema,
  alertsQuerySchema,
  basketAnalysisQuerySchema,
  cashierAnomaliesQuerySchema,
  createAlertRuleSchema,
  demandForecastQuerySchema,
  evaluateAlertsSchema,
  marginAnalysisQuerySchema,
  posSuggestionsQuerySchema,
  sendWeeklyDigestSchema,
  stockAgingQuerySchema,
  updateAlertRuleSchema,
  updateAlertStatusSchema,
  type AbcAnalysisQueryInput,
  type AlertsQueryInput,
  type BasketAnalysisQueryInput,
  type CashierAnomaliesQueryInput,
  type CreateAlertRuleInput,
  type DemandForecastQueryInput,
  type EvaluateAlertsInput,
  type MarginAnalysisQueryInput,
  type PosSuggestionsQueryInput,
  type SendWeeklyDigestInput,
  type StockAgingQueryInput,
  type UpdateAlertRuleInput,
  type UpdateAlertStatusInput,
} from '@dokandesk/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { BranchAccessGuard } from '../auth/guards/branch-access.guard.js';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { InsightsService } from './insights.service.js';

@ApiTags('Insights & Fraud Signals')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard, BranchAccessGuard)
@Controller('insights')
export class InsightsController {
  constructor(@Inject(InsightsService) private readonly insightsService: InsightsService) {}

  @Get('abc')
  @RequireAnyPermissions(
    Permission.INSIGHTS_VIEW,
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_STOCK,
  )
  @ApiOperation({ summary: 'ABC (Pareto) analysis of products by revenue, profit, or quantity' })
  async getAbcAnalysis(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(abcAnalysisQuerySchema)) query: AbcAnalysisQueryInput,
  ) {
    return this.insightsService.getAbcAnalysis(tenantId, query);
  }

  @Get('margins')
  @RequireAnyPermissions(
    Permission.INSIGHTS_VIEW,
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
  )
  @ApiOperation({ summary: 'Product and category gross margin analysis' })
  async getMarginAnalysis(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(marginAnalysisQuerySchema)) query: MarginAnalysisQueryInput,
  ) {
    return this.insightsService.getMarginAnalysis(tenantId, query);
  }

  @Get('stock-aging')
  @RequireAnyPermissions(
    Permission.INSIGHTS_VIEW,
    Permission.REPORTS_ALL,
    Permission.REPORTS_STOCK,
  )
  @ApiOperation({ summary: 'Slow and dead stock aging buckets (0-30, 31-60, 61-90, 90+ days)' })
  async getStockAging(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(stockAgingQuerySchema)) query: StockAgingQueryInput,
  ) {
    return this.insightsService.getStockAging(tenantId, query);
  }

  @Get('basket')
  @RequireAnyPermissions(
    Permission.INSIGHTS_VIEW,
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
  )
  @ApiOperation({ summary: 'Basket analysis (frequently bought together pairs with confidence and lift)' })
  async getBasketAnalysis(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(basketAnalysisQuerySchema)) query: BasketAnalysisQueryInput,
  ) {
    return this.insightsService.getBasketAnalysis(tenantId, query);
  }

  @Get('pos-suggestions')
  @RequireAnyPermissions(Permission.SALES_CREATE, Permission.INSIGHTS_VIEW)
  @ApiOperation({ summary: 'Live POS cross-sell product suggestions based on current cart items' })
  async getPosSuggestions(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(posSuggestionsQuerySchema)) query: PosSuggestionsQueryInput,
  ) {
    return this.insightsService.getPosSuggestions(tenantId, query);
  }

  @Get('forecast')
  @RequireAnyPermissions(
    Permission.INSIGHTS_VIEW,
    Permission.REPORTS_ALL,
    Permission.REPORTS_STOCK,
  )
  @ApiOperation({
    summary: 'Seasonality-aware moving average demand forecast and reorder suggestions',
  })
  async getDemandForecast(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(demandForecastQuerySchema)) query: DemandForecastQueryInput,
  ) {
    return this.insightsService.getDemandForecast(tenantId, query);
  }

  @Get('anomalies')
  @RequireAnyPermissions(
    Permission.INSIGHTS_VIEW,
    Permission.REPORTS_ALL,
    Permission.AUDIT_VIEW,
  )
  @ApiOperation({
    summary: 'Cashier anomaly & fraud signals (voids, discounts, returns, cash variance, after-hours)',
  })
  async getCashierAnomalies(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(cashierAnomaliesQuerySchema)) query: CashierAnomaliesQueryInput,
  ) {
    return this.insightsService.getCashierAnomalies(tenantId, query);
  }

  // ================= ALERT RULES & ALERTS =================

  @Get('alert-rules')
  @RequireAnyPermissions(Permission.INSIGHTS_VIEW, Permission.INSIGHTS_MANAGE)
  @ApiOperation({ summary: 'List anomaly and insight alert rules with thresholds' })
  async listAlertRules(@CurrentTenant() tenantId: string) {
    return this.insightsService.listAlertRules(tenantId);
  }

  @Post('alert-rules')
  @RequirePermissions(Permission.INSIGHTS_MANAGE)
  @ApiOperation({ summary: 'Create a custom insight or anomaly alert rule' })
  async createAlertRule(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createAlertRuleSchema)) dto: CreateAlertRuleInput,
  ) {
    return this.insightsService.createAlertRule(tenantId, user.sub, dto);
  }

  @Patch('alert-rules/:id')
  @RequirePermissions(Permission.INSIGHTS_MANAGE)
  @ApiOperation({ summary: 'Update an alert rule threshold or enabled state' })
  async updateAlertRule(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateAlertRuleSchema)) dto: UpdateAlertRuleInput,
  ) {
    return this.insightsService.updateAlertRule(tenantId, id, dto);
  }

  @Delete('alert-rules/:id')
  @RequirePermissions(Permission.INSIGHTS_MANAGE)
  @ApiOperation({ summary: 'Delete an alert rule' })
  async deleteAlertRule(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.insightsService.deleteAlertRule(tenantId, id);
  }

  @Get('alerts')
  @RequireAnyPermissions(Permission.INSIGHTS_VIEW, Permission.INSIGHTS_MANAGE)
  @ApiOperation({ summary: 'List generated insight and fraud signal alerts' })
  async listAlerts(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(alertsQuerySchema)) query: AlertsQueryInput,
  ) {
    return this.insightsService.listAlerts(tenantId, query);
  }

  @Post('alerts/evaluate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.INSIGHTS_MANAGE)
  @ApiOperation({ summary: 'Evaluate enabled alert rules and persist triggered alerts' })
  async evaluateAlerts(
    @CurrentTenant() tenantId: string,
    @Body(new ZodValidationPipe(evaluateAlertsSchema)) dto: EvaluateAlertsInput,
  ) {
    return this.insightsService.evaluateAlertRules(tenantId, dto);
  }

  @Patch('alerts/:id/status')
  @RequirePermissions(Permission.INSIGHTS_MANAGE)
  @ApiOperation({ summary: 'Acknowledge, resolve, dismiss, or reopen an insight alert' })
  async updateAlertStatus(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateAlertStatusSchema)) dto: UpdateAlertStatusInput,
  ) {
    return this.insightsService.updateAlertStatus(tenantId, user.sub, id, dto);
  }

  @Post('digest/send')
  @HttpCode(HttpStatus.OK)
  @RequireAnyPermissions(Permission.INSIGHTS_MANAGE, Permission.SETTINGS_MANAGE)
  @ApiOperation({ summary: 'Send weekly insights and fraud signals digest email now' })
  async sendWeeklyDigest(
    @CurrentTenant() tenantId: string,
    @Body(new ZodValidationPipe(sendWeeklyDigestSchema)) dto: SendWeeklyDigestInput,
  ) {
    return this.insightsService.sendWeeklyDigestForTenant(tenantId, dto);
  }
}
