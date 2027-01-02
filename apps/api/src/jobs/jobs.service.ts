import crypto from 'node:crypto';
import { ForbiddenException, Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { Prisma } from '@prisma/client';
import {
  ApiErrorCode,
  DEFAULT_PLAN_FEATURES,
  formatPaisa,
  JobType,
  planFeaturesSchema,
  ReconciliationStatus,
  Role,
  type PlanFeatures,
  type TriggerJobInput,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AppLoggerService } from '../common/logger/logger.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { InsightsService } from '../insights/insights.service.js';

export interface ScheduledJobPayload {
  jobType: JobType;
  tenantId?: string;
  minDueDays?: number;
  triggeredBy?: string;
}

function createRedisClient(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
  });
}

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private queueConnection: Redis | null = null;
  private workerConnection: Redis | null = null;
  private queue: Queue<ScheduledJobPayload> | null = null;
  private worker: Worker<ScheduledJobPayload> | null = null;
  private readonly queueName: string;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AppLoggerService) private readonly logger: AppLoggerService,
    @Optional() @Inject(InsightsService) private readonly insightsService?: InsightsService,
  ) {
    this.queueName =
      process.env.NODE_ENV === 'test'
        ? `scheduled-jobs-${crypto.randomUUID().slice(0, 8)}`
        : 'scheduled-jobs';
  }

  async onModuleInit(): Promise<void> {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    this.queueConnection = createRedisClient(redisUrl);
    this.workerConnection = createRedisClient(redisUrl);

    this.queue = new Queue<ScheduledJobPayload>(this.queueName, {
      connection: this.queueConnection as any,
    });

    this.worker = new Worker<ScheduledJobPayload>(
      this.queueName,
      async (job: Job<ScheduledJobPayload>) => {
        await this.executeJob(job.data);
      },
      { connection: this.workerConnection as any, concurrency: 2 },
    );

    this.worker.on('error', (err) => {
      this.logger.error(`Scheduled jobs worker error: ${err.message}`, err.stack, 'JobsService');
    });

    if (process.env.NODE_ENV !== 'test') {
      await this.registerRepeatableSchedules();
    }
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

  private async registerRepeatableSchedules(): Promise<void> {
    if (!this.queue) return;

    const schedules: Array<{ id: string; pattern: string; payload: ScheduledJobPayload }> = [
      {
        id: 'daily-summary-email',
        pattern: '0 21 * * *',
        payload: { jobType: JobType.DAILY_SUMMARY_EMAIL, triggeredBy: 'SCHEDULED' },
      },
      {
        id: 'low-stock-digest',
        pattern: '0 8 * * *',
        payload: { jobType: JobType.LOW_STOCK_DIGEST, triggeredBy: 'SCHEDULED' },
      },
      {
        id: 'due-reminders',
        pattern: '0 10 * * *',
        payload: { jobType: JobType.DUE_REMINDERS, minDueDays: 7, triggeredBy: 'SCHEDULED' },
      },
      {
        id: 'ledger-reconciliation',
        pattern: '0 2 * * *',
        payload: { jobType: JobType.RECONCILIATION, triggeredBy: 'SCHEDULED' },
      },
      {
        id: 'weekly-insights-digest',
        pattern: '0 9 * * 1',
        payload: { jobType: JobType.WEEKLY_INSIGHTS_DIGEST, triggeredBy: 'SCHEDULED' },
      },
    ];

    for (const s of schedules) {
      await this.queue.upsertJobScheduler(
        s.id,
        { pattern: s.pattern },
        { name: s.id, data: s.payload },
      );
    }
  }

  async getTenantPlanFeatures(tenantId: string): Promise<PlanFeatures> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { plan: true },
    });

    if (!tenant?.plan?.features) {
      return DEFAULT_PLAN_FEATURES;
    }

    const parsed = planFeaturesSchema.safeParse(tenant.plan.features);
    return parsed.success ? parsed.data : DEFAULT_PLAN_FEATURES;
  }

  async triggerTenantJob(tenantId: string, dto: TriggerJobInput, triggeredBy = 'MANUAL') {
    const features = await this.getTenantPlanFeatures(tenantId);

    if (
      (dto.jobType === JobType.DAILY_SUMMARY_EMAIL ||
        dto.jobType === JobType.LOW_STOCK_DIGEST ||
        dto.jobType === JobType.WEEKLY_INSIGHTS_DIGEST) &&
      !features.scheduledNotifications
    ) {
      throw new ForbiddenException({
        code: ApiErrorCode.FEATURE_NOT_ENABLED,
        message: 'Scheduled notifications are not enabled on your current plan',
      });
    }

    if (dto.jobType === JobType.DUE_REMINDERS && !features.dueReminders) {
      throw new ForbiddenException({
        code: ApiErrorCode.FEATURE_NOT_ENABLED,
        message: 'Due reminder SMS notifications are not enabled on your current plan',
      });
    }

    return this.executeJob({
      jobType: dto.jobType,
      tenantId,
      minDueDays: dto.minDueDays,
      triggeredBy,
    });
  }

  async enqueueJob(payload: ScheduledJobPayload) {
    if (!this.queue) {
      throw new Error('Scheduled jobs queue is not initialized');
    }

    const job = await this.queue.add(payload.jobType, payload, {
      removeOnComplete: 50,
      removeOnFail: 50,
    });

    return {
      queued: true,
      jobId: job.id,
      jobType: payload.jobType,
      tenantId: payload.tenantId ?? null,
    };
  }

  async executeJob(payload: ScheduledJobPayload) {
    switch (payload.jobType) {
      case JobType.DAILY_SUMMARY_EMAIL:
        return this.runDailySummaryEmails(payload.tenantId);
      case JobType.LOW_STOCK_DIGEST:
        return this.runLowStockDigests(payload.tenantId);
      case JobType.DUE_REMINDERS:
        return this.runDueReminders(payload.tenantId, payload.minDueDays ?? 0);
      case JobType.RECONCILIATION:
        return this.runReconciliations(payload.tenantId, payload.triggeredBy ?? 'SCHEDULED');
      case JobType.WEEKLY_INSIGHTS_DIGEST:
        return this.runWeeklyInsightsDigests(payload.tenantId);
      default:
        throw new Error(`Unsupported job type: ${String(payload.jobType)}`);
    }
  }

  async runDailySummaryEmails(tenantId?: string) {
    const tenants = await this.prisma.tenant.findMany({
      where: {
        status: 'ACTIVE',
        ...(tenantId ? { id: tenantId } : {}),
      },
      include: { plan: true },
    });

    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const endOfDay = new Date();
    endOfDay.setUTCHours(23, 59, 59, 999);

    let emailsSent = 0;
    let tenantsProcessed = 0;

    for (const tenant of tenants) {
      const features = tenant.plan?.features
        ? planFeaturesSchema.safeParse(tenant.plan.features).data ?? DEFAULT_PLAN_FEATURES
        : DEFAULT_PLAN_FEATURES;

      if (!features.scheduledNotifications) continue;

      const [salesAgg, expensesAgg, collectionsAgg, owners] = await Promise.all([
        this.prisma.sale.aggregate({
          where: {
            tenant_id: tenant.id,
            status: { not: 'VOIDED' },
            created_at: { gte: startOfDay, lte: endOfDay },
          },
          _count: true,
          _sum: { total_paisa: true, paid_paisa: true, due_paisa: true },
        }),
        this.prisma.expense.aggregate({
          where: {
            tenant_id: tenant.id,
            status: 'POSTED',
            expense_date: { gte: startOfDay, lte: endOfDay },
          },
          _sum: { amount_paisa: true },
        }),
        this.prisma.customerPayment.aggregate({
          where: {
            tenant_id: tenant.id,
            payment_date: { gte: startOfDay, lte: endOfDay },
          },
          _sum: { amount_paisa: true },
        }),
        this.prisma.user.findMany({
          where: {
            tenant_id: tenant.id,
            role: Role.OWNER,
            status: 'ACTIVE',
          },
          select: { email: true, name: true },
        }),
      ]);

      const salesCount = salesAgg._count;
      const totalSales = Number(salesAgg._sum?.total_paisa ?? 0n);
      const totalPaid = Number(salesAgg._sum?.paid_paisa ?? 0n);
      const totalDue = Number(salesAgg._sum?.due_paisa ?? 0n);
      const totalExpenses = Number(expensesAgg._sum?.amount_paisa ?? 0n);
      const dueCollected = Number(collectionsAgg._sum?.amount_paisa ?? 0n);
      const dateLabel = startOfDay.toISOString().slice(0, 10);
      const curr = tenant.currency === 'BDT' ? '৳' : `${tenant.currency} `;

      const subject = `[${tenant.name}] Daily Summary (${dateLabel})`;
      const text = [
        `Daily Summary for ${tenant.name} (${dateLabel})`,
        `Sales Count: ${salesCount}`,
        `Total Sales: ${formatPaisa(totalSales, { currencySymbol: curr })}`,
        `Cash/Paid at POS: ${formatPaisa(totalPaid, { currencySymbol: curr })}`,
        `New Customer Due: ${formatPaisa(totalDue, { currencySymbol: curr })}`,
        `Due Collections: ${formatPaisa(dueCollected, { currencySymbol: curr })}`,
        `Expenses: ${formatPaisa(totalExpenses, { currencySymbol: curr })}`,
      ].join('\n');

      const html = `
        <h2>Daily Summary — ${tenant.name} (${dateLabel})</h2>
        <ul>
          <li><strong>Sales Count:</strong> ${salesCount}</li>
          <li><strong>Total Sales:</strong> ${formatPaisa(totalSales, { currencySymbol: curr })}</li>
          <li><strong>Paid at POS:</strong> ${formatPaisa(totalPaid, { currencySymbol: curr })}</li>
          <li><strong>New Credit Due:</strong> ${formatPaisa(totalDue, { currencySymbol: curr })}</li>
          <li><strong>Due Collections:</strong> ${formatPaisa(dueCollected, { currencySymbol: curr })}</li>
          <li><strong>Expenses:</strong> ${formatPaisa(totalExpenses, { currencySymbol: curr })}</li>
        </ul>
      `.trim();

      for (const owner of owners) {
        await this.notifications.sendEmail({
          tenantId: tenant.id,
          type: JobType.DAILY_SUMMARY_EMAIL,
          recipientEmail: owner.email,
          subject,
          text,
          html,
          metadata: {
            date: dateLabel,
            salesCount,
            totalSalesPaisa: totalSales,
            totalExpensesPaisa: totalExpenses,
          },
        });
        emailsSent += 1;
      }

      tenantsProcessed += 1;
    }

    return {
      jobType: JobType.DAILY_SUMMARY_EMAIL,
      tenantsProcessed,
      emailsSent,
    };
  }

  async runLowStockDigests(tenantId?: string) {
    const tenants = await this.prisma.tenant.findMany({
      where: {
        status: 'ACTIVE',
        ...(tenantId ? { id: tenantId } : {}),
      },
      include: { plan: true },
    });

    let emailsSent = 0;
    let tenantsWithLowStock = 0;

    for (const tenant of tenants) {
      const features = tenant.plan?.features
        ? planFeaturesSchema.safeParse(tenant.plan.features).data ?? DEFAULT_PLAN_FEATURES
        : DEFAULT_PLAN_FEATURES;

      if (!features.scheduledNotifications) continue;

      const lowStockRows = await this.prisma.$queryRaw<
        Array<{
          product_name: string;
          sku: string;
          branch_name: string;
          current_quantity: string;
          reorder_level: string;
        }>
      >`
        SELECT
          p.name AS product_name,
          p.sku,
          b.name AS branch_name,
          sl.current_quantity::float8 AS current_quantity,
          GREATEST(sl.reorder_point, p.reorder_level)::float8 AS reorder_level
        FROM stock_levels sl
        INNER JOIN products p ON p.id = sl.product_id
        INNER JOIN branches b ON b.id = sl.branch_id
        WHERE sl.tenant_id = ${tenant.id}::uuid
          AND p.tenant_id = ${tenant.id}::uuid
          AND p.is_active = true
          AND sl.current_quantity <= GREATEST(sl.reorder_point, p.reorder_level)
          AND GREATEST(sl.reorder_point, p.reorder_level) > 0
        ORDER BY (sl.current_quantity - GREATEST(sl.reorder_point, p.reorder_level)) ASC, p.name ASC
        LIMIT 50
      `;

      if (lowStockRows.length === 0) continue;

      tenantsWithLowStock += 1;

      const recipients = await this.prisma.user.findMany({
        where: {
          tenant_id: tenant.id,
          role: { in: [Role.OWNER, Role.MANAGER] },
          status: 'ACTIVE',
        },
        select: { email: true },
      });

      const lines = lowStockRows.map(
        (r) =>
          `- ${r.product_name} (${r.sku}) @ ${r.branch_name}: ${Number(r.current_quantity)} left (reorder <= ${Number(r.reorder_level)})`,
      );

      const subject = `[${tenant.name}] Low Stock Alert Digest (${lowStockRows.length} items)`;
      const text = [`Low stock items requiring restock for ${tenant.name}:`, ...lines].join('\n');
      const html = `
        <h2>Low Stock Digest — ${tenant.name}</h2>
        <p>${lowStockRows.length} item(s) are at or below reorder level:</p>
        <ul>
          ${lowStockRows
            .map(
              (r) =>
                `<li><strong>${r.product_name}</strong> (${r.sku}) @ ${r.branch_name}: ${Number(r.current_quantity)} / reorder ${Number(r.reorder_level)}</li>`,
            )
            .join('')}
        </ul>
      `.trim();

      for (const recipient of recipients) {
        await this.notifications.sendEmail({
          tenantId: tenant.id,
          type: JobType.LOW_STOCK_DIGEST,
          recipientEmail: recipient.email,
          subject,
          text,
          html,
          metadata: { itemCount: lowStockRows.length },
        });
        emailsSent += 1;
      }
    }

    return {
      jobType: JobType.LOW_STOCK_DIGEST,
      tenantsWithLowStock,
      emailsSent,
    };
  }

  async runDueReminders(tenantId?: string, minDueDays = 0) {
    const tenants = await this.prisma.tenant.findMany({
      where: {
        status: 'ACTIVE',
        ...(tenantId ? { id: tenantId } : {}),
      },
      include: { plan: true },
    });

    const cutoffDate = new Date(Date.now() - minDueDays * 24 * 60 * 60 * 1000);
    let remindersSent = 0;

    for (const tenant of tenants) {
      const features = tenant.plan?.features
        ? planFeaturesSchema.safeParse(tenant.plan.features).data ?? DEFAULT_PLAN_FEATURES
        : DEFAULT_PLAN_FEATURES;

      if (!features.dueReminders) continue;

      const customers = await this.prisma.customer.findMany({
        where: {
          tenant_id: tenant.id,
          is_active: true,
          current_due_paisa: { gt: 0n },
          phone: { not: null },
          ...(minDueDays > 0 ? { updated_at: { lte: cutoffDate } } : {}),
        },
        orderBy: { current_due_paisa: 'desc' },
        take: 100,
      });

      for (const customer of customers) {
        if (!customer.phone || !customer.phone.trim()) continue;

        const curr = tenant.currency === 'BDT' ? '৳' : `${tenant.currency} `;
        const dueFormatted = formatPaisa(Number(customer.current_due_paisa), {
          currencySymbol: curr,
        });
        const message = `Dear ${customer.name}, friendly reminder from ${tenant.name}: your outstanding due balance is ${dueFormatted}. Thank you.`;

        await this.notifications.sendSms({
          tenantId: tenant.id,
          type: JobType.DUE_REMINDERS,
          recipientPhone: customer.phone,
          customerId: customer.id,
          message,
          metadata: {
            customerId: customer.id,
            duePaisa: Number(customer.current_due_paisa),
          },
        });
        remindersSent += 1;
      }
    }

    return {
      jobType: JobType.DUE_REMINDERS,
      remindersSent,
    };
  }

  async runWeeklyInsightsDigests(tenantId?: string) {
    if (!this.insightsService) {
      return {
        jobType: JobType.WEEKLY_INSIGHTS_DIGEST,
        tenantsProcessed: 0,
        emailsSent: 0,
      };
    }

    const tenants = await this.prisma.tenant.findMany({
      where: {
        status: 'ACTIVE',
        ...(tenantId ? { id: tenantId } : {}),
      },
      include: { plan: true },
    });

    let tenantsProcessed = 0;
    let emailsSent = 0;

    for (const tenant of tenants) {
      const features = tenant.plan?.features
        ? planFeaturesSchema.safeParse(tenant.plan.features).data ?? DEFAULT_PLAN_FEATURES
        : DEFAULT_PLAN_FEATURES;
      if (!features.scheduledNotifications) continue;

      const res = await this.insightsService.sendWeeklyDigestForTenant(tenant.id);
      tenantsProcessed += 1;
      emailsSent += res.emailsSent;
    }

    return {
      jobType: JobType.WEEKLY_INSIGHTS_DIGEST,
      tenantsProcessed,
      emailsSent,
    };
  }

  async runReconciliations(tenantId?: string, triggeredBy = 'SCHEDULED') {
    const tenants = await this.prisma.tenant.findMany({
      where: tenantId ? { id: tenantId } : {},
      select: { id: true, name: true },
    });

    const runs = [];
    for (const tenant of tenants) {
      const run = await this.reconcileTenant(tenant.id, triggeredBy);
      runs.push(run);
    }

    return {
      jobType: JobType.RECONCILIATION,
      runsCount: runs.length,
      runs,
    };
  }

  async reconcileTenant(tenantId: string, triggeredBy = 'SCHEDULED') {
    const startedAt = new Date();

    const [stockRows, customerRows, supplierRows, accountRows, journalIntegrityRows, operationalTotals, journalTotals] =
      await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          branch_id: string;
          product_id: string;
          cached_qty: number;
          expected_qty: number;
        }>
      >`
        WITH movement_sums AS (
          SELECT branch_id, product_id, COALESCE(SUM(quantity), 0) AS expected_qty
          FROM stock_movements
          WHERE tenant_id = ${tenantId}::uuid
          GROUP BY branch_id, product_id
        ),
        level_rows AS (
          SELECT branch_id, product_id, current_quantity AS cached_qty
          FROM stock_levels
          WHERE tenant_id = ${tenantId}::uuid
        )
        SELECT
          COALESCE(l.branch_id, m.branch_id) AS branch_id,
          COALESCE(l.product_id, m.product_id) AS product_id,
          COALESCE(l.cached_qty, 0)::float8 AS cached_qty,
          COALESCE(m.expected_qty, 0)::float8 AS expected_qty
        FROM level_rows l
        FULL OUTER JOIN movement_sums m
          ON l.branch_id = m.branch_id AND l.product_id = m.product_id
      `,
      this.prisma.$queryRaw<
        Array<{
          customer_id: string;
          name: string;
          cached_due_paisa: bigint;
          ledger_sum_paisa: bigint;
        }>
      >`
        SELECT
          c.id AS customer_id,
          c.name,
          c.current_due_paisa::bigint AS cached_due_paisa,
          COALESCE(SUM(cl.amount_paisa), 0)::bigint AS ledger_sum_paisa
        FROM customers c
        LEFT JOIN customer_ledger cl ON cl.customer_id = c.id AND cl.tenant_id = c.tenant_id
        WHERE c.tenant_id = ${tenantId}::uuid
        GROUP BY c.id, c.name, c.current_due_paisa
      `,
      this.prisma.$queryRaw<
        Array<{
          supplier_id: string;
          name: string;
          cached_payable_paisa: bigint;
          ledger_sum_paisa: bigint;
        }>
      >`
        SELECT
          s.id AS supplier_id,
          s.name,
          s.current_balance_paisa::bigint AS cached_payable_paisa,
          COALESCE(SUM(sl.amount_paisa), 0)::bigint AS ledger_sum_paisa
        FROM suppliers s
        LEFT JOIN supplier_ledger sl ON sl.supplier_id = s.id AND sl.tenant_id = s.tenant_id
        WHERE s.tenant_id = ${tenantId}::uuid
        GROUP BY s.id, s.name, s.current_balance_paisa
      `,
      this.prisma.$queryRaw<
        Array<{
          account_id: string;
          name: string;
          cached_balance_paisa: bigint;
          ledger_sum_paisa: bigint;
        }>
      >`
        SELECT
          ma.id AS account_id,
          ma.name,
          ma.current_balance_paisa::bigint AS cached_balance_paisa,
          COALESCE(SUM(atx.signed_amount_paisa), 0)::bigint AS ledger_sum_paisa
        FROM money_accounts ma
        LEFT JOIN account_transactions atx ON atx.account_id = ma.id AND atx.tenant_id = ma.tenant_id
        WHERE ma.tenant_id = ${tenantId}::uuid
        GROUP BY ma.id, ma.name, ma.current_balance_paisa
      `,
      this.prisma.$queryRaw<
        Array<{
          entry_id: string;
          entry_number: string;
          line_debit: bigint;
          line_credit: bigint;
        }>
      >`
        SELECT
          je.id AS entry_id,
          je.entry_number,
          COALESCE(SUM(jl.debit_paisa), 0)::bigint AS line_debit,
          COALESCE(SUM(jl.credit_paisa), 0)::bigint AS line_credit
        FROM journal_entries je
        LEFT JOIN journal_lines jl ON jl.journal_entry_id = je.id AND jl.tenant_id = je.tenant_id
        WHERE je.tenant_id = ${tenantId}::uuid
          AND je.status IN ('POSTED', 'REVERSED')
        GROUP BY je.id, je.entry_number
      `,
      this.prisma.$queryRaw<
        Array<{
          sales_net_paisa: bigint;
          sale_returns_paisa: bigint;
          purchases_paisa: bigint;
          expenses_paisa: bigint;
          payroll_paid_paisa: bigint;
        }>
      >`
        SELECT
          (SELECT COALESCE(SUM(s.subtotal_paisa - s.discount_paisa), 0)
           FROM sales s WHERE s.tenant_id = ${tenantId}::uuid AND s.status <> 'VOIDED')::bigint AS sales_net_paisa,
          (SELECT COALESCE(SUM(sri.total_paisa - sri.vat_paisa), 0)
           FROM sale_return_items sri
           INNER JOIN sale_returns sr ON sr.id = sri.sale_return_id
           INNER JOIN sales s ON s.id = sr.sale_id
           WHERE sri.tenant_id = ${tenantId}::uuid AND s.status <> 'VOIDED')::bigint AS sale_returns_paisa,
          (SELECT COALESCE(SUM(pi.total_paisa), 0)
           FROM purchase_invoices pi WHERE pi.tenant_id = ${tenantId}::uuid AND pi.status = 'RECEIVED')::bigint AS purchases_paisa,
          (SELECT COALESCE(SUM(e.amount_paisa), 0)
           FROM expenses e WHERE e.tenant_id = ${tenantId}::uuid AND e.status = 'POSTED' AND e.expense_number NOT LIKE 'EXP-PAY-%')::bigint AS expenses_paisa,
          (SELECT COALESCE(SUM(pr.total_net_paisa), 0)
           FROM payroll_runs pr WHERE pr.tenant_id = ${tenantId}::uuid AND pr.status = 'PAID')::bigint AS payroll_paid_paisa
      `,
      this.prisma.$queryRaw<
        Array<{
          sales_journal_paisa: bigint;
          sale_returns_journal_paisa: bigint;
          purchases_journal_paisa: bigint;
          expenses_journal_paisa: bigint;
          payroll_journal_paisa: bigint;
        }>
      >`
        SELECT
          (SELECT COALESCE(SUM(jl.credit_paisa - jl.debit_paisa), 0)
           FROM journal_lines jl
           INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
           INNER JOIN chart_of_accounts coa ON coa.id = jl.account_id
           WHERE je.tenant_id = ${tenantId}::uuid AND je.status IN ('POSTED', 'REVERSED')
             AND je.source IN ('SALE', 'SALE_VOID') AND coa.system_key = 'SALES_REVENUE')::bigint AS sales_journal_paisa,
          (SELECT COALESCE(SUM(jl.debit_paisa - jl.credit_paisa), 0)
           FROM journal_lines jl
           INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
           INNER JOIN chart_of_accounts coa ON coa.id = jl.account_id
           WHERE je.tenant_id = ${tenantId}::uuid AND je.status IN ('POSTED', 'REVERSED')
             AND je.source = 'SALE_RETURN' AND coa.system_key = 'SALES_RETURNS')::bigint AS sale_returns_journal_paisa,
          (SELECT COALESCE(SUM(jl.credit_paisa - jl.debit_paisa), 0)
           FROM journal_lines jl
           INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
           INNER JOIN chart_of_accounts coa ON coa.id = jl.account_id
           WHERE je.tenant_id = ${tenantId}::uuid AND je.status IN ('POSTED', 'REVERSED')
             AND je.source = 'PURCHASE' AND coa.system_key = 'ACCOUNTS_PAYABLE')::bigint AS purchases_journal_paisa,
          (SELECT COALESCE(SUM(jl.debit_paisa - jl.credit_paisa), 0)
           FROM journal_lines jl
           INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
           INNER JOIN chart_of_accounts coa ON coa.id = jl.account_id
           WHERE je.tenant_id = ${tenantId}::uuid AND je.status IN ('POSTED', 'REVERSED')
             AND je.source IN ('EXPENSE', 'EXPENSE_VOID') AND coa.system_key = 'OPERATING_EXPENSE')::bigint AS expenses_journal_paisa,
          (SELECT COALESCE(SUM(jl.credit_paisa - jl.debit_paisa), 0)
           FROM journal_lines jl
           INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
           INNER JOIN chart_of_accounts coa ON coa.id = jl.account_id
           WHERE je.tenant_id = ${tenantId}::uuid AND je.status IN ('POSTED', 'REVERSED')
             AND je.source = 'PAYROLL' AND coa.system_key IN ('CASH', 'BANK', 'MOBILE_MONEY'))::bigint AS payroll_journal_paisa
      `,
    ]);

    const stockDiscrepancies = stockRows
      .filter((r) => Math.abs(Number(r.cached_qty) - Number(r.expected_qty)) > 0.0001)
      .slice(0, 25)
      .map((r) => ({
        branchId: r.branch_id,
        productId: r.product_id,
        cachedQty: Number(r.cached_qty),
        expectedQty: Number(r.expected_qty),
      }));

    const customerDiscrepancies = customerRows
      .filter((r) => BigInt(r.cached_due_paisa) !== BigInt(r.ledger_sum_paisa))
      .slice(0, 25)
      .map((r) => ({
        customerId: r.customer_id,
        name: r.name,
        cachedDuePaisa: Number(r.cached_due_paisa),
        ledgerSumPaisa: Number(r.ledger_sum_paisa),
      }));

    const supplierDiscrepancies = supplierRows
      .filter((r) => BigInt(r.cached_payable_paisa) !== BigInt(r.ledger_sum_paisa))
      .slice(0, 25)
      .map((r) => ({
        supplierId: r.supplier_id,
        name: r.name,
        cachedPayablePaisa: Number(r.cached_payable_paisa),
        ledgerSumPaisa: Number(r.ledger_sum_paisa),
      }));

    const accountDiscrepancies = accountRows
      .filter((r) => BigInt(r.cached_balance_paisa) !== BigInt(r.ledger_sum_paisa))
      .slice(0, 25)
      .map((r) => ({
        accountId: r.account_id,
        name: r.name,
        cachedBalancePaisa: Number(r.cached_balance_paisa),
        ledgerSumPaisa: Number(r.ledger_sum_paisa),
      }));

    const journalDiscrepancies: Array<{
      category: string;
      reference: string;
      operationalPaisa: number;
      journalPaisa: number;
    }> = [];

    for (const je of journalIntegrityRows) {
      if (BigInt(je.line_debit) !== BigInt(je.line_credit)) {
        journalDiscrepancies.push({
          category: 'UNBALANCED_ENTRY',
          reference: je.entry_number,
          operationalPaisa: Number(je.line_debit),
          journalPaisa: Number(je.line_credit),
        });
      }
    }

    const op = operationalTotals[0];
    const jr = journalTotals[0];
    if (op && jr) {
      const checks: Array<[string, bigint, bigint]> = [
        ['SALES_NET_REVENUE', BigInt(op.sales_net_paisa), BigInt(jr.sales_journal_paisa)],
        ['SALE_RETURNS', BigInt(op.sale_returns_paisa), BigInt(jr.sale_returns_journal_paisa)],
        ['PURCHASES', BigInt(op.purchases_paisa), BigInt(jr.purchases_journal_paisa)],
        ['OPERATING_EXPENSES', BigInt(op.expenses_paisa), BigInt(jr.expenses_journal_paisa)],
        ['PAYROLL_NET_PAID', BigInt(op.payroll_paid_paisa), BigInt(jr.payroll_journal_paisa)],
      ];
      for (const [category, opVal, jrVal] of checks) {
        if (opVal !== jrVal) {
          journalDiscrepancies.push({
            category,
            reference: category,
            operationalPaisa: Number(opVal),
            journalPaisa: Number(jrVal),
          });
        }
      }
    }

    const totalDiscrepancies =
      stockDiscrepancies.length +
      customerDiscrepancies.length +
      supplierDiscrepancies.length +
      accountDiscrepancies.length +
      journalDiscrepancies.length;

    const status =
      totalDiscrepancies > 0
        ? ReconciliationStatus.DISCREPANCY_FOUND
        : ReconciliationStatus.HEALTHY;

    const record = await this.prisma.reconciliationRun.create({
      data: {
        tenant_id: tenantId,
        status,
        stock_checked: stockRows.length,
        stock_discrepancies: stockDiscrepancies.length,
        customers_checked: customerRows.length,
        customer_discrepancies: customerDiscrepancies.length,
        suppliers_checked: supplierRows.length,
        supplier_discrepancies: supplierDiscrepancies.length,
        accounts_checked: accountRows.length,
        account_discrepancies: accountDiscrepancies.length,
        journal_checked: journalIntegrityRows.length + 5,
        journal_discrepancies: journalDiscrepancies.length,
        triggered_by: triggeredBy,
        started_at: startedAt,
        completed_at: new Date(),
        details: {
          stockDiscrepancies,
          customerDiscrepancies,
          supplierDiscrepancies,
          accountDiscrepancies,
          journalDiscrepancies: journalDiscrepancies.slice(0, 25),
        } as Prisma.InputJsonValue,
      },
    });

    return {
      id: record.id,
      tenantId: record.tenant_id,
      status: record.status,
      stockChecked: record.stock_checked,
      stockDiscrepancies: record.stock_discrepancies,
      customersChecked: record.customers_checked,
      customerDiscrepancies: record.customer_discrepancies,
      suppliersChecked: record.suppliers_checked,
      supplierDiscrepancies: record.supplier_discrepancies,
      accountsChecked: record.accounts_checked,
      accountDiscrepancies: record.account_discrepancies,
      journalChecked: record.journal_checked,
      journalDiscrepancies: record.journal_discrepancies,
      details: record.details,
      triggeredBy: record.triggered_by,
      startedAt: record.started_at,
      completedAt: record.completed_at,
    };
  }

  async listReconciliations(tenantId: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      this.prisma.reconciliationRun.findMany({
        where: { tenant_id: tenantId },
        orderBy: { started_at: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.reconciliationRun.count({
        where: { tenant_id: tenantId },
      }),
    ]);

    return {
      items: items.map((r) => ({
        id: r.id,
        tenantId: r.tenant_id,
        status: r.status,
        stockChecked: r.stock_checked,
        stockDiscrepancies: r.stock_discrepancies,
        customersChecked: r.customers_checked,
        customerDiscrepancies: r.customer_discrepancies,
        suppliersChecked: r.suppliers_checked,
        supplierDiscrepancies: r.supplier_discrepancies,
        accountsChecked: r.accounts_checked,
        accountDiscrepancies: r.account_discrepancies,
        journalChecked: r.journal_checked,
        journalDiscrepancies: r.journal_discrepancies,
        details: r.details,
        triggeredBy: r.triggered_by,
        startedAt: r.started_at,
        completedAt: r.completed_at,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
