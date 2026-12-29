import {
  Injectable,
  Inject,
  OnModuleInit,
  OnModuleDestroy,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Queue, Worker, Job } from 'bullmq';
import { Redis } from 'ioredis';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AppLoggerService } from '../../common/logger/logger.service.js';
import { ReportsService } from '../reports.service.js';
import { AccountsService } from '../../accounts/accounts.service.js';
import { AccountingReportsService } from '../../accounting/services/accounting-reports.service.js';
import { ReportExportRendererService } from './report-export-renderer.service.js';
import type { AuthTokenPayload } from '../../auth/services/token.service.js';
import {
  ApiErrorCode,
  Permission,
  ReportExportFormat,
  ReportExportStatus,
  ReportType,
  Role,
  hasAnyPermission,
} from '@dokandesk/shared';
import type { CreateReportExportInput, ReportExportQueryInput } from '../dto/reports.dto.js';

interface ReportExportJobPayload {
  exportId: string;
  tenantId: string;
  user: AuthTokenPayload;
  reportType: ReportType;
  format: ReportExportFormat;
  filters: Record<string, any>;
}

function createRedisClient(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
  });
}

@Injectable()
export class ReportExportService implements OnModuleInit, OnModuleDestroy {
  private queueConnection: Redis | null = null;
  private workerConnection: Redis | null = null;
  private queue: Queue<ReportExportJobPayload> | null = null;
  private worker: Worker<ReportExportJobPayload> | null = null;
  private readonly queueName: string;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ReportsService) private readonly reportsService: ReportsService,
    @Inject(AccountsService) private readonly accountsService: AccountsService,
    @Inject(AccountingReportsService)
    private readonly accountingReportsService: AccountingReportsService,
    @Inject(ReportExportRendererService)
    private readonly renderer: ReportExportRendererService,
    @Inject(AppLoggerService) private readonly logger: AppLoggerService,
  ) {
    // Isolate test BullMQ queues per module instance so parallel Vitest suites never steal jobs
    this.queueName =
      process.env.NODE_ENV === 'test'
        ? `report-exports-${crypto.randomUUID().slice(0, 8)}`
        : 'report-exports';
  }

  async onModuleInit(): Promise<void> {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    this.queueConnection = createRedisClient(redisUrl);
    this.workerConnection = createRedisClient(redisUrl);

    this.queue = new Queue<ReportExportJobPayload>(this.queueName, {
      connection: this.queueConnection as any,
    });
    this.worker = new Worker<ReportExportJobPayload>(
      this.queueName,
      async (job: Job<ReportExportJobPayload>) => {
        await this.processExportJob(job.data);
      },
      { connection: this.workerConnection as any, concurrency: 2 },
    );

    this.worker.on('error', (err) => {
      this.logger.error(`BullMQ worker error: ${err.message}`, err.stack, 'ReportExportService');
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
      this.worker = null;
    }
    if (this.queue) {
      await this.queue.close();
      this.queue = null;
    }
    if (this.workerConnection) {
      await this.workerConnection.quit().catch(() => undefined);
      this.workerConnection = null;
    }
    if (this.queueConnection) {
      await this.queueConnection.quit().catch(() => undefined);
      this.queueConnection = null;
    }
  }

  async enqueueExport(
    tenantId: string,
    user: AuthTokenPayload,
    dto: CreateReportExportInput,
  ) {
    if (dto.reportType === ReportType.DASHBOARD_SUMMARY) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Dashboard summary cannot be exported as a tabular report',
      });
    }

    this.assertReportPermission(user.role as Role, dto.reportType);

    const record = await this.prisma.reportExport.create({
      data: {
        tenant_id: tenantId,
        requested_by: user.sub,
        report_type: dto.reportType,
        format: dto.format,
        status: ReportExportStatus.PENDING,
        filters: (dto.filters ?? {}) as Prisma.InputJsonValue,
      },
    });

    if (!this.queue) {
      throw new Error('Report export queue is not initialized');
    }

    const job = await this.queue.add(
      'generate-report-export',
      {
        exportId: record.id,
        tenantId,
        user,
        reportType: dto.reportType,
        format: dto.format,
        filters: dto.filters ?? {},
      },
      {
        removeOnComplete: 50,
        removeOnFail: 50,
      },
    );

    return await this.prisma.reportExport.update({
      where: { id: record.id },
      data: { job_id: job.id ?? record.id },
    });
  }

  async listExports(tenantId: string, query: ReportExportQueryInput) {
    const where: Prisma.ReportExportWhereInput = {
      tenant_id: tenantId,
      ...(query.reportType ? { report_type: query.reportType } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.format ? { format: query.format } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.reportExport.count({ where }),
      this.prisma.reportExport.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: items,
      meta: { total, page: query.page, limit: query.limit },
    };
  }

  async getExportById(tenantId: string, exportId: string) {
    const record = await this.prisma.reportExport.findFirst({
      where: { id: exportId, tenant_id: tenantId },
    });
    if (!record) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Report export job not found',
      });
    }
    return record;
  }

  async getExportFile(tenantId: string, exportId: string) {
    const record = await this.getExportById(tenantId, exportId);
    if (record.status !== ReportExportStatus.COMPLETED || !record.file_path) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Report export is not ready for download (status: ${record.status})`,
      });
    }

    try {
      const buffer = await fs.readFile(record.file_path);
      return { record, buffer };
    } catch {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Exported report file was not found on storage',
      });
    }
  }

  async processExportJob(payload: ReportExportJobPayload): Promise<void> {
    const { exportId, tenantId, user, reportType, format, filters } = payload;

    await this.prisma.reportExport.update({
      where: { id: exportId },
      data: {
        status: ReportExportStatus.PROCESSING,
        started_at: new Date(),
      },
    });

    try {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true, currency: true },
      });

      const reportData = await this.executeReportQuery(tenantId, user, reportType, filters);
      const rendered = await this.renderer.render({
        tenantName: tenant?.name ?? 'DokanDesk Shop',
        currency: tenant?.currency ?? 'BDT',
        reportType,
        format,
        data: reportData,
      });

      const exportDir = path.resolve(process.cwd(), 'uploads', 'reports', tenantId);
      await fs.mkdir(exportDir, { recursive: true });

      const fileName = `${reportType.toLowerCase()}-${exportId.slice(0, 8)}.${rendered.extension}`;
      const filePath = path.join(exportDir, fileName);
      await fs.writeFile(filePath, rendered.buffer);

      await this.prisma.reportExport.update({
        where: { id: exportId },
        data: {
          status: ReportExportStatus.COMPLETED,
          file_name: fileName,
          file_path: filePath,
          mime_type: rendered.mimeType,
          file_size_bytes: rendered.buffer.length,
          row_count: rendered.rowCount,
          completed_at: new Date(),
        },
      });
    } catch (err: any) {
      await this.prisma.reportExport.update({
        where: { id: exportId },
        data: {
          status: ReportExportStatus.FAILED,
          error_message: err?.message ?? 'Unknown export failure',
          completed_at: new Date(),
        },
      });
      throw err;
    }
  }

  private async executeReportQuery(
    tenantId: string,
    user: AuthTokenPayload,
    reportType: ReportType,
    rawFilters: Record<string, any>,
  ) {
    const startDate = rawFilters.startDate ? new Date(rawFilters.startDate) : undefined;
    const endDate = rawFilters.endDate ? new Date(rawFilters.endDate) : undefined;
    const branchId = rawFilters.branchId;

    switch (reportType) {
      case ReportType.SALES_BY_DAY:
        return this.reportsService.getSalesByDay(tenantId, { branchId, startDate, endDate });
      case ReportType.SALES_BY_PRODUCT:
        return this.reportsService.getSalesByProduct(tenantId, {
          branchId,
          categoryId: rawFilters.categoryId,
          startDate,
          endDate,
          sortBy: rawFilters.sortBy ?? 'revenue',
          limit: rawFilters.limit ?? 500,
        });
      case ReportType.PROFIT_BY_PRODUCT:
        return this.reportsService.getProfitByProduct(tenantId, {
          branchId,
          categoryId: rawFilters.categoryId,
          startDate,
          endDate,
          sortBy: rawFilters.sortBy ?? 'profit',
          limit: rawFilters.limit ?? 500,
        });
      case ReportType.SALES_BY_CATEGORY:
        return this.reportsService.getSalesByCategory(tenantId, { branchId, startDate, endDate });
      case ReportType.SALES_BY_CASHIER:
        return this.reportsService.getSalesByCashier(tenantId, user, {
          branchId,
          cashierId: rawFilters.cashierId,
          startDate,
          endDate,
        });
      case ReportType.SALES_BY_BRANCH:
        return this.reportsService.getSalesByBranch(tenantId, { startDate, endDate });
      case ReportType.STOCK_VALUATION:
        return this.reportsService.getStockValuation(tenantId, {
          branchId,
          categoryId: rawFilters.categoryId,
          includeZero: Boolean(rawFilters.includeZero),
        });
      case ReportType.DEAD_STOCK:
        return this.reportsService.getDeadStock(tenantId, {
          branchId,
          days: rawFilters.days ?? 30,
        });
      case ReportType.LOW_STOCK:
        return this.reportsService.getLowStockReport(tenantId, { branchId });
      case ReportType.VAT_SUMMARY:
        return this.reportsService.getVatSummary(tenantId, { branchId, startDate, endDate });
      case ReportType.DUES_AGING:
        return this.reportsService.getDuesAgingReport(tenantId);
      case ReportType.SUPPLIER_PAYABLES:
        return this.reportsService.getSupplierPayablesReport(tenantId);
      case ReportType.SHIFT_SUMMARY:
        return this.reportsService.getShiftReport(tenantId, user, {
          branchId,
          cashierId: rawFilters.cashierId,
          startDate,
          endDate,
          page: 1,
          limit: 100,
        });
      case ReportType.PROFIT_AND_LOSS:
        return this.accountsService.getSimplePnl(tenantId, { branchId, startDate, endDate });
      case ReportType.CASH_BOOK:
        return this.accountsService.getCashBook(tenantId, {
          accountId: rawFilters.accountId,
          branchId,
          startDate,
          endDate,
          page: 1,
          limit: 100,
        });
      case ReportType.PROMOTION_PERFORMANCE:
        return this.reportsService.getPromotionPerformance(tenantId, {
          branchId,
          startDate,
          endDate,
        });
      case ReportType.PRODUCTION_YIELD_VARIANCE:
        return this.reportsService.getProductionYieldVariance(tenantId, {
          branchId,
          startDate,
          endDate,
        });
      case ReportType.PAYROLL_SUMMARY:
        return this.reportsService.getPayrollSummary(tenantId, {
          branchId,
        });
      case ReportType.TRIAL_BALANCE:
        return this.accountingReportsService.getTrialBalance(tenantId, {
          branchId,
          startDate,
          asOfDate: endDate,
          includeZero: false,
        });
      case ReportType.GENERAL_LEDGER:
        return this.accountingReportsService.getGeneralLedger(tenantId, {
          accountId: rawFilters.accountId,
          branchId,
          startDate,
          endDate,
          page: 1,
          limit: 100,
        });
      case ReportType.BALANCE_SHEET:
        return this.accountingReportsService.getBalanceSheet(tenantId, {
          branchId,
          asOfDate: endDate,
        });
      case ReportType.CASH_FLOW_SUMMARY:
        return this.accountingReportsService.getCashFlowSummary(tenantId, {
          branchId,
          startDate,
          endDate,
        });
      default:
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Unsupported report type: ${reportType}`,
        });
    }
  }

  private assertReportPermission(role: Role, reportType: ReportType): void {
    const required: Record<ReportType, Permission[]> = {
      [ReportType.DASHBOARD_SUMMARY]: [Permission.REPORTS_ALL],
      [ReportType.SALES_BY_DAY]: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
      [ReportType.SALES_BY_PRODUCT]: [
        Permission.REPORTS_ALL,
        Permission.REPORTS_FINANCIAL,
        Permission.REPORTS_STOCK,
      ],
      [ReportType.SALES_BY_CATEGORY]: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
      [ReportType.SALES_BY_CASHIER]: [
        Permission.REPORTS_ALL,
        Permission.REPORTS_FINANCIAL,
        Permission.REPORTS_OWN_SHIFT,
      ],
      [ReportType.SALES_BY_BRANCH]: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
      [ReportType.PROFIT_BY_PRODUCT]: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
      [ReportType.PROFIT_AND_LOSS]: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
      [ReportType.VAT_SUMMARY]: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
      [ReportType.STOCK_VALUATION]: [
        Permission.REPORTS_ALL,
        Permission.REPORTS_STOCK,
        Permission.REPORTS_FINANCIAL,
      ],
      [ReportType.DEAD_STOCK]: [Permission.REPORTS_ALL, Permission.REPORTS_STOCK],
      [ReportType.LOW_STOCK]: [Permission.REPORTS_ALL, Permission.REPORTS_STOCK],
      [ReportType.DUES_AGING]: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
      [ReportType.SUPPLIER_PAYABLES]: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
      [ReportType.SHIFT_SUMMARY]: [
        Permission.REPORTS_ALL,
        Permission.REPORTS_FINANCIAL,
        Permission.REPORTS_OWN_SHIFT,
      ],
      [ReportType.CASH_BOOK]: [
        Permission.REPORTS_ALL,
        Permission.REPORTS_FINANCIAL,
        Permission.ACCOUNTS_VIEW,
      ],
      [ReportType.PROMOTION_PERFORMANCE]: [Permission.REPORTS_ALL, Permission.REPORTS_FINANCIAL],
      [ReportType.PRODUCTION_YIELD_VARIANCE]: [
        Permission.REPORTS_ALL,
        Permission.REPORTS_STOCK,
        Permission.PRODUCTION_VIEW,
        Permission.PRODUCTION_MANAGE,
      ],
      [ReportType.PAYROLL_SUMMARY]: [
        Permission.REPORTS_ALL,
        Permission.REPORTS_FINANCIAL,
        Permission.HR_VIEW,
        Permission.HR_PAYROLL,
      ],
      [ReportType.TRIAL_BALANCE]: [
        Permission.REPORTS_ALL,
        Permission.REPORTS_FINANCIAL,
        Permission.ACCOUNTS_VIEW,
        Permission.ACCOUNTING_JOURNAL,
      ],
      [ReportType.GENERAL_LEDGER]: [
        Permission.REPORTS_ALL,
        Permission.REPORTS_FINANCIAL,
        Permission.ACCOUNTS_VIEW,
        Permission.ACCOUNTING_JOURNAL,
      ],
      [ReportType.BALANCE_SHEET]: [
        Permission.REPORTS_ALL,
        Permission.REPORTS_FINANCIAL,
        Permission.ACCOUNTS_VIEW,
        Permission.ACCOUNTING_JOURNAL,
      ],
      [ReportType.CASH_FLOW_SUMMARY]: [
        Permission.REPORTS_ALL,
        Permission.REPORTS_FINANCIAL,
        Permission.ACCOUNTS_VIEW,
        Permission.ACCOUNTING_JOURNAL,
      ],
    };

    const allowed = required[reportType] ?? [Permission.REPORTS_ALL];
    if (!hasAnyPermission(role, allowed)) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: `Access denied for exporting report type ${reportType}`,
      });
    }
  }
}
