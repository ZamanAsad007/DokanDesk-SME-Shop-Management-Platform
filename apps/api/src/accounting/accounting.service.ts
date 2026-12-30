import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ConflictException,
  OnModuleInit,
} from '@nestjs/common';
import crypto from 'node:crypto';
import {
  AccountingPeriodStatus,
  ChartAccountType,
  JournalEntrySource,
  JournalEntryStatus,
  MoneyAccountType,
  NormalBalance,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import {
  ApiErrorCode,
  DEFAULT_CHART_OF_ACCOUNTS,
  SystemAccountKey,
  getNormalBalanceForAccountType,
  mapPaymentMethodToAccountType,
  validateBalancedJournalLines,
} from '@dokandesk/shared';
import type {
  ChartAccountQueryInput,
  CloseAccountingPeriodInput,
  CreateChartAccountInput,
  CreateManualJournalInput,
  JournalEntryQueryInput,
  RejectJournalInput,
  ReverseJournalInput,
  UpdateChartAccountInput,
} from './dto/accounting.dto.js';

export interface JournalLinePostingInput {
  accountId: string;
  debitPaisa: number;
  creditPaisa: number;
  description?: string | null;
  branchId?: string | null;
}

export interface PostJournalEntryParams {
  tenantId: string;
  branchId?: string | null;
  entryDate?: Date;
  source: JournalEntrySource;
  status?: JournalEntryStatus;
  referenceType?: string | null;
  referenceId?: string | null;
  description: string;
  reversedEntryId?: string | null;
  isCompensating?: boolean;
  userId?: string | null;
  lines: JournalLinePostingInput[];
}

export type SystemAccountMap = Map<
  SystemAccountKey,
  { id: string; code: string; name: string; type: ChartAccountType; normal_balance: NormalBalance }
>;

function mapMoneyAccountTypeToSystemKey(type: MoneyAccountType | string): SystemAccountKey {
  switch (type) {
    case MoneyAccountType.CASH:
      return SystemAccountKey.CASH;
    case MoneyAccountType.MOBILE_MONEY:
      return SystemAccountKey.MOBILE_MONEY;
    case MoneyAccountType.BANK:
    default:
      return SystemAccountKey.BANK;
  }
}

@Injectable()
export class AccountingService implements OnModuleInit {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    // Enforce append-only invariant on journal_lines at the database trigger level
    try {
      await this.prisma.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION prevent_journal_lines_mutation()
        RETURNS TRIGGER AS $$
        BEGIN
          RAISE EXCEPTION 'journal_lines is append-only: updates and deletes are forbidden';
        END;
        $$ LANGUAGE plpgsql;
      `);
      await this.prisma.$executeRawUnsafe(`
        DROP TRIGGER IF EXISTS trg_journal_lines_append_only ON journal_lines;
      `);
      await this.prisma.$executeRawUnsafe(`
        CREATE TRIGGER trg_journal_lines_append_only
        BEFORE UPDATE OR DELETE ON journal_lines
        FOR EACH ROW
        EXECUTE FUNCTION prevent_journal_lines_mutation();
      `);
    } catch {
      // Non-blocking in environments managing triggers externally
    }
  }

  // ================= CHART OF ACCOUNTS PROVISIONING =================

  /**
   * Lazily seeds the default SME Chart of Accounts for a tenant using conflict-safe inserts
   * and returns a lookup map keyed by `system_key`.
   */
  async ensureDefaultChartOfAccountsInternal(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId?: string | null,
  ): Promise<SystemAccountMap> {
    const existing = await tx.chartOfAccount.findMany({
      where: { tenant_id: tenantId, system_key: { not: null } },
      select: {
        id: true,
        code: true,
        name: true,
        type: true,
        normal_balance: true,
        system_key: true,
      },
    });

    const existingKeys = new Set(existing.map((a) => a.system_key));
    const missing = DEFAULT_CHART_OF_ACCOUNTS.filter((tpl) => !existingKeys.has(tpl.systemKey));

    if (missing.length > 0) {
      const now = new Date();
      for (const tpl of missing) {
        const id = crypto.randomUUID();
        await tx.$executeRaw`
          INSERT INTO chart_of_accounts (
            id, tenant_id, code, name, type, normal_balance,
            system_key, description, is_system, is_active,
            created_by, created_at, updated_at
          ) VALUES (
            ${id}::uuid,
            ${tenantId}::uuid,
            ${tpl.code},
            ${tpl.name},
            ${tpl.type}::"ChartAccountType",
            ${tpl.normalBalance}::"NormalBalance",
            ${tpl.systemKey},
            ${tpl.description},
            true,
            true,
            ${userId ?? null}::uuid,
            ${now},
            ${now}
          )
          ON CONFLICT DO NOTHING
        `;
      }
    }

    const allSystemAccounts =
      missing.length === 0
        ? existing
        : await tx.chartOfAccount.findMany({
            where: { tenant_id: tenantId, system_key: { not: null } },
            select: {
              id: true,
              code: true,
              name: true,
              type: true,
              normal_balance: true,
              system_key: true,
            },
          });

    const map: SystemAccountMap = new Map();
    for (const acc of allSystemAccounts) {
      if (acc.system_key) {
        map.set(acc.system_key as SystemAccountKey, {
          id: acc.id,
          code: acc.code,
          name: acc.name,
          type: acc.type,
          normal_balance: acc.normal_balance,
        });
      }
    }
    return map;
  }

  private getRequiredAccountId(map: SystemAccountMap, key: SystemAccountKey): string {
    const acc = map.get(key);
    if (!acc) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: `System chart account "${key}" not found for tenant`,
      });
    }
    return acc.id;
  }

  // ================= ACCOUNTING PERIODS & SEQUENCE =================

  async ensureAndAssertOpenPeriodInternal(
    tx: Prisma.TransactionClient,
    tenantId: string,
    entryDate: Date,
  ): Promise<string> {
    const year = entryDate.getUTCFullYear();
    const month = entryDate.getUTCMonth() + 1;
    const periodName = `${year}-${String(month).padStart(2, '0')}`;
    const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
    const endDate = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

    const newId = crypto.randomUUID();
    await tx.$executeRaw`
      INSERT INTO accounting_periods (
        id, tenant_id, year, month, name, start_date, end_date, status, created_at, updated_at
      ) VALUES (
        ${newId}::uuid,
        ${tenantId}::uuid,
        ${year},
        ${month},
        ${periodName},
        ${startDate},
        ${endDate},
        'OPEN'::"AccountingPeriodStatus",
        NOW(),
        NOW()
      )
      ON CONFLICT (tenant_id, year, month) DO NOTHING
    `;

    const [period] = await tx.$queryRaw<
      Array<{ id: string; status: AccountingPeriodStatus; name: string }>
    >`
      SELECT id, status, name
      FROM accounting_periods
      WHERE tenant_id = ${tenantId}::uuid AND year = ${year} AND month = ${month}
      FOR SHARE
    `;

    if (period.status === AccountingPeriodStatus.CLOSED) {
      throw new BadRequestException({
        code: ApiErrorCode.ACCOUNTING_PERIOD_CLOSED,
        message: `Accounting period ${period.name} is closed and locked for postings`,
      });
    }

    return period.id;
  }

  private async allocateEntryNumberInternal(
    tx: Prisma.TransactionClient,
    tenantId: string,
  ): Promise<string> {
    const [counter] = await tx.$queryRaw<Array<{ last_seq: number }>>`
      INSERT INTO journal_counters (id, tenant_id, last_seq, updated_at)
      VALUES (${crypto.randomUUID()}::uuid, ${tenantId}::uuid, 1, NOW())
      ON CONFLICT (tenant_id)
      DO UPDATE SET last_seq = journal_counters.last_seq + 1, updated_at = NOW()
      RETURNING last_seq
    `;
    return `JE-${String(counter.last_seq).padStart(6, '0')}`;
  }

  // ================= CORE JOURNAL POSTING =================

  async postJournalEntryInternal(
    tx: Prisma.TransactionClient,
    params: PostJournalEntryParams,
  ) {
    let validation: { totalDebitPaisa: number; totalCreditPaisa: number };
    try {
      validation = validateBalancedJournalLines(params.lines);
    } catch (err) {
      throw new BadRequestException({
        code: ApiErrorCode.UNBALANCED_JOURNAL_ENTRY,
        message: err instanceof Error ? err.message : 'Journal entry is unbalanced',
      });
    }

    const entryDate = params.entryDate ?? new Date();
    const status = params.status ?? JournalEntryStatus.POSTED;
    const periodId = await this.ensureAndAssertOpenPeriodInternal(tx, params.tenantId, entryDate);
    const entryNumber = await this.allocateEntryNumberInternal(tx, params.tenantId);

    const now = new Date();
    const isPosted = status === JournalEntryStatus.POSTED;

    const entry = await tx.journalEntry.create({
      data: {
        tenant_id: params.tenantId,
        branch_id: params.branchId ?? null,
        period_id: periodId,
        entry_number: entryNumber,
        entry_date: entryDate,
        source: params.source,
        status,
        reference_type: params.referenceType ?? null,
        reference_id: params.referenceId ?? null,
        description: params.description.slice(0, 500),
        total_debit_paisa: BigInt(validation.totalDebitPaisa),
        total_credit_paisa: BigInt(validation.totalCreditPaisa),
        reversed_entry_id: params.reversedEntryId ?? null,
        is_compensating: params.isCompensating ?? false,
        approved_by: isPosted && params.source !== JournalEntrySource.MANUAL ? null : isPosted ? params.userId ?? null : null,
        approved_at: isPosted ? now : null,
        posted_at: isPosted ? now : null,
        created_by: params.userId ?? null,
        lines: {
          create: params.lines.map((line, index) => ({
            tenant_id: params.tenantId,
            account_id: line.accountId,
            branch_id: line.branchId ?? params.branchId ?? null,
            debit_paisa: BigInt(line.debitPaisa),
            credit_paisa: BigInt(line.creditPaisa),
            description: line.description ?? null,
            line_order: index + 1,
          })),
        },
      },
      include: {
        lines: {
          include: {
            account: { select: { id: true, code: true, name: true, type: true } },
          },
          orderBy: { line_order: 'asc' },
        },
      },
    });

    return entry;
  }

  // ================= AUTO-POSTING DOMAIN EVENT HANDLERS =================

  async autoPostSaleInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      saleId: string;
      invoiceNumber: string;
      saleDate: Date;
      totalPaisa: number;
      vatPaisa: number;
      duePaisa: number;
      cogsPaisa: number;
      payments: ReadonlyArray<{ method: string; amountPaisa: number }>;
      userId?: string | null;
      isB2b?: boolean;
    },
  ) {
    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );

    const lines: JournalLinePostingInput[] = [];
    const cashBucketTotals = new Map<SystemAccountKey, number>();

    for (const p of params.payments) {
      if (p.method === 'DUE' || p.amountPaisa <= 0) continue;
      const acctType = mapPaymentMethodToAccountType(p.method);
      const key = mapMoneyAccountTypeToSystemKey(acctType);
      cashBucketTotals.set(key, (cashBucketTotals.get(key) ?? 0) + p.amountPaisa);
    }

    for (const [key, amount] of cashBucketTotals.entries()) {
      if (amount > 0) {
        lines.push({
          accountId: this.getRequiredAccountId(accounts, key),
          debitPaisa: amount,
          creditPaisa: 0,
          description: `${key} receipt for ${params.invoiceNumber}`,
        });
      }
    }

    if (params.duePaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.ACCOUNTS_RECEIVABLE),
        debitPaisa: params.duePaisa,
        creditPaisa: 0,
        description: `Customer due for ${params.invoiceNumber}`,
      });
    }

    const netRevenuePaisa = params.totalPaisa - params.vatPaisa;
    if (netRevenuePaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.SALES_REVENUE),
        debitPaisa: 0,
        creditPaisa: netRevenuePaisa,
        description: `Sales revenue for ${params.invoiceNumber}`,
      });
    }

    if (params.vatPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.OUTPUT_VAT),
        debitPaisa: 0,
        creditPaisa: params.vatPaisa,
        description: `Output VAT for ${params.invoiceNumber}`,
      });
    }

    if (params.cogsPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.COGS),
        debitPaisa: params.cogsPaisa,
        creditPaisa: 0,
        description: `Cost of goods sold for ${params.invoiceNumber}`,
      });
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.INVENTORY),
        debitPaisa: 0,
        creditPaisa: params.cogsPaisa,
        description: `Inventory deduction for ${params.invoiceNumber}`,
      });
    }

    if (lines.length < 2) {
      return null;
    }

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.saleDate,
      source: JournalEntrySource.SALE,
      referenceType: 'SALE',
      referenceId: params.saleId,
      description: `${params.isB2b ? 'B2B' : 'POS'} Sale ${params.invoiceNumber}`,
      userId: params.userId,
      lines,
    });
  }

  async autoPostSaleReturnInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      saleReturnId: string;
      returnNumber: string;
      invoiceNumber: string;
      returnDate: Date;
      totalReturnPaisa: number;
      vatReturnedPaisa: number;
      dueReversedPaisa: number;
      cashRefundPaisa: number;
      refundMethod: string;
      returnedCogsPaisa: number;
      userId?: string | null;
    },
  ) {
    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );

    const lines: JournalLinePostingInput[] = [];
    const netReturnPaisa = params.totalReturnPaisa - params.vatReturnedPaisa;

    if (netReturnPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.SALES_RETURNS),
        debitPaisa: netReturnPaisa,
        creditPaisa: 0,
        description: `Sales return ${params.returnNumber}`,
      });
    }

    if (params.vatReturnedPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.OUTPUT_VAT),
        debitPaisa: params.vatReturnedPaisa,
        creditPaisa: 0,
        description: `Output VAT reversed on ${params.returnNumber}`,
      });
    }

    if (params.dueReversedPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.ACCOUNTS_RECEIVABLE),
        debitPaisa: 0,
        creditPaisa: params.dueReversedPaisa,
        description: `Customer receivable reversed on ${params.returnNumber}`,
      });
    }

    if (params.cashRefundPaisa > 0) {
      const acctType = mapPaymentMethodToAccountType(params.refundMethod);
      const key = mapMoneyAccountTypeToSystemKey(acctType);
      lines.push({
        accountId: this.getRequiredAccountId(accounts, key),
        debitPaisa: 0,
        creditPaisa: params.cashRefundPaisa,
        description: `Refund paid on ${params.returnNumber}`,
      });
    }

    if (params.returnedCogsPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.INVENTORY),
        debitPaisa: params.returnedCogsPaisa,
        creditPaisa: 0,
        description: `Inventory restored on ${params.returnNumber}`,
      });
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.COGS),
        debitPaisa: 0,
        creditPaisa: params.returnedCogsPaisa,
        description: `COGS reversed on ${params.returnNumber}`,
      });
    }

    if (lines.length < 2) {
      return null;
    }

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.returnDate,
      source: JournalEntrySource.SALE_RETURN,
      referenceType: 'SALE_RETURN',
      referenceId: params.saleReturnId,
      description: `Sale Return ${params.returnNumber} (${params.invoiceNumber})`,
      userId: params.userId,
      lines,
    });
  }

  async autoPostSaleVoidInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      saleId: string;
      invoiceNumber: string;
      voidDate: Date;
      totalPaisa: number;
      vatPaisa: number;
      duePaisa: number;
      cogsPaisa: number;
      payments: ReadonlyArray<{ method: string; amountPaisa: number }>;
      userId?: string | null;
    },
  ) {
    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );

    const origEntry = await tx.journalEntry.findFirst({
      where: {
        tenant_id: params.tenantId,
        source: JournalEntrySource.SALE,
        reference_type: 'SALE',
        reference_id: params.saleId,
        status: JournalEntryStatus.POSTED,
      },
      include: { period: { select: { status: true } } },
    });

    const lines: JournalLinePostingInput[] = [];
    const netRevenuePaisa = params.totalPaisa - params.vatPaisa;

    if (netRevenuePaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.SALES_REVENUE),
        debitPaisa: netRevenuePaisa,
        creditPaisa: 0,
        description: `Void sales revenue ${params.invoiceNumber}`,
      });
    }

    if (params.vatPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.OUTPUT_VAT),
        debitPaisa: params.vatPaisa,
        creditPaisa: 0,
        description: `Void output VAT ${params.invoiceNumber}`,
      });
    }

    if (params.duePaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.ACCOUNTS_RECEIVABLE),
        debitPaisa: 0,
        creditPaisa: params.duePaisa,
        description: `Void customer due ${params.invoiceNumber}`,
      });
    }

    const cashBucketTotals = new Map<SystemAccountKey, number>();
    for (const p of params.payments) {
      if (p.method === 'DUE' || p.amountPaisa <= 0) continue;
      const acctType = mapPaymentMethodToAccountType(p.method);
      const key = mapMoneyAccountTypeToSystemKey(acctType);
      cashBucketTotals.set(key, (cashBucketTotals.get(key) ?? 0) + p.amountPaisa);
    }

    for (const [key, amount] of cashBucketTotals.entries()) {
      if (amount > 0) {
        lines.push({
          accountId: this.getRequiredAccountId(accounts, key),
          debitPaisa: 0,
          creditPaisa: amount,
          description: `Void refund ${key} for ${params.invoiceNumber}`,
        });
      }
    }

    if (params.cogsPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.INVENTORY),
        debitPaisa: params.cogsPaisa,
        creditPaisa: 0,
        description: `Inventory restored on void ${params.invoiceNumber}`,
      });
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.COGS),
        debitPaisa: 0,
        creditPaisa: params.cogsPaisa,
        description: `COGS reversed on void ${params.invoiceNumber}`,
      });
    }

    if (lines.length < 2) {
      return null;
    }

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.voidDate,
      source: JournalEntrySource.SALE_VOID,
      referenceType: 'SALE_VOID',
      referenceId: params.saleId,
      reversedEntryId: origEntry?.id ?? null,
      isCompensating: origEntry?.period?.status === AccountingPeriodStatus.CLOSED,
      description: `Void Sale ${params.invoiceNumber}`,
      userId: params.userId,
      lines,
    });
  }

  async autoPostPurchaseInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      purchaseInvoiceId: string;
      invoiceNumber: string;
      receivedDate: Date;
      totalPaisa: number;
      taxPaisa: number;
      userId?: string | null;
    },
  ) {
    if (params.totalPaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );

    const inventoryPaisa = params.totalPaisa - params.taxPaisa;
    const lines: JournalLinePostingInput[] = [];

    if (inventoryPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.INVENTORY),
        debitPaisa: inventoryPaisa,
        creditPaisa: 0,
        description: `Inventory received ${params.invoiceNumber}`,
      });
    }

    if (params.taxPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.INPUT_VAT),
        debitPaisa: params.taxPaisa,
        creditPaisa: 0,
        description: `Input VAT on ${params.invoiceNumber}`,
      });
    }

    lines.push({
      accountId: this.getRequiredAccountId(accounts, SystemAccountKey.ACCOUNTS_PAYABLE),
      debitPaisa: 0,
      creditPaisa: params.totalPaisa,
      description: `Supplier payable for ${params.invoiceNumber}`,
    });

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.receivedDate,
      source: JournalEntrySource.PURCHASE,
      referenceType: 'PURCHASE_INVOICE',
      referenceId: params.purchaseInvoiceId,
      description: `Purchase Invoice ${params.invoiceNumber}`,
      userId: params.userId,
      lines,
    });
  }

  async autoPostPurchaseReturnInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      purchaseReturnId: string;
      returnNumber: string;
      returnDate: Date;
      totalReturnPaisa: number;
      userId?: string | null;
    },
  ) {
    if (params.totalReturnPaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.returnDate,
      source: JournalEntrySource.PURCHASE_RETURN,
      referenceType: 'PURCHASE_RETURN',
      referenceId: params.purchaseReturnId,
      description: `Purchase Return ${params.returnNumber}`,
      userId: params.userId,
      lines: [
        {
          accountId: this.getRequiredAccountId(accounts, SystemAccountKey.ACCOUNTS_PAYABLE),
          debitPaisa: params.totalReturnPaisa,
          creditPaisa: 0,
          description: `Payable reduced on ${params.returnNumber}`,
        },
        {
          accountId: this.getRequiredAccountId(accounts, SystemAccountKey.INVENTORY),
          debitPaisa: 0,
          creditPaisa: params.totalReturnPaisa,
          description: `Inventory returned on ${params.returnNumber}`,
        },
      ],
    });
  }

  async autoPostSupplierPaymentInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      paymentId: string;
      paymentNumber: string;
      paymentMethod: string;
      paymentDate: Date;
      amountPaisa: number;
      userId?: string | null;
    },
  ) {
    if (params.amountPaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );
    const cashKey = mapMoneyAccountTypeToSystemKey(
      mapPaymentMethodToAccountType(params.paymentMethod),
    );

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.paymentDate,
      source: JournalEntrySource.SUPPLIER_PAYMENT,
      referenceType: 'SUPPLIER_PAYMENT',
      referenceId: params.paymentId,
      description: `Supplier Payment ${params.paymentNumber}`,
      userId: params.userId,
      lines: [
        {
          accountId: this.getRequiredAccountId(accounts, SystemAccountKey.ACCOUNTS_PAYABLE),
          debitPaisa: params.amountPaisa,
          creditPaisa: 0,
          description: `Payable settled ${params.paymentNumber}`,
        },
        {
          accountId: this.getRequiredAccountId(accounts, cashKey),
          debitPaisa: 0,
          creditPaisa: params.amountPaisa,
          description: `Outflow for ${params.paymentNumber}`,
        },
      ],
    });
  }

  async autoPostCustomerPaymentInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      paymentId: string;
      receiptNumber: string;
      paymentMethod: string;
      paymentDate: Date;
      amountPaisa: number;
      userId?: string | null;
    },
  ) {
    if (params.amountPaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );
    const cashKey = mapMoneyAccountTypeToSystemKey(
      mapPaymentMethodToAccountType(params.paymentMethod),
    );

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.paymentDate,
      source: JournalEntrySource.CUSTOMER_PAYMENT,
      referenceType: 'CUSTOMER_PAYMENT',
      referenceId: params.paymentId,
      description: `Customer Collection ${params.receiptNumber}`,
      userId: params.userId,
      lines: [
        {
          accountId: this.getRequiredAccountId(accounts, cashKey),
          debitPaisa: params.amountPaisa,
          creditPaisa: 0,
          description: `Receipt ${params.receiptNumber}`,
        },
        {
          accountId: this.getRequiredAccountId(accounts, SystemAccountKey.ACCOUNTS_RECEIVABLE),
          debitPaisa: 0,
          creditPaisa: params.amountPaisa,
          description: `Receivable settled ${params.receiptNumber}`,
        },
      ],
    });
  }

  async autoPostCodRemittanceInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      remittanceId: string;
      remittanceNumber: string;
      providerCode: string;
      remittedAt: Date;
      moneyAccountType: MoneyAccountType;
      grossCodPaisa: number;
      courierFeePaisa: number;
      netReceivedPaisa: number;
      arSettledPaisa: number;
      userId?: string | null;
    },
  ) {
    if (params.grossCodPaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );
    const cashKey = mapMoneyAccountTypeToSystemKey(params.moneyAccountType);
    const lines: JournalLinePostingInput[] = [];

    if (params.netReceivedPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, cashKey),
        debitPaisa: params.netReceivedPaisa,
        creditPaisa: 0,
        description: `COD payout received (${params.providerCode}) ${params.remittanceNumber}`,
      });
    }

    if (params.courierFeePaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.OPERATING_EXPENSE),
        debitPaisa: params.courierFeePaisa,
        creditPaisa: 0,
        description: `Courier delivery/COD charges ${params.remittanceNumber}`,
      });
    }

    if (params.arSettledPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.ACCOUNTS_RECEIVABLE),
        debitPaisa: 0,
        creditPaisa: params.arSettledPaisa,
        description: `COD receivables settled ${params.remittanceNumber}`,
      });
    }

    const residualPaisa = params.grossCodPaisa - params.arSettledPaisa;
    if (residualPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.OTHER_INCOME),
        debitPaisa: 0,
        creditPaisa: residualPaisa,
        description: `COD remittance settlement ${params.remittanceNumber}`,
      });
    }

    if (lines.length < 2) return null;

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.remittedAt,
      source: JournalEntrySource.COD_REMITTANCE,
      referenceType: 'COD_REMITTANCE',
      referenceId: params.remittanceId,
      description: `COD Remittance ${params.remittanceNumber} (${params.providerCode})`,
      userId: params.userId,
      lines,
    });
  }

  async autoPostExpenseInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      expenseId: string;
      expenseNumber: string;
      title: string;
      moneyAccountType: MoneyAccountType;
      expenseDate: Date;
      amountPaisa: number;
      userId?: string | null;
    },
  ) {
    if (params.amountPaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );
    const cashKey = mapMoneyAccountTypeToSystemKey(params.moneyAccountType);

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.expenseDate,
      source: JournalEntrySource.EXPENSE,
      referenceType: 'EXPENSE',
      referenceId: params.expenseId,
      description: `Expense ${params.expenseNumber}: ${params.title}`,
      userId: params.userId,
      lines: [
        {
          accountId: this.getRequiredAccountId(accounts, SystemAccountKey.OPERATING_EXPENSE),
          debitPaisa: params.amountPaisa,
          creditPaisa: 0,
          description: params.title,
        },
        {
          accountId: this.getRequiredAccountId(accounts, cashKey),
          debitPaisa: 0,
          creditPaisa: params.amountPaisa,
          description: `Paid from ${cashKey}`,
        },
      ],
    });
  }

  async autoPostExpenseVoidInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      expenseId: string;
      expenseNumber: string;
      reason: string;
      moneyAccountType: MoneyAccountType;
      voidDate: Date;
      amountPaisa: number;
      userId?: string | null;
    },
  ) {
    if (params.amountPaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );
    const cashKey = mapMoneyAccountTypeToSystemKey(params.moneyAccountType);

    const origEntry = await tx.journalEntry.findFirst({
      where: {
        tenant_id: params.tenantId,
        source: JournalEntrySource.EXPENSE,
        reference_type: 'EXPENSE',
        reference_id: params.expenseId,
        status: JournalEntryStatus.POSTED,
      },
      include: { period: { select: { status: true } } },
    });

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.voidDate,
      source: JournalEntrySource.EXPENSE_VOID,
      referenceType: 'EXPENSE_VOID',
      referenceId: params.expenseId,
      reversedEntryId: origEntry?.id ?? null,
      isCompensating: origEntry?.period?.status === AccountingPeriodStatus.CLOSED,
      description: `Void Expense ${params.expenseNumber}: ${params.reason}`,
      userId: params.userId,
      lines: [
        {
          accountId: this.getRequiredAccountId(accounts, cashKey),
          debitPaisa: params.amountPaisa,
          creditPaisa: 0,
          description: `Reversal to ${cashKey}`,
        },
        {
          accountId: this.getRequiredAccountId(accounts, SystemAccountKey.OPERATING_EXPENSE),
          debitPaisa: 0,
          creditPaisa: params.amountPaisa,
          description: `Reversed ${params.expenseNumber}`,
        },
      ],
    });
  }

  async autoPostPayrollPaidInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      payrollRunId: string;
      runNumber: string;
      year: number;
      month: number;
      paidAt: Date;
      moneyAccountType: MoneyAccountType;
      netPayPaisa: number;
      advanceRecoveryPaisa: number;
      otherDeductionsPaisa: number;
      userId?: string | null;
    },
  ) {
    const totalExpensePaisa =
      params.netPayPaisa + params.advanceRecoveryPaisa + params.otherDeductionsPaisa;
    if (totalExpensePaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );
    const cashKey = mapMoneyAccountTypeToSystemKey(params.moneyAccountType);

    const lines: JournalLinePostingInput[] = [
      {
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.PAYROLL_EXPENSE),
        debitPaisa: totalExpensePaisa,
        creditPaisa: 0,
        description: `Payroll ${params.runNumber} (${params.year}-${String(params.month).padStart(2, '0')})`,
      },
    ];

    if (params.netPayPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, cashKey),
        debitPaisa: 0,
        creditPaisa: params.netPayPaisa,
        description: `Net salaries paid (${params.runNumber})`,
      });
    }

    if (params.advanceRecoveryPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.SALARY_ADVANCES),
        debitPaisa: 0,
        creditPaisa: params.advanceRecoveryPaisa,
        description: `Salary advances recovered (${params.runNumber})`,
      });
    }

    if (params.otherDeductionsPaisa > 0) {
      lines.push({
        accountId: this.getRequiredAccountId(accounts, SystemAccountKey.PAYROLL_PAYABLE),
        debitPaisa: 0,
        creditPaisa: params.otherDeductionsPaisa,
        description: `Tax & payroll deductions (${params.runNumber})`,
      });
    }

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.paidAt,
      source: JournalEntrySource.PAYROLL,
      referenceType: 'PAYROLL_RUN',
      referenceId: params.payrollRunId,
      description: `Payroll Run ${params.runNumber}`,
      userId: params.userId,
      lines,
    });
  }

  async autoPostSalaryAdvanceInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      advanceId: string;
      advanceNumber: string;
      employeeName: string;
      moneyAccountType: MoneyAccountType;
      issuedAt: Date;
      amountPaisa: number;
      userId?: string | null;
    },
  ) {
    if (params.amountPaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );
    const cashKey = mapMoneyAccountTypeToSystemKey(params.moneyAccountType);

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.issuedAt,
      source: JournalEntrySource.SALARY_ADVANCE,
      referenceType: 'SALARY_ADVANCE',
      referenceId: params.advanceId,
      description: `Salary Advance ${params.advanceNumber} (${params.employeeName})`,
      userId: params.userId,
      lines: [
        {
          accountId: this.getRequiredAccountId(accounts, SystemAccountKey.SALARY_ADVANCES),
          debitPaisa: params.amountPaisa,
          creditPaisa: 0,
          description: `Advance to ${params.employeeName}`,
        },
        {
          accountId: this.getRequiredAccountId(accounts, cashKey),
          debitPaisa: 0,
          creditPaisa: params.amountPaisa,
          description: `Disbursed from ${cashKey}`,
        },
      ],
    });
  }

  async autoPostMoneyTransferInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      transferId: string;
      fromAccountType: MoneyAccountType;
      toAccountType: MoneyAccountType;
      fromAccountName: string;
      toAccountName: string;
      occurredAt: Date;
      amountPaisa: number;
      userId?: string | null;
    },
  ) {
    if (params.amountPaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );
    const fromKey = mapMoneyAccountTypeToSystemKey(params.fromAccountType);
    const toKey = mapMoneyAccountTypeToSystemKey(params.toAccountType);

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.occurredAt,
      source: JournalEntrySource.MONEY_TRANSFER,
      referenceType: 'TRANSFER',
      referenceId: params.transferId,
      description: `Transfer: ${params.fromAccountName} -> ${params.toAccountName}`,
      userId: params.userId,
      lines: [
        {
          accountId: this.getRequiredAccountId(accounts, toKey),
          debitPaisa: params.amountPaisa,
          creditPaisa: 0,
          description: `Inflow to ${params.toAccountName}`,
        },
        {
          accountId: this.getRequiredAccountId(accounts, fromKey),
          debitPaisa: 0,
          creditPaisa: params.amountPaisa,
          description: `Outflow from ${params.fromAccountName}`,
        },
      ],
    });
  }

  async autoPostMoneyAccountOpeningInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      accountId: string;
      accountName: string;
      accountType: MoneyAccountType;
      amountPaisa: number;
      userId?: string | null;
    },
  ) {
    if (params.amountPaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );
    const cashKey = mapMoneyAccountTypeToSystemKey(params.accountType);

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: new Date(),
      source: JournalEntrySource.ACCOUNT_TRANSACTION,
      referenceType: 'OPENING_BALANCE',
      referenceId: params.accountId,
      description: `Opening balance for ${params.accountName}`,
      userId: params.userId,
      lines: [
        {
          accountId: this.getRequiredAccountId(accounts, cashKey),
          debitPaisa: params.amountPaisa,
          creditPaisa: 0,
          description: `Opening ${params.accountName}`,
        },
        {
          accountId: this.getRequiredAccountId(accounts, SystemAccountKey.OPENING_BALANCE_EQUITY),
          debitPaisa: 0,
          creditPaisa: params.amountPaisa,
          description: `Opening equity offset`,
        },
      ],
    });
  }

  async autoPostManualAccountTxInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId?: string | null;
      accountTxId: string;
      accountName: string;
      accountType: MoneyAccountType;
      txType: string;
      isInflow: boolean;
      occurredAt: Date;
      amountPaisa: number;
      notes?: string | null;
      userId?: string | null;
    },
  ) {
    if (params.amountPaisa <= 0) return null;

    const accounts = await this.ensureDefaultChartOfAccountsInternal(
      tx,
      params.tenantId,
      params.userId,
    );
    const cashKey = mapMoneyAccountTypeToSystemKey(params.accountType);

    const offsetKey =
      params.txType === 'ADJUSTMENT'
        ? params.isInflow
          ? SystemAccountKey.OTHER_INCOME
          : SystemAccountKey.OPERATING_EXPENSE
        : SystemAccountKey.OWNERS_EQUITY;

    const cashId = this.getRequiredAccountId(accounts, cashKey);
    const offsetId = this.getRequiredAccountId(accounts, offsetKey);

    return this.postJournalEntryInternal(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId ?? null,
      entryDate: params.occurredAt,
      source: JournalEntrySource.ACCOUNT_TRANSACTION,
      referenceType: 'ACCOUNT_TRANSACTION',
      referenceId: params.accountTxId,
      description: params.notes || `${params.txType} (${params.accountName})`,
      userId: params.userId,
      lines: params.isInflow
        ? [
            { accountId: cashId, debitPaisa: params.amountPaisa, creditPaisa: 0 },
            { accountId: offsetId, debitPaisa: 0, creditPaisa: params.amountPaisa },
          ]
        : [
            { accountId: offsetId, debitPaisa: params.amountPaisa, creditPaisa: 0 },
            { accountId: cashId, debitPaisa: 0, creditPaisa: params.amountPaisa },
          ],
    });
  }

  // ================= 1. CHART OF ACCOUNTS CRUD =================

  async listChartOfAccounts(tenantId: string, query: ChartAccountQueryInput) {
    await this.prisma.$transaction((tx) =>
      this.ensureDefaultChartOfAccountsInternal(tx, tenantId, null),
    );

    const where: Prisma.ChartOfAccountWhereInput = {
      tenant_id: tenantId,
      ...(query.type ? { type: query.type } : {}),
      ...(query.isActive !== undefined ? { is_active: query.isActive } : {}),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [accounts, balances] = await Promise.all([
      this.prisma.chartOfAccount.findMany({
        where,
        include: {
          parent: { select: { id: true, code: true, name: true } },
        },
        orderBy: [{ code: 'asc' }],
      }),
      this.prisma.$queryRaw<
        Array<{ account_id: string; total_debit: string; total_credit: string }>
      >`
        SELECT
          jl.account_id,
          COALESCE(SUM(jl.debit_paisa), 0)::bigint AS total_debit,
          COALESCE(SUM(jl.credit_paisa), 0)::bigint AS total_credit
        FROM journal_lines jl
        INNER JOIN journal_entries je ON je.id = jl.journal_entry_id
        WHERE jl.tenant_id = ${tenantId}::uuid
          AND je.tenant_id = ${tenantId}::uuid
          AND je.status IN ('POSTED', 'REVERSED')
        GROUP BY jl.account_id
      `,
    ]);

    const balanceMap = new Map(
      balances.map((b) => [
        b.account_id,
        { debitPaisa: Number(b.total_debit), creditPaisa: Number(b.total_credit) },
      ]),
    );

    return accounts.map((acc) => {
      const sums = balanceMap.get(acc.id) ?? { debitPaisa: 0, creditPaisa: 0 };
      const netBalancePaisa =
        acc.normal_balance === NormalBalance.DEBIT
          ? sums.debitPaisa - sums.creditPaisa
          : sums.creditPaisa - sums.debitPaisa;
      return {
        ...acc,
        debitPaisa: sums.debitPaisa,
        creditPaisa: sums.creditPaisa,
        netBalancePaisa,
      };
    });
  }

  async createChartAccount(tenantId: string, userId: string, dto: CreateChartAccountInput) {
    await this.prisma.$transaction((tx) =>
      this.ensureDefaultChartOfAccountsInternal(tx, tenantId, userId),
    );

    const existing = await this.prisma.chartOfAccount.findFirst({
      where: { tenant_id: tenantId, code: dto.code },
    });
    if (existing) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Chart account code "${dto.code}" already exists`,
      });
    }

    if (dto.parentId) {
      const parent = await this.prisma.chartOfAccount.findFirst({
        where: { id: dto.parentId, tenant_id: tenantId },
        select: { id: true },
      });
      if (!parent) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Parent account not found for this tenant',
        });
      }
    }

    const normalBalance =
      (dto.normalBalance as NormalBalance | undefined) ??
      (getNormalBalanceForAccountType(dto.type) as NormalBalance);

    const created = await this.prisma.chartOfAccount.create({
      data: {
        tenant_id: tenantId,
        code: dto.code,
        name: dto.name,
        type: dto.type as ChartAccountType,
        normal_balance: normalBalance,
        parent_id: dto.parentId ?? null,
        description: dto.description ?? null,
        is_system: false,
        created_by: userId,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'CHART_ACCOUNT_CREATED',
        entity_type: 'ChartOfAccount',
        entity_id: created.id,
        new_values: { code: created.code, name: created.name, type: created.type },
      },
    });

    return created;
  }

  async updateChartAccount(
    tenantId: string,
    userId: string,
    accountId: string,
    dto: UpdateChartAccountInput,
  ) {
    const existing = await this.prisma.chartOfAccount.findFirst({
      where: { id: accountId, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Chart account not found',
      });
    }

    if (existing.is_system && dto.isActive === false) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'System chart accounts cannot be deactivated',
      });
    }

    if (dto.parentId) {
      if (dto.parentId === accountId) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Account cannot be its own parent',
        });
      }
      const parent = await this.prisma.chartOfAccount.findFirst({
        where: { id: dto.parentId, tenant_id: tenantId },
        select: { id: true },
      });
      if (!parent) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Parent account not found for this tenant',
        });
      }
    }

    const updated = await this.prisma.chartOfAccount.update({
      where: { id: accountId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.parentId !== undefined ? { parent_id: dto.parentId } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'CHART_ACCOUNT_UPDATED',
        entity_type: 'ChartOfAccount',
        entity_id: accountId,
        old_values: { name: existing.name, isActive: existing.is_active },
        new_values: { name: updated.name, isActive: updated.is_active },
      },
    });

    return updated;
  }

  // ================= 2. MANUAL JOURNAL VOUCHERS & APPROVAL =================

  async createManualJournalEntry(
    tenantId: string,
    userId: string,
    dto: CreateManualJournalInput,
  ) {
    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, tenant_id: tenantId },
        select: { id: true },
      });
      if (!branch) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Branch not found for this tenant',
        });
      }
    }

    const accountIds = [...new Set(dto.lines.map((l) => l.accountId))];
    const accounts = await this.prisma.chartOfAccount.findMany({
      where: { tenant_id: tenantId, id: { in: accountIds }, is_active: true },
      select: { id: true },
    });
    if (accounts.length !== accountIds.length) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'One or more chart accounts are invalid or inactive for this tenant',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const entry = await this.postJournalEntryInternal(tx, {
        tenantId,
        branchId: dto.branchId ?? null,
        entryDate: dto.entryDate ?? new Date(),
        source: JournalEntrySource.MANUAL,
        status: dto.submitForApproval
          ? JournalEntryStatus.PENDING_APPROVAL
          : JournalEntryStatus.DRAFT,
        referenceType: dto.referenceType ?? null,
        referenceId: dto.referenceId ?? null,
        description: dto.description,
        userId,
        lines: dto.lines,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'JOURNAL_VOUCHER_CREATED',
          entity_type: 'JournalEntry',
          entity_id: entry.id,
          new_values: {
            entryNumber: entry.entry_number,
            status: entry.status,
            totalDebitPaisa: Number(entry.total_debit_paisa),
          },
        },
      });

      return entry;
    });
  }

  async submitJournalEntry(tenantId: string, userId: string, entryId: string) {
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.journalEntry.findFirst({
        where: { id: entryId, tenant_id: tenantId },
      });
      if (!entry) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Journal entry not found',
        });
      }
      if (entry.status !== JournalEntryStatus.DRAFT) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Only DRAFT journal entries can be submitted (current: ${entry.status})`,
        });
      }

      await this.ensureAndAssertOpenPeriodInternal(tx, tenantId, entry.entry_date);

      return tx.journalEntry.update({
        where: { id: entryId },
        data: { status: JournalEntryStatus.PENDING_APPROVAL },
        include: {
          lines: {
            include: { account: { select: { id: true, code: true, name: true, type: true } } },
            orderBy: { line_order: 'asc' },
          },
        },
      });
    });
  }

  async approveJournalEntry(tenantId: string, userId: string, entryId: string) {
    return this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string; status: JournalEntryStatus }>>`
        SELECT id, status FROM journal_entries
        WHERE id = ${entryId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!locked) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Journal entry not found',
        });
      }

      if (locked.status !== JournalEntryStatus.PENDING_APPROVAL) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Only PENDING_APPROVAL vouchers can be approved (current: ${locked.status})`,
        });
      }

      const entry = await tx.journalEntry.findFirstOrThrow({
        where: { id: entryId, tenant_id: tenantId },
        include: { lines: true },
      });

      await this.ensureAndAssertOpenPeriodInternal(tx, tenantId, entry.entry_date);

      validateBalancedJournalLines(
        entry.lines.map((l) => ({
          debitPaisa: Number(l.debit_paisa),
          creditPaisa: Number(l.credit_paisa),
        })),
      );

      const now = new Date();
      const updated = await tx.journalEntry.update({
        where: { id: entryId },
        data: {
          status: JournalEntryStatus.POSTED,
          approved_by: userId,
          approved_at: now,
          posted_at: now,
        },
        include: {
          lines: {
            include: { account: { select: { id: true, code: true, name: true, type: true } } },
            orderBy: { line_order: 'asc' },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'JOURNAL_VOUCHER_APPROVED',
          entity_type: 'JournalEntry',
          entity_id: entryId,
          new_values: { entryNumber: updated.entry_number },
        },
      });

      return updated;
    });
  }

  async rejectJournalEntry(
    tenantId: string,
    userId: string,
    entryId: string,
    dto: RejectJournalInput,
  ) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, tenant_id: tenantId },
    });
    if (!entry) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Journal entry not found',
      });
    }
    if (entry.status !== JournalEntryStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Only PENDING_APPROVAL vouchers can be rejected (current: ${entry.status})`,
      });
    }

    const updated = await this.prisma.journalEntry.update({
      where: { id: entryId },
      data: {
        status: JournalEntryStatus.REJECTED,
        rejected_by: userId,
        rejected_at: new Date(),
        rejection_reason: dto.reason,
      },
      include: {
        lines: {
          include: { account: { select: { id: true, code: true, name: true, type: true } } },
          orderBy: { line_order: 'asc' },
        },
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'JOURNAL_VOUCHER_REJECTED',
        entity_type: 'JournalEntry',
        entity_id: entryId,
        new_values: { entryNumber: updated.entry_number, reason: dto.reason },
      },
    });

    return updated;
  }

  async reverseJournalEntry(
    tenantId: string,
    userId: string,
    entryId: string,
    dto: ReverseJournalInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string; status: JournalEntryStatus }>>`
        SELECT id, status FROM journal_entries
        WHERE id = ${entryId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!locked) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Journal entry not found',
        });
      }
      if (locked.status !== JournalEntryStatus.POSTED) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Only POSTED journal entries can be reversed (current: ${locked.status})`,
        });
      }

      const original = await tx.journalEntry.findFirstOrThrow({
        where: { id: entryId, tenant_id: tenantId },
        include: {
          lines: { orderBy: { line_order: 'asc' } },
          period: { select: { status: true } },
        },
      });

      const reversalDate = dto.reversalDate ?? new Date();

      const reversalEntry = await this.postJournalEntryInternal(tx, {
        tenantId,
        branchId: original.branch_id,
        entryDate: reversalDate,
        source: JournalEntrySource.REVERSAL,
        status: JournalEntryStatus.POSTED,
        referenceType: 'JOURNAL_REVERSAL',
        referenceId: original.id,
        reversedEntryId: original.id,
        isCompensating: true,
        description: `Reversal of ${original.entry_number}: ${dto.reason}`,
        userId,
        lines: original.lines.map((l) => ({
          accountId: l.account_id,
          branchId: l.branch_id,
          debitPaisa: Number(l.credit_paisa),
          creditPaisa: Number(l.debit_paisa),
          description: `Reversal: ${l.description ?? original.description}`,
        })),
      });

      await tx.journalEntry.update({
        where: { id: original.id },
        data: { status: JournalEntryStatus.REVERSED },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'JOURNAL_ENTRY_REVERSED',
          entity_type: 'JournalEntry',
          entity_id: original.id,
          new_values: {
            originalEntryNumber: original.entry_number,
            reversalEntryNumber: reversalEntry.entry_number,
            reason: dto.reason,
          },
        },
      });

      return reversalEntry;
    });
  }

  async listJournalEntries(tenantId: string, query: JournalEntryQueryInput) {
    const where: Prisma.JournalEntryWhereInput = {
      tenant_id: tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.source ? { source: query.source } : {}),
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.accountId
        ? { lines: { some: { account_id: query.accountId } } }
        : {}),
      ...(query.search
        ? {
            OR: [
              { entry_number: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.startDate || query.endDate
        ? {
            entry_date: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.journalEntry.count({ where }),
      this.prisma.journalEntry.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          period: { select: { id: true, name: true, status: true } },
          lines: {
            include: { account: { select: { id: true, code: true, name: true, type: true } } },
            orderBy: { line_order: 'asc' },
          },
        },
        orderBy: [{ entry_date: 'desc' }, { created_at: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getJournalEntryById(tenantId: string, entryId: string) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, tenant_id: tenantId },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        period: { select: { id: true, name: true, status: true } },
        lines: {
          include: { account: { select: { id: true, code: true, name: true, type: true } } },
          orderBy: { line_order: 'asc' },
        },
      },
    });
    if (!entry) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Journal entry not found',
      });
    }
    return entry;
  }

  // ================= 3. ACCOUNTING PERIODS =================

  async listAccountingPeriods(tenantId: string) {
    const periods = await this.prisma.accountingPeriod.findMany({
      where: { tenant_id: tenantId },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
      include: {
        _count: { select: { journal_entries: true } },
      },
    });

    return periods;
  }

  async closeAccountingPeriod(
    tenantId: string,
    userId: string,
    dto: CloseAccountingPeriodInput,
  ) {
    const periodName = `${dto.year}-${String(dto.month).padStart(2, '0')}`;
    const startDate = new Date(Date.UTC(dto.year, dto.month - 1, 1, 0, 0, 0, 0));
    const endDate = new Date(Date.UTC(dto.year, dto.month, 0, 23, 59, 59, 999));

    return this.prisma.$transaction(async (tx) => {
      const newId = crypto.randomUUID();
      await tx.$executeRaw`
        INSERT INTO accounting_periods (
          id, tenant_id, year, month, name, start_date, end_date, status, created_at, updated_at
        ) VALUES (
          ${newId}::uuid,
          ${tenantId}::uuid,
          ${dto.year},
          ${dto.month},
          ${periodName},
          ${startDate},
          ${endDate},
          'OPEN'::"AccountingPeriodStatus",
          NOW(),
          NOW()
        )
        ON CONFLICT (tenant_id, year, month) DO NOTHING
      `;

      const [locked] = await tx.$queryRaw<
        Array<{ id: string; status: AccountingPeriodStatus }>
      >`
        SELECT id, status FROM accounting_periods
        WHERE tenant_id = ${tenantId}::uuid AND year = ${dto.year} AND month = ${dto.month}
        FOR UPDATE
      `;

      if (locked.status === AccountingPeriodStatus.CLOSED) {
        throw new BadRequestException({
          code: ApiErrorCode.ACCOUNTING_PERIOD_CLOSED,
          message: `Accounting period ${periodName} is already closed`,
        });
      }

      const pendingCount = await tx.journalEntry.count({
        where: {
          tenant_id: tenantId,
          period_id: locked.id,
          status: JournalEntryStatus.PENDING_APPROVAL,
        },
      });
      if (pendingCount > 0) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot close period ${periodName} with ${pendingCount} pending approval journal voucher(s)`,
        });
      }

      const closed = await tx.accountingPeriod.update({
        where: { id: locked.id },
        data: {
          status: AccountingPeriodStatus.CLOSED,
          closed_by: userId,
          closed_at: new Date(),
          notes: dto.notes ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'ACCOUNTING_PERIOD_CLOSED',
          entity_type: 'AccountingPeriod',
          entity_id: closed.id,
          new_values: { period: periodName, notes: dto.notes ?? null },
        },
      });

      return closed;
    });
  }
}
