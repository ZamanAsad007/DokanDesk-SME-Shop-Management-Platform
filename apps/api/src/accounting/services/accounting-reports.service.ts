import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import { ChartAccountType, NormalBalance } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AccountingService } from '../accounting.service.js';
import {
  ApiErrorCode,
  ChartAccountType as SharedChartAccountType,
  NormalBalance as SharedNormalBalance,
  SystemAccountKey,
  computeTrialBalance,
} from '@dokandesk/shared';
import type {
  AccountingReportDateRangeInput,
  BalanceSheetQueryInput,
  GeneralLedgerQueryInput,
  TrialBalanceQueryInput,
} from '../dto/accounting.dto.js';

@Injectable()
export class AccountingReportsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AccountingService) private readonly accountingService: AccountingService,
  ) {}

  async getTrialBalance(tenantId: string, query: TrialBalanceQueryInput) {
    await this.prisma.$transaction((tx) =>
      this.accountingService.ensureDefaultChartOfAccountsInternal(tx, tenantId, null),
    );

    const startDate = query.startDate ?? null;
    const asOfDate = query.asOfDate ?? new Date();
    const branchId = query.branchId ?? null;

    const [accounts, sums] = await Promise.all([
      this.prisma.chartOfAccount.findMany({
        where: { tenant_id: tenantId },
        orderBy: { code: 'asc' },
      }),
      this.prisma.$queryRaw<
        Array<{ account_id: string; debit_paisa: string; credit_paisa: string }>
      >`
        SELECT
          jl.account_id,
          COALESCE(SUM(jl.debit_paisa), 0)::bigint AS debit_paisa,
          COALESCE(SUM(jl.credit_paisa), 0)::bigint AS credit_paisa
        FROM journal_lines jl
        INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
        WHERE jl.tenant_id = ${tenantId}::uuid
          AND je.tenant_id = ${tenantId}::uuid
          AND je.status IN ('POSTED', 'REVERSED')
          AND je.entry_date <= ${asOfDate}::timestamptz
          AND (${startDate}::timestamptz IS NULL OR je.entry_date >= ${startDate}::timestamptz)
          AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
        GROUP BY jl.account_id
      `,
    ]);

    const sumMap = new Map(
      sums.map((s) => [
        s.account_id,
        { debitPaisa: Number(s.debit_paisa), creditPaisa: Number(s.credit_paisa) },
      ]),
    );

    const summary = computeTrialBalance(
      accounts.map((acc) => {
        const totals = sumMap.get(acc.id) ?? { debitPaisa: 0, creditPaisa: 0 };
        return {
          accountId: acc.id,
          code: acc.code,
          name: acc.name,
          type: acc.type as SharedChartAccountType,
          normalBalance: acc.normal_balance as SharedNormalBalance,
          debitPaisa: totals.debitPaisa,
          creditPaisa: totals.creditPaisa,
        };
      }),
      query.includeZero,
    );

    return {
      period: {
        startDate: startDate ? startDate.toISOString() : null,
        asOfDate: asOfDate.toISOString(),
        branchId,
      },
      ...summary,
    };
  }

  async getGeneralLedger(tenantId: string, query: GeneralLedgerQueryInput) {
    await this.prisma.$transaction((tx) =>
      this.accountingService.ensureDefaultChartOfAccountsInternal(tx, tenantId, null),
    );

    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;
    const branchId = query.branchId ?? null;
    const skip = (query.page - 1) * query.limit;

    if (query.accountId) {
      const account = await this.prisma.chartOfAccount.findFirst({
        where: { id: query.accountId, tenant_id: tenantId },
      });
      if (!account) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Chart account not found for this tenant',
        });
      }

      const [openingRows, periodAggRows, totalRows, rawLines] = await Promise.all([
        startDate
          ? this.prisma.$queryRaw<Array<{ debit_paisa: string; credit_paisa: string }>>`
              SELECT
                COALESCE(SUM(jl.debit_paisa), 0)::bigint AS debit_paisa,
                COALESCE(SUM(jl.credit_paisa), 0)::bigint AS credit_paisa
              FROM journal_lines jl
              INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
              WHERE jl.tenant_id = ${tenantId}::uuid
                AND je.tenant_id = ${tenantId}::uuid
                AND jl.account_id = ${account.id}::uuid
                AND je.status IN ('POSTED', 'REVERSED')
                AND je.entry_date < ${startDate}::timestamptz
                AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
            `
          : Promise.resolve([{ debit_paisa: '0', credit_paisa: '0' }]),
        this.prisma.$queryRaw<Array<{ debit_paisa: string; credit_paisa: string; total_count: string }>>`
          SELECT
            COALESCE(SUM(jl.debit_paisa), 0)::bigint AS debit_paisa,
            COALESCE(SUM(jl.credit_paisa), 0)::bigint AS credit_paisa,
            COUNT(*)::bigint AS total_count
          FROM journal_lines jl
          INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
          WHERE jl.tenant_id = ${tenantId}::uuid
            AND je.tenant_id = ${tenantId}::uuid
            AND jl.account_id = ${account.id}::uuid
            AND je.status IN ('POSTED', 'REVERSED')
            AND (${startDate}::timestamptz IS NULL OR je.entry_date >= ${startDate}::timestamptz)
            AND (${endDate}::timestamptz IS NULL OR je.entry_date <= ${endDate}::timestamptz)
            AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
        `,
        this.prisma.$queryRaw<Array<{ debit_paisa: string; credit_paisa: string }>>`
          SELECT
            COALESCE(SUM(sub.debit_paisa), 0)::bigint AS debit_paisa,
            COALESCE(SUM(sub.credit_paisa), 0)::bigint AS credit_paisa
          FROM (
            SELECT jl.debit_paisa, jl.credit_paisa
            FROM journal_lines jl
            INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
            WHERE jl.tenant_id = ${tenantId}::uuid
              AND je.tenant_id = ${tenantId}::uuid
              AND jl.account_id = ${account.id}::uuid
              AND je.status IN ('POSTED', 'REVERSED')
              AND (${startDate}::timestamptz IS NULL OR je.entry_date >= ${startDate}::timestamptz)
              AND (${endDate}::timestamptz IS NULL OR je.entry_date <= ${endDate}::timestamptz)
              AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
            ORDER BY je.entry_date ASC, je.created_at ASC, jl.line_order ASC
            LIMIT ${skip}
          ) sub
        `,
        this.prisma.$queryRaw<
          Array<{
            id: string;
            journal_entry_id: string;
            entry_number: string;
            entry_date: Date;
            source: string;
            status: string;
            entry_description: string;
            line_description: string | null;
            debit_paisa: string;
            credit_paisa: string;
          }>
        >`
          SELECT
            jl.id,
            je.id AS journal_entry_id,
            je.entry_number,
            je.entry_date,
            je.source::text AS source,
            je.status::text AS status,
            je.description AS entry_description,
            jl.description AS line_description,
            jl.debit_paisa::bigint AS debit_paisa,
            jl.credit_paisa::bigint AS credit_paisa
          FROM journal_lines jl
          INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
          WHERE jl.tenant_id = ${tenantId}::uuid
            AND je.tenant_id = ${tenantId}::uuid
            AND jl.account_id = ${account.id}::uuid
            AND je.status IN ('POSTED', 'REVERSED')
            AND (${startDate}::timestamptz IS NULL OR je.entry_date >= ${startDate}::timestamptz)
            AND (${endDate}::timestamptz IS NULL OR je.entry_date <= ${endDate}::timestamptz)
            AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
          ORDER BY je.entry_date ASC, je.created_at ASC, jl.line_order ASC
          OFFSET ${skip}
          LIMIT ${query.limit}
        `,
      ]);

      const sign = account.normal_balance === NormalBalance.DEBIT ? 1 : -1;
      const openingBalancePaisa =
        (Number(openingRows[0]?.debit_paisa ?? 0) - Number(openingRows[0]?.credit_paisa ?? 0)) *
        sign;
      const priorInRangeDelta =
        (Number(totalRows[0]?.debit_paisa ?? 0) - Number(totalRows[0]?.credit_paisa ?? 0)) * sign;
      const periodDebitPaisa = Number(periodAggRows[0]?.debit_paisa ?? 0);
      const periodCreditPaisa = Number(periodAggRows[0]?.credit_paisa ?? 0);
      const total = Number(periodAggRows[0]?.total_count ?? 0);
      const closingBalancePaisa =
        openingBalancePaisa + (periodDebitPaisa - periodCreditPaisa) * sign;

      let running = openingBalancePaisa + priorInRangeDelta;
      const entries = rawLines.map((row) => {
        const debitPaisa = Number(row.debit_paisa);
        const creditPaisa = Number(row.credit_paisa);
        running += (debitPaisa - creditPaisa) * sign;
        return {
          id: row.id,
          journalEntryId: row.journal_entry_id,
          entryNumber: row.entry_number,
          entryDate: row.entry_date,
          source: row.source,
          status: row.status,
          description: row.line_description || row.entry_description,
          debitPaisa,
          creditPaisa,
          runningBalancePaisa: running,
        };
      });

      return {
        account: {
          id: account.id,
          code: account.code,
          name: account.name,
          type: account.type,
          normalBalance: account.normal_balance,
        },
        openingBalancePaisa,
        periodDebitPaisa,
        periodCreditPaisa,
        closingBalancePaisa,
        entries,
        meta: {
          total,
          page: query.page,
          limit: query.limit,
          hasMore: query.page * query.limit < total,
        },
      };
    }

    const [countRows, rawLines] = await Promise.all([
      this.prisma.$queryRaw<Array<{ total_count: string }>>`
        SELECT COUNT(*)::bigint AS total_count
        FROM journal_lines jl
        INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
        WHERE jl.tenant_id = ${tenantId}::uuid
          AND je.tenant_id = ${tenantId}::uuid
          AND je.status IN ('POSTED', 'REVERSED')
          AND (${startDate}::timestamptz IS NULL OR je.entry_date >= ${startDate}::timestamptz)
          AND (${endDate}::timestamptz IS NULL OR je.entry_date <= ${endDate}::timestamptz)
          AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
      `,
      this.prisma.$queryRaw<
        Array<{
          id: string;
          journal_entry_id: string;
          entry_number: string;
          entry_date: Date;
          source: string;
          status: string;
          account_id: string;
          account_code: string;
          account_name: string;
          entry_description: string;
          line_description: string | null;
          debit_paisa: string;
          credit_paisa: string;
        }>
      >`
        SELECT
          jl.id,
          je.id AS journal_entry_id,
          je.entry_number,
          je.entry_date,
          je.source::text AS source,
          je.status::text AS status,
          coa.id AS account_id,
          coa.code AS account_code,
          coa.name AS account_name,
          je.description AS entry_description,
          jl.description AS line_description,
          jl.debit_paisa::bigint AS debit_paisa,
          jl.credit_paisa::bigint AS credit_paisa
        FROM journal_lines jl
        INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
        INNER JOIN chart_of_accounts coa ON coa.id = jl.account_id
        WHERE jl.tenant_id = ${tenantId}::uuid
          AND je.tenant_id = ${tenantId}::uuid
          AND je.status IN ('POSTED', 'REVERSED')
          AND (${startDate}::timestamptz IS NULL OR je.entry_date >= ${startDate}::timestamptz)
          AND (${endDate}::timestamptz IS NULL OR je.entry_date <= ${endDate}::timestamptz)
          AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
        ORDER BY je.entry_date DESC, je.created_at DESC, jl.line_order ASC
        OFFSET ${skip}
        LIMIT ${query.limit}
      `,
    ]);

    const total = Number(countRows[0]?.total_count ?? 0);

    return {
      account: null,
      openingBalancePaisa: 0,
      periodDebitPaisa: 0,
      periodCreditPaisa: 0,
      closingBalancePaisa: 0,
      entries: rawLines.map((row) => ({
        id: row.id,
        journalEntryId: row.journal_entry_id,
        entryNumber: row.entry_number,
        entryDate: row.entry_date,
        source: row.source,
        status: row.status,
        accountId: row.account_id,
        accountCode: row.account_code,
        accountName: row.account_name,
        description: row.line_description || row.entry_description,
        debitPaisa: Number(row.debit_paisa),
        creditPaisa: Number(row.credit_paisa),
        runningBalancePaisa: null,
      })),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getProfitAndLoss(tenantId: string, query: AccountingReportDateRangeInput) {
    await this.prisma.$transaction((tx) =>
      this.accountingService.ensureDefaultChartOfAccountsInternal(tx, tenantId, null),
    );

    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;
    const branchId = query.branchId ?? null;

    const rows = await this.prisma.$queryRaw<
      Array<{
        account_id: string;
        code: string;
        name: string;
        type: ChartAccountType;
        system_key: string | null;
        debit_paisa: string;
        credit_paisa: string;
      }>
    >`
      SELECT
        coa.id AS account_id,
        coa.code,
        coa.name,
        coa.type,
        coa.system_key,
        COALESCE(SUM(jl.debit_paisa), 0)::bigint AS debit_paisa,
        COALESCE(SUM(jl.credit_paisa), 0)::bigint AS credit_paisa
      FROM chart_of_accounts coa
      LEFT JOIN journal_lines jl ON jl.account_id = coa.id AND jl.tenant_id = coa.tenant_id
        AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
      LEFT JOIN journal_entries je ON je.id = jl.journal_entry_id AND je.tenant_id = coa.tenant_id
        AND je.status IN ('POSTED', 'REVERSED')
        AND (${startDate}::timestamptz IS NULL OR je.entry_date >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR je.entry_date <= ${endDate}::timestamptz)
      WHERE coa.tenant_id = ${tenantId}::uuid
        AND coa.type IN ('REVENUE', 'EXPENSE')
      GROUP BY coa.id, coa.code, coa.name, coa.type, coa.system_key
      ORDER BY coa.code ASC
    `;

    // Note: LEFT JOIN with je filters in ON can still keep jl rows whose je didn't match!
    // Use an explicit filtered CTE / subquery for exactness.
    const filteredSums = await this.prisma.$queryRaw<
      Array<{
        account_id: string;
        code: string;
        name: string;
        type: ChartAccountType;
        system_key: string | null;
        debit_paisa: string;
        credit_paisa: string;
      }>
    >`
      SELECT
        coa.id AS account_id,
        coa.code,
        coa.name,
        coa.type,
        coa.system_key,
        COALESCE(SUM(jl.debit_paisa), 0)::bigint AS debit_paisa,
        COALESCE(SUM(jl.credit_paisa), 0)::bigint AS credit_paisa
      FROM chart_of_accounts coa
      INNER JOIN journal_lines jl ON jl.account_id = coa.id AND jl.tenant_id = coa.tenant_id
      INNER JOIN journal_entries je ON je.id = jl.journal_entry_id AND je.tenant_id = coa.tenant_id
      WHERE coa.tenant_id = ${tenantId}::uuid
        AND coa.type IN ('REVENUE', 'EXPENSE')
        AND je.status IN ('POSTED', 'REVERSED')
        AND (${startDate}::timestamptz IS NULL OR je.entry_date >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR je.entry_date <= ${endDate}::timestamptz)
        AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
      GROUP BY coa.id, coa.code, coa.name, coa.type, coa.system_key
      ORDER BY coa.code ASC
    `;
    void rows;

    const revenueAccounts: Array<{
      accountId: string;
      code: string;
      name: string;
      systemKey: string | null;
      amountPaisa: number;
    }> = [];
    const cogsAccounts: Array<{
      accountId: string;
      code: string;
      name: string;
      amountPaisa: number;
    }> = [];
    const operatingExpenseAccounts: Array<{
      accountId: string;
      code: string;
      name: string;
      amountPaisa: number;
    }> = [];

    for (const r of filteredSums) {
      const debit = Number(r.debit_paisa);
      const credit = Number(r.credit_paisa);
      if (r.type === ChartAccountType.REVENUE) {
        const amountPaisa = credit - debit;
        if (amountPaisa !== 0) {
          revenueAccounts.push({
            accountId: r.account_id,
            code: r.code,
            name: r.name,
            systemKey: r.system_key,
            amountPaisa,
          });
        }
      } else {
        const amountPaisa = debit - credit;
        if (amountPaisa !== 0) {
          if (r.system_key === SystemAccountKey.COGS) {
            cogsAccounts.push({
              accountId: r.account_id,
              code: r.code,
              name: r.name,
              amountPaisa,
            });
          } else {
            operatingExpenseAccounts.push({
              accountId: r.account_id,
              code: r.code,
              name: r.name,
              amountPaisa,
            });
          }
        }
      }
    }

    const netRevenuePaisa = revenueAccounts.reduce((s, a) => s + a.amountPaisa, 0);
    const cogsPaisa = cogsAccounts.reduce((s, a) => s + a.amountPaisa, 0);
    const grossProfitPaisa = netRevenuePaisa - cogsPaisa;
    const operatingExpensesPaisa = operatingExpenseAccounts.reduce((s, a) => s + a.amountPaisa, 0);
    const netProfitPaisa = grossProfitPaisa - operatingExpensesPaisa;

    const grossMarginPercent =
      netRevenuePaisa > 0 ? Math.round((grossProfitPaisa / netRevenuePaisa) * 10000) / 100 : 0;
    const netMarginPercent =
      netRevenuePaisa > 0 ? Math.round((netProfitPaisa / netRevenuePaisa) * 10000) / 100 : 0;

    return {
      period: {
        startDate: startDate ? startDate.toISOString() : null,
        endDate: endDate ? endDate.toISOString() : null,
        branchId,
      },
      revenueAccounts,
      netRevenuePaisa,
      cogsAccounts,
      cogsPaisa,
      grossProfitPaisa,
      grossMarginPercent,
      operatingExpenseAccounts,
      operatingExpensesPaisa,
      netProfitPaisa,
      netMarginPercent,
    };
  }

  async getBalanceSheet(tenantId: string, query: BalanceSheetQueryInput) {
    await this.prisma.$transaction((tx) =>
      this.accountingService.ensureDefaultChartOfAccountsInternal(tx, tenantId, null),
    );

    const asOfDate = query.asOfDate ?? new Date();
    const branchId = query.branchId ?? null;

    const sums = await this.prisma.$queryRaw<
      Array<{
        account_id: string;
        code: string;
        name: string;
        type: ChartAccountType;
        debit_paisa: string;
        credit_paisa: string;
      }>
    >`
      SELECT
        coa.id AS account_id,
        coa.code,
        coa.name,
        coa.type,
        COALESCE(SUM(jl.debit_paisa), 0)::bigint AS debit_paisa,
        COALESCE(SUM(jl.credit_paisa), 0)::bigint AS credit_paisa
      FROM chart_of_accounts coa
      INNER JOIN journal_lines jl ON jl.account_id = coa.id AND jl.tenant_id = coa.tenant_id
      INNER JOIN journal_entries je ON je.id = jl.journal_entry_id AND je.tenant_id = coa.tenant_id
      WHERE coa.tenant_id = ${tenantId}::uuid
        AND je.status IN ('POSTED', 'REVERSED')
        AND je.entry_date <= ${asOfDate}::timestamptz
        AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
      GROUP BY coa.id, coa.code, coa.name, coa.type
      ORDER BY coa.code ASC
    `;

    const assets: Array<{ accountId: string; code: string; name: string; balancePaisa: number }> = [];
    const liabilities: Array<{ accountId: string; code: string; name: string; balancePaisa: number }> = [];
    const equity: Array<{ accountId: string; code: string; name: string; balancePaisa: number }> = [];

    let netIncomePaisa = 0;

    for (const r of sums) {
      const debit = Number(r.debit_paisa);
      const credit = Number(r.credit_paisa);

      switch (r.type) {
        case ChartAccountType.ASSET: {
          const bal = debit - credit;
          if (bal !== 0) {
            assets.push({ accountId: r.account_id, code: r.code, name: r.name, balancePaisa: bal });
          }
          break;
        }
        case ChartAccountType.LIABILITY: {
          const bal = credit - debit;
          if (bal !== 0) {
            liabilities.push({ accountId: r.account_id, code: r.code, name: r.name, balancePaisa: bal });
          }
          break;
        }
        case ChartAccountType.EQUITY: {
          const bal = credit - debit;
          if (bal !== 0) {
            equity.push({ accountId: r.account_id, code: r.code, name: r.name, balancePaisa: bal });
          }
          break;
        }
        case ChartAccountType.REVENUE: {
          netIncomePaisa += credit - debit;
          break;
        }
        case ChartAccountType.EXPENSE: {
          netIncomePaisa -= debit - credit;
          break;
        }
      }
    }

    const totalAssetsPaisa = assets.reduce((s, a) => s + a.balancePaisa, 0);
    const totalLiabilitiesPaisa = liabilities.reduce((s, l) => s + l.balancePaisa, 0);
    const totalContributedEquityPaisa = equity.reduce((s, e) => s + e.balancePaisa, 0);
    const totalEquityPaisa = totalContributedEquityPaisa + netIncomePaisa;
    const totalLiabilitiesAndEquityPaisa = totalLiabilitiesPaisa + totalEquityPaisa;

    return {
      asOfDate: asOfDate.toISOString(),
      branchId,
      assets,
      totalAssetsPaisa,
      liabilities,
      totalLiabilitiesPaisa,
      equity,
      currentNetIncomePaisa: netIncomePaisa,
      totalEquityPaisa,
      totalLiabilitiesAndEquityPaisa,
      isBalanced: totalAssetsPaisa === totalLiabilitiesAndEquityPaisa,
    };
  }

  async getCashFlowSummary(tenantId: string, query: AccountingReportDateRangeInput) {
    await this.prisma.$transaction((tx) =>
      this.accountingService.ensureDefaultChartOfAccountsInternal(tx, tenantId, null),
    );

    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;
    const branchId = query.branchId ?? null;

    const cashKeys = [
      SystemAccountKey.CASH,
      SystemAccountKey.BANK,
      SystemAccountKey.MOBILE_MONEY,
    ];

    const [openingRows, periodRows] = await Promise.all([
      startDate
        ? this.prisma.$queryRaw<Array<{ debit_paisa: string; credit_paisa: string }>>`
            SELECT
              COALESCE(SUM(jl.debit_paisa), 0)::bigint AS debit_paisa,
              COALESCE(SUM(jl.credit_paisa), 0)::bigint AS credit_paisa
            FROM journal_lines jl
            INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
            INNER JOIN chart_of_accounts coa ON coa.id = jl.account_id
            WHERE jl.tenant_id = ${tenantId}::uuid
              AND je.tenant_id = ${tenantId}::uuid
              AND coa.system_key IN ('CASH', 'BANK', 'MOBILE_MONEY')
              AND je.status IN ('POSTED', 'REVERSED')
              AND je.entry_date < ${startDate}::timestamptz
              AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
          `
        : Promise.resolve([{ debit_paisa: '0', credit_paisa: '0' }]),
      this.prisma.$queryRaw<
        Array<{
          source: string;
          system_key: string;
          inflow_paisa: string;
          outflow_paisa: string;
        }>
      >`
        SELECT
          je.source::text AS source,
          coa.system_key,
          COALESCE(SUM(jl.debit_paisa), 0)::bigint AS inflow_paisa,
          COALESCE(SUM(jl.credit_paisa), 0)::bigint AS outflow_paisa
        FROM journal_lines jl
        INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
        INNER JOIN chart_of_accounts coa ON coa.id = jl.account_id
        WHERE jl.tenant_id = ${tenantId}::uuid
          AND je.tenant_id = ${tenantId}::uuid
          AND coa.system_key IN ('CASH', 'BANK', 'MOBILE_MONEY')
          AND je.status IN ('POSTED', 'REVERSED')
          AND (${startDate}::timestamptz IS NULL OR je.entry_date >= ${startDate}::timestamptz)
          AND (${endDate}::timestamptz IS NULL OR je.entry_date <= ${endDate}::timestamptz)
          AND (${branchId}::uuid IS NULL OR jl.branch_id = ${branchId}::uuid)
        GROUP BY je.source, coa.system_key
        ORDER BY je.source ASC, coa.system_key ASC
      `,
    ]);
    void cashKeys;

    const openingCashPaisa =
      Number(openingRows[0]?.debit_paisa ?? 0) - Number(openingRows[0]?.credit_paisa ?? 0);

    const operatingSources = new Set([
      'SALE',
      'SALE_RETURN',
      'SALE_VOID',
      'CUSTOMER_PAYMENT',
      'PURCHASE',
      'PURCHASE_RETURN',
      'SUPPLIER_PAYMENT',
      'EXPENSE',
      'EXPENSE_VOID',
      'PAYROLL',
      'SALARY_ADVANCE',
      'BANK_RECONCILIATION',
    ]);

    const bySourceMap = new Map<string, { source: string; inflowPaisa: number; outflowPaisa: number }>();
    let operatingNetPaisa = 0;
    let financingAndOtherNetPaisa = 0;
    let totalInflowsPaisa = 0;
    let totalOutflowsPaisa = 0;

    for (const r of periodRows) {
      const inflow = Number(r.inflow_paisa);
      const outflow = Number(r.outflow_paisa);
      totalInflowsPaisa += inflow;
      totalOutflowsPaisa += outflow;
      const net = inflow - outflow;

      if (operatingSources.has(r.source)) {
        operatingNetPaisa += net;
      } else {
        financingAndOtherNetPaisa += net;
      }

      const prev = bySourceMap.get(r.source) ?? {
        source: r.source,
        inflowPaisa: 0,
        outflowPaisa: 0,
      };
      prev.inflowPaisa += inflow;
      prev.outflowPaisa += outflow;
      bySourceMap.set(r.source, prev);
    }

    const netCashChangePaisa = totalInflowsPaisa - totalOutflowsPaisa;
    const closingCashPaisa = openingCashPaisa + netCashChangePaisa;

    return {
      period: {
        startDate: startDate ? startDate.toISOString() : null,
        endDate: endDate ? endDate.toISOString() : null,
        branchId,
      },
      openingCashPaisa,
      totalInflowsPaisa,
      totalOutflowsPaisa,
      operatingNetPaisa,
      financingAndOtherNetPaisa,
      netCashChangePaisa,
      closingCashPaisa,
      breakdownBySource: [...bySourceMap.values()].map((item) => ({
        ...item,
        netPaisa: item.inflowPaisa - item.outflowPaisa,
      })),
    };
  }
}
