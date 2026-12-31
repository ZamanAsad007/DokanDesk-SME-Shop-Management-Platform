import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  Inject,
  Res,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiProduces } from '@nestjs/swagger';
import type { Response } from 'express';
import { ReportsService } from './reports.service.js';
import { ReportExportService } from './services/report-export.service.js';
import {
  dashboardQuerySchema,
  reportDateRangeQuerySchema,
  salesByProductQuerySchema,
  salesByCashierQuerySchema,
  stockValuationQuerySchema,
  deadStockQuerySchema,
  lowStockReportQuerySchema,
  shiftReportQuerySchema,
  createReportExportSchema,
  reportExportQuerySchema,
  productionYieldReportQuerySchema,
  payrollSummaryReportQuerySchema,
} from './dto/reports.dto.js';
import type {
  DashboardQueryInput,
  ReportDateRangeQueryInput,
  SalesByProductQueryInput,
  SalesByCashierQueryInput,
  StockValuationQueryInput,
  DeadStockQueryInput,
  LowStockReportQueryInput,
  ShiftReportQueryInput,
  CreateReportExportInput,
  ReportExportQueryInput,
  ProductionYieldReportQueryInput,
  PayrollSummaryReportQueryInput,
} from './dto/reports.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { BranchAccessGuard } from '../auth/guards/branch-access.guard.js';
import { RequireAnyPermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  Permission,
  satisfactionReportQuerySchema,
  type SatisfactionReportQueryInput,
} from '@dokandesk/shared';

@ApiTags('Reports & Dashboard')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard, BranchAccessGuard)
@Controller('reports')
export class ReportsController {
  constructor(
    @Inject(ReportsService) private readonly reportsService: ReportsService,
    @Inject(ReportExportService) private readonly reportExportService: ReportExportService,
  ) {}

  @Get('catalog')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_STOCK,
    Permission.REPORTS_OWN_SHIFT,
  )
  @ApiOperation({ summary: 'List available reports, filters, and export formats' })
  getCatalog() {
    return this.reportsService.getCatalog();
  }

  @Get('dashboard')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_STOCK,
    Permission.REPORTS_OWN_SHIFT,
  )
  @ApiOperation({
    summary: 'Dashboard KPIs: today sales, profit, cash in hand, dues, low stock, trends',
  })
  async getDashboardSummary(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Query(new ZodValidationPipe(dashboardQuerySchema)) query: DashboardQueryInput,
  ) {
    return this.reportsService.getDashboardSummary(tenantId, user, query);
  }

  @Get('sales/by-day')
  @RequireAnyPermissions(Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL)
  @ApiOperation({ summary: 'Daily sales and gross profit report' })
  async getSalesByDay(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(reportDateRangeQuerySchema)) query: ReportDateRangeQueryInput,
  ) {
    return this.reportsService.getSalesByDay(tenantId, query);
  }

  @Get('sales/by-product')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_STOCK,
  )
  @ApiOperation({ summary: 'Sales breakdown by product' })
  async getSalesByProduct(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(salesByProductQuerySchema)) query: SalesByProductQueryInput,
  ) {
    return this.reportsService.getSalesByProduct(tenantId, query);
  }

  @Get('sales/by-category')
  @RequireAnyPermissions(Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL)
  @ApiOperation({ summary: 'Sales breakdown by category' })
  async getSalesByCategory(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(reportDateRangeQuerySchema)) query: ReportDateRangeQueryInput,
  ) {
    return this.reportsService.getSalesByCategory(tenantId, query);
  }

  @Get('sales/by-cashier')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_OWN_SHIFT,
  )
  @ApiOperation({ summary: 'Sales breakdown by cashier' })
  async getSalesByCashier(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Query(new ZodValidationPipe(salesByCashierQuerySchema)) query: SalesByCashierQueryInput,
  ) {
    return this.reportsService.getSalesByCashier(tenantId, user, query);
  }

  @Get('sales/by-branch')
  @RequireAnyPermissions(Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL)
  @ApiOperation({ summary: 'Sales breakdown by branch' })
  async getSalesByBranch(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(reportDateRangeQuerySchema)) query: ReportDateRangeQueryInput,
  ) {
    return this.reportsService.getSalesByBranch(tenantId, query);
  }

  @Get('profit/by-product')
  @RequireAnyPermissions(Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL)
  @ApiOperation({ summary: 'Profit and margin analysis by product' })
  async getProfitByProduct(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(salesByProductQuerySchema)) query: SalesByProductQueryInput,
  ) {
    return this.reportsService.getProfitByProduct(tenantId, query);
  }

  @Get('inventory/stock-valuation')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_STOCK,
    Permission.REPORTS_FINANCIAL,
  )
  @ApiOperation({ summary: 'Current stock valuation at cost and retail price' })
  async getStockValuation(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(stockValuationQuerySchema)) query: StockValuationQueryInput,
  ) {
    return this.reportsService.getStockValuation(tenantId, query);
  }

  @Get('inventory/dead-stock')
  @RequireAnyPermissions(Permission.REPORTS_ALL, Permission.REPORTS_STOCK)
  @ApiOperation({ summary: 'Products in stock with zero sales within threshold days' })
  async getDeadStock(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(deadStockQuerySchema)) query: DeadStockQueryInput,
  ) {
    return this.reportsService.getDeadStock(tenantId, query);
  }

  @Get('inventory/low-stock')
  @RequireAnyPermissions(Permission.REPORTS_ALL, Permission.REPORTS_STOCK)
  @ApiOperation({ summary: 'Products at or below reorder level' })
  async getLowStockReport(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(lowStockReportQuerySchema)) query: LowStockReportQueryInput,
  ) {
    return this.reportsService.getLowStockReport(tenantId, query);
  }

  @Get('tax/vat-summary')
  @RequireAnyPermissions(Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL)
  @ApiOperation({ summary: 'Output VAT vs Input VAT summary and rate breakdown' })
  async getVatSummary(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(reportDateRangeQuerySchema)) query: ReportDateRangeQueryInput,
  ) {
    return this.reportsService.getVatSummary(tenantId, query);
  }

  @Get('customers/dues-aging')
  @RequireAnyPermissions(Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL)
  @ApiOperation({ summary: 'Customer dues aging report (0-30, 31-60, 60+ days)' })
  async getDuesAgingReport(@CurrentTenant() tenantId: string) {
    return this.reportsService.getDuesAgingReport(tenantId);
  }

  @Get('suppliers/payables')
  @RequireAnyPermissions(Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL)
  @ApiOperation({ summary: 'Supplier payables summary report' })
  async getSupplierPayablesReport(@CurrentTenant() tenantId: string) {
    return this.reportsService.getSupplierPayablesReport(tenantId);
  }

  @Get('shifts')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_OWN_SHIFT,
  )
  @ApiOperation({ summary: 'Cashier shift report with cash variance' })
  async getShiftReport(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Query(new ZodValidationPipe(shiftReportQuerySchema)) query: ShiftReportQueryInput,
  ) {
    return this.reportsService.getShiftReport(tenantId, user, query);
  }

  @Get('promotions/performance')
  @RequireAnyPermissions(Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL)
  @ApiOperation({ summary: 'Promotion performance report (discount given vs extra sales)' })
  async getPromotionPerformance(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(reportDateRangeQuerySchema)) query: ReportDateRangeQueryInput,
  ) {
    return this.reportsService.getPromotionPerformance(tenantId, query);
  }

  @Get('production/yield-variance')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_STOCK,
    Permission.PRODUCTION_VIEW,
    Permission.PRODUCTION_MANAGE,
  )
  @ApiOperation({ summary: 'Production yield variance report (planned vs actual)' })
  async getProductionYieldVariance(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(productionYieldReportQuerySchema))
    query: ProductionYieldReportQueryInput,
  ) {
    return this.reportsService.getProductionYieldVariance(tenantId, query);
  }

  @Get('hr/payroll-summary')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.HR_VIEW,
    Permission.HR_PAYROLL,
  )
  @ApiOperation({ summary: 'Payroll summary report' })
  async getPayrollSummary(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(payrollSummaryReportQuerySchema))
    query: PayrollSummaryReportQueryInput,
  ) {
    return this.reportsService.getPayrollSummary(tenantId, query);
  }

  @Get('satisfaction')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_OWN_SHIFT,
  )
  @ApiOperation({ summary: 'Post-purchase customer satisfaction report (ratings, breakdown, comments)' })
  async getSatisfactionReport(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(satisfactionReportQuerySchema)) query: SatisfactionReportQueryInput,
  ) {
    return this.reportsService.getSatisfactionReport(tenantId, query);
  }

  // ================= BACKGROUND REPORT EXPORTS (BULLMQ) =================

  @Post('exports')
  @HttpCode(HttpStatus.ACCEPTED)
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_STOCK,
    Permission.REPORTS_OWN_SHIFT,
  )
  @ApiOperation({ summary: 'Enqueue a background CSV or PDF report export job via BullMQ' })
  async createExport(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createReportExportSchema)) dto: CreateReportExportInput,
  ) {
    return this.reportExportService.enqueueExport(tenantId, user, dto);
  }

  @Get('exports')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_STOCK,
    Permission.REPORTS_OWN_SHIFT,
  )
  @ApiOperation({ summary: 'List background report export jobs for this tenant' })
  async listExports(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(reportExportQuerySchema)) query: ReportExportQueryInput,
  ) {
    return this.reportExportService.listExports(tenantId, query);
  }

  @Get('exports/:id')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_STOCK,
    Permission.REPORTS_OWN_SHIFT,
  )
  @ApiOperation({ summary: 'Get status and metadata of a background report export job' })
  async getExport(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.reportExportService.getExportById(tenantId, id);
  }

  @Get('exports/:id/download')
  @RequireAnyPermissions(
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_STOCK,
    Permission.REPORTS_OWN_SHIFT,
  )
  @ApiProduces('text/csv', 'application/pdf')
  @ApiOperation({ summary: 'Download completed CSV or PDF report export file' })
  async downloadExport(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { record, buffer } = await this.reportExportService.getExportFile(tenantId, id);
    res.setHeader('Content-Type', record.mime_type || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${record.file_name || 'report-export'}"`,
    );
    res.setHeader('Content-Length', buffer.length.toString());
    res.send(buffer);
  }
}
