import {
  Injectable,
  Inject,
  Optional,
  NotFoundException,
  BadRequestException,
  ConflictException,
  OnModuleInit,
} from '@nestjs/common';
import crypto from 'node:crypto';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  ExpenseStatus,
  MoneyAccountType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AccountingService } from '../accounting/accounting.service.js';
import { ApprovalsCoreService } from '../approvals/approvals-core.service.js';
import {
  ApiErrorCode,
  ApprovalActionType,
  computeSimplePnl,
  mapPaymentMethodToAccountType,
} from '@dokandesk/shared';
import type {
  CreateMoneyAccountInput,
  UpdateMoneyAccountInput,
  MoneyAccountQueryInput,
  CreateAccountTransactionInput,
  AccountTransactionQueryInput,
  TransferMoneyAccountsInput,
  CreateExpenseCategoryInput,
  UpdateExpenseCategoryInput,
  ExpenseCategoryQueryInput,
  CreateExpenseInput,
  VoidExpenseInput,
  ExpenseQueryInput,
  UploadExpenseAttachmentInput,
  CashBookQueryInput,
  DayBookQueryInput,
  PnlQueryInput,
} from './dto/accounts.dto.js';
import { ExpenseAttachmentService } from './services/expense-attachment.service.js';

export interface AppendAccountTransactionParams {
  tenantId: string;
  accountId: string;
  branchId?: string | null;
  type: AccountTransactionType;
  direction: AccountTransactionDirection;
  amountPaisa: number;
  referenceType?: string | null;
  referenceId?: string | null;
  parentEntryId?: string | null;
  notes?: string | null;
  occurredAt?: Date;
  userId?: string | null;
  disallowNegative?: boolean;
}

export interface RecordMethodTransactionParams {
  tenantId: string;
  branchId?: string | null;
  paymentMethod: string;
  type: AccountTransactionType;
  direction: AccountTransactionDirection;
  amountPaisa: number;
  referenceType?: string | null;
  referenceId?: string | null;
  notes?: string | null;
  occurredAt?: Date;
  userId?: string | null;
}

const DEFAULT_ACCOUNTS: ReadonlyArray<{
  name: string;
  type: MoneyAccountType;
  provider: string;
}> = [
  { name: 'Cash in Hand', type: MoneyAccountType.CASH, provider: 'Cash' },
  { name: 'Bank Account', type: MoneyAccountType.BANK, provider: 'Bank' },
  { name: 'Mobile Money (bKash)', type: MoneyAccountType.MOBILE_MONEY, provider: 'bKash' },
];

@Injectable()
export class AccountsService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ExpenseAttachmentService)
    private readonly attachmentService: ExpenseAttachmentService,
    @Inject(AccountingService) private readonly accountingService: AccountingService,
    @Optional() @Inject(ApprovalsCoreService) private readonly approvalsCore?: ApprovalsCoreService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Ensure append-only DB trigger on account_transactions (Invariant 7 / ADR 004)
    try {
      await this.prisma.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION prevent_account_transactions_mutation()
        RETURNS TRIGGER AS $$
        BEGIN
          RAISE EXCEPTION 'account_transactions is append-only: updates and deletes are forbidden';
        END;
        $$ LANGUAGE plpgsql;
      `);
      await this.prisma.$executeRawUnsafe(`
        DROP TRIGGER IF EXISTS trg_account_transactions_append_only ON account_transactions;
      `);
      await this.prisma.$executeRawUnsafe(`
        CREATE TRIGGER trg_account_transactions_append_only
        BEFORE UPDATE OR DELETE ON account_transactions
        FOR EACH ROW
        EXECUTE FUNCTION prevent_account_transactions_mutation();
      `);
    } catch {
      // Non-blocking for environments that manage DB triggers externally
    }
  }

  // ================= INTERNAL LEDGER HELPERS =================

  /**
   * Lazily provisions default Cash, Bank, and Mobile Money accounts for a tenant
   * using conflict-safe INSERT ... ON CONFLICT DO NOTHING.
   */
  async ensureDefaultMoneyAccountsInternal(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId?: string | null,
  ): Promise<void> {
    const now = new Date();
    for (const def of DEFAULT_ACCOUNTS) {
      const id = crypto.randomUUID();
      await tx.$executeRaw`
        INSERT INTO money_accounts (
          id, tenant_id, name, type, provider,
          opening_balance_paisa, current_balance_paisa,
          is_default, is_active, created_by, created_at, updated_at
        ) VALUES (
          ${id}::uuid,
          ${tenantId}::uuid,
          ${def.name},
          ${def.type}::"MoneyAccountType",
          ${def.provider},
          0,
          0,
          true,
          true,
          ${userId ?? null}::uuid,
          ${now},
          ${now}
        )
        ON CONFLICT (tenant_id, name) DO NOTHING
      `;
    }
  }

  /**
   * Appends a strictly immutable transaction to `account_transactions` and atomically updates
   * `money_accounts.current_balance_paisa` under a `FOR UPDATE` row lock.
   */
  async appendTransactionInternal(
    tx: Prisma.TransactionClient,
    params: AppendAccountTransactionParams,
  ) {
    if (!Number.isInteger(params.amountPaisa) || params.amountPaisa <= 0) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Transaction amount must be a positive integer in paisa',
      });
    }

    const [accountRow] = await tx.$queryRaw<
      Array<{ id: string; current_balance_paisa: string; is_active: boolean }>
    >`
      SELECT id, current_balance_paisa, is_active
      FROM money_accounts
      WHERE id = ${params.accountId}::uuid AND tenant_id = ${params.tenantId}::uuid
      FOR UPDATE
    `;

    if (!accountRow) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Money account not found for this tenant',
      });
    }

    const amount = BigInt(params.amountPaisa);
    const signedAmount =
      params.direction === AccountTransactionDirection.INFLOW ? amount : -amount;
    const currentBalance = BigInt(accountRow.current_balance_paisa);
    const balanceAfter = currentBalance + signedAmount;

    if (params.disallowNegative && balanceAfter < 0n) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Insufficient balance in money account',
      });
    }

    const entry = await tx.accountTransaction.create({
      data: {
        tenant_id: params.tenantId,
        account_id: params.accountId,
        branch_id: params.branchId ?? null,
        type: params.type,
        direction: params.direction,
        amount_paisa: amount,
        signed_amount_paisa: signedAmount,
        balance_after_paisa: balanceAfter,
        reference_type: params.referenceType ?? null,
        reference_id: params.referenceId ?? null,
        parent_entry_id: params.parentEntryId ?? null,
        notes: params.notes ?? null,
        occurred_at: params.occurredAt ?? new Date(),
        created_by: params.userId ?? null,
      },
    });

    await tx.moneyAccount.update({
      where: { id: params.accountId },
      data: { current_balance_paisa: balanceAfter },
    });

    return entry;
  }

  /**
   * Records an operational payment transaction (POS sale receipt, refund, customer collection,
   * supplier payment) against the tenant's default account for the mapped payment method.
   */
  async recordByPaymentMethodInternal(
    tx: Prisma.TransactionClient,
    params: RecordMethodTransactionParams,
  ) {
    if (!Number.isInteger(params.amountPaisa) || params.amountPaisa <= 0) {
      return null;
    }

    const accountType = mapPaymentMethodToAccountType(params.paymentMethod);

    let account = await tx.moneyAccount.findFirst({
      where: {
        tenant_id: params.tenantId,
        type: accountType,
        is_active: true,
      },
      orderBy: [{ is_default: 'desc' }, { created_at: 'asc' }],
      select: { id: true },
    });

    if (!account) {
      await this.ensureDefaultMoneyAccountsInternal(tx, params.tenantId, params.userId);
      account = await tx.moneyAccount.findFirst({
        where: {
          tenant_id: params.tenantId,
          type: accountType,
          is_active: true,
        },
        orderBy: [{ is_default: 'desc' }, { created_at: 'asc' }],
        select: { id: true },
      });
    }

    if (!account) {
      return null;
    }

    return await this.appendTransactionInternal(tx, {
      tenantId: params.tenantId,
      accountId: account.id,
      branchId: params.branchId ?? null,
      type: params.type,
      direction: params.direction,
      amountPaisa: params.amountPaisa,
      referenceType: params.referenceType ?? null,
      referenceId: params.referenceId ?? null,
      notes: params.notes ?? null,
      occurredAt: params.occurredAt ?? new Date(),
      userId: params.userId ?? null,
      disallowNegative: false,
    });
  }

  // ================= 1. MONEY ACCOUNTS =================

  async createMoneyAccount(tenantId: string, userId: string, dto: CreateMoneyAccountInput) {
    const existing = await this.prisma.moneyAccount.findFirst({
      where: { tenant_id: tenantId, name: dto.name },
    });
    if (existing) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Money account "${dto.name}" already exists`,
      });
    }

    if (dto.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, dto.branchId);
    }

    const openingBalance = BigInt(dto.openingBalancePaisa ?? 0);

    return await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.moneyAccount.updateMany({
          where: { tenant_id: tenantId, type: dto.type, is_default: true },
          data: { is_default: false },
        });
      }

      const account = await tx.moneyAccount.create({
        data: {
          tenant_id: tenantId,
          branch_id: dto.branchId ?? null,
          name: dto.name,
          type: dto.type,
          provider: dto.provider ?? null,
          account_number: dto.accountNumber ?? null,
          opening_balance_paisa: openingBalance,
          current_balance_paisa: openingBalance,
          is_default: dto.isDefault ?? false,
          created_by: userId,
        },
      });

      if (openingBalance > 0n) {
        await tx.accountTransaction.create({
          data: {
            tenant_id: tenantId,
            account_id: account.id,
            branch_id: dto.branchId ?? null,
            type: AccountTransactionType.OPENING,
            direction: AccountTransactionDirection.INFLOW,
            amount_paisa: openingBalance,
            signed_amount_paisa: openingBalance,
            balance_after_paisa: openingBalance,
            reference_type: 'OPENING_BALANCE',
            reference_id: account.id,
            notes: `Opening balance for ${dto.name}`,
            created_by: userId,
          },
        });

        await this.accountingService.autoPostMoneyAccountOpeningInternal(tx, {
          tenantId,
          branchId: dto.branchId ?? null,
          accountId: account.id,
          accountName: account.name,
          accountType: account.type,
          amountPaisa: Number(openingBalance),
          userId,
        });
      }

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'MONEY_ACCOUNT_CREATED',
          entity_type: 'MoneyAccount',
          entity_id: account.id,
          new_values: {
            name: account.name,
            type: account.type,
            openingBalancePaisa: Number(openingBalance),
          },
        },
      });

      return account;
    });
  }

  async listMoneyAccounts(tenantId: string, query: MoneyAccountQueryInput) {
    // Ensure default accounts exist so Cash/Bank/bKash are immediately available
    const count = await this.prisma.moneyAccount.count({ where: { tenant_id: tenantId } });
    if (count === 0) {
      await this.prisma.$transaction((tx) =>
        this.ensureDefaultMoneyAccountsInternal(tx, tenantId, null),
      );
    }

    const where: Prisma.MoneyAccountWhereInput = {
      tenant_id: tenantId,
      ...(query.type ? { type: query.type } : {}),
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.isActive !== undefined ? { is_active: query.isActive } : {}),
    };

    const accounts = await this.prisma.moneyAccount.findMany({
      where,
      include: { branch: { select: { id: true, name: true, code: true } } },
      orderBy: [{ type: 'asc' }, { is_default: 'desc' }, { name: 'asc' }],
    });

    let cashTotalPaisa = 0;
    let bankTotalPaisa = 0;
    let mobileMoneyTotalPaisa = 0;

    for (const acc of accounts) {
      if (!acc.is_active) continue;
      const bal = Number(acc.current_balance_paisa);
      if (acc.type === MoneyAccountType.CASH) cashTotalPaisa += bal;
      else if (acc.type === MoneyAccountType.BANK) bankTotalPaisa += bal;
      else if (acc.type === MoneyAccountType.MOBILE_MONEY) mobileMoneyTotalPaisa += bal;
    }

    return {
      accounts,
      summary: {
        cashTotalPaisa,
        bankTotalPaisa,
        mobileMoneyTotalPaisa,
        totalBalancePaisa: cashTotalPaisa + bankTotalPaisa + mobileMoneyTotalPaisa,
      },
    };
  }

  async getMoneyAccountById(tenantId: string, accountId: string) {
    const account = await this.prisma.moneyAccount.findFirst({
      where: { id: accountId, tenant_id: tenantId },
      include: { branch: { select: { id: true, name: true, code: true } } },
    });

    if (!account) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Money account not found',
      });
    }

    return account;
  }

  async updateMoneyAccount(
    tenantId: string,
    userId: string,
    accountId: string,
    dto: UpdateMoneyAccountInput,
  ) {
    const existing = await this.getMoneyAccountById(tenantId, accountId);

    if (dto.name && dto.name !== existing.name) {
      const duplicate = await this.prisma.moneyAccount.findFirst({
        where: { tenant_id: tenantId, name: dto.name, id: { not: accountId } },
      });
      if (duplicate) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Money account "${dto.name}" already exists`,
        });
      }
    }

    if (dto.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, dto.branchId);
    }

    return await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.moneyAccount.updateMany({
          where: { tenant_id: tenantId, type: existing.type, is_default: true },
          data: { is_default: false },
        });
      }

      const updated = await tx.moneyAccount.update({
        where: { id: accountId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.branchId !== undefined ? { branch_id: dto.branchId } : {}),
          ...(dto.provider !== undefined ? { provider: dto.provider } : {}),
          ...(dto.accountNumber !== undefined ? { account_number: dto.accountNumber } : {}),
          ...(dto.isDefault !== undefined ? { is_default: dto.isDefault } : {}),
          ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'MONEY_ACCOUNT_UPDATED',
          entity_type: 'MoneyAccount',
          entity_id: accountId,
          old_values: { name: existing.name, isActive: existing.is_active },
          new_values: { name: updated.name, isActive: updated.is_active },
        },
      });

      return updated;
    });
  }

  async listAccountTransactions(
    tenantId: string,
    accountId: string,
    query: AccountTransactionQueryInput,
  ) {
    await this.getMoneyAccountById(tenantId, accountId);

    const where: Prisma.AccountTransactionWhereInput = {
      tenant_id: tenantId,
      account_id: accountId,
      ...(query.type ? { type: query.type } : {}),
      ...(query.direction ? { direction: query.direction } : {}),
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.startDate || query.endDate
        ? {
            occurred_at: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.accountTransaction.count({ where }),
      this.prisma.accountTransaction.findMany({
        where,
        orderBy: [{ occurred_at: 'desc' }, { created_at: 'desc' }],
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
      },
    };
  }

  async recordManualTransaction(
    tenantId: string,
    userId: string,
    accountId: string,
    dto: CreateAccountTransactionInput,
  ) {
    const account = await this.getMoneyAccountById(tenantId, accountId);
    if (!account.is_active) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Cannot post transactions to an inactive money account',
      });
    }

    if (dto.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, dto.branchId);
    }

    let direction: AccountTransactionDirection;
    if (dto.type === AccountTransactionType.DEPOSIT) {
      direction = AccountTransactionDirection.INFLOW;
    } else if (dto.type === AccountTransactionType.WITHDRAWAL) {
      direction = AccountTransactionDirection.OUTFLOW;
    } else {
      if (!dto.direction) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Adjustment transactions require explicit direction (INFLOW or OUTFLOW)',
        });
      }
      direction = dto.direction;
    }

    const disallowNegative = dto.type === AccountTransactionType.WITHDRAWAL;

    return await this.prisma.$transaction(async (tx) => {
      const occurredAt = dto.occurredAt ?? new Date();
      const entry = await this.appendTransactionInternal(tx, {
        tenantId,
        accountId,
        branchId: dto.branchId ?? account.branch_id ?? null,
        type: dto.type,
        direction,
        amountPaisa: dto.amountPaisa,
        referenceType: dto.referenceType ?? 'MANUAL',
        referenceId: dto.referenceId ?? null,
        parentEntryId: dto.parentEntryId ?? null,
        notes: dto.notes ?? null,
        occurredAt,
        userId,
        disallowNegative,
      });

      await this.accountingService.autoPostManualAccountTxInternal(tx, {
        tenantId,
        branchId: dto.branchId ?? account.branch_id ?? null,
        accountTxId: entry.id,
        accountName: account.name,
        accountType: account.type,
        txType: dto.type,
        isInflow: direction === AccountTransactionDirection.INFLOW,
        occurredAt,
        amountPaisa: dto.amountPaisa,
        notes: dto.notes ?? null,
        userId,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'ACCOUNT_TRANSACTION_POSTED',
          entity_type: 'AccountTransaction',
          entity_id: entry.id,
          new_values: {
            accountId,
            type: dto.type,
            direction,
            amountPaisa: dto.amountPaisa,
          },
        },
      });

      return entry;
    });
  }

  async transferBetweenAccounts(
    tenantId: string,
    userId: string,
    dto: TransferMoneyAccountsInput,
  ) {
    if (dto.fromAccountId === dto.toAccountId) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Source and destination accounts must be different',
      });
    }

    if (dto.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, dto.branchId);
    }

    const transferId = crypto.randomUUID();
    const occurredAt = dto.occurredAt ?? new Date();

    return await this.prisma.$transaction(async (tx) => {
      // Lock both accounts in deterministic UUID order to eliminate deadlocks
      const orderedIds = [dto.fromAccountId, dto.toAccountId].sort();
      const lockedRows = await tx.$queryRaw<
        Array<{
          id: string;
          name: string;
          type: MoneyAccountType;
          current_balance_paisa: string;
          is_active: boolean;
        }>
      >`
        SELECT id, name, type, current_balance_paisa, is_active
        FROM money_accounts
        WHERE tenant_id = ${tenantId}::uuid
          AND id IN (${orderedIds[0]}::uuid, ${orderedIds[1]}::uuid)
        ORDER BY id ASC
        FOR UPDATE
      `;

      const fromAcc = lockedRows.find((r) => r.id === dto.fromAccountId);
      const toAcc = lockedRows.find((r) => r.id === dto.toAccountId);

      if (!fromAcc || !toAcc) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'One or both money accounts were not found for this tenant',
        });
      }

      if (!fromAcc.is_active || !toAcc.is_active) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Both money accounts must be active for transfers',
        });
      }

      const amount = BigInt(dto.amountPaisa);
      const fromBal = BigInt(fromAcc.current_balance_paisa);
      if (fromBal < amount) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Insufficient balance in "${fromAcc.name}"`,
        });
      }

      const newFromBal = fromBal - amount;
      const newToBal = BigInt(toAcc.current_balance_paisa) + amount;

      const outTx = await tx.accountTransaction.create({
        data: {
          tenant_id: tenantId,
          account_id: dto.fromAccountId,
          branch_id: dto.branchId ?? null,
          type: AccountTransactionType.TRANSFER_OUT,
          direction: AccountTransactionDirection.OUTFLOW,
          amount_paisa: amount,
          signed_amount_paisa: -amount,
          balance_after_paisa: newFromBal,
          reference_type: 'TRANSFER',
          reference_id: transferId,
          notes: dto.notes ?? `Transfer to ${toAcc.name}`,
          occurred_at: occurredAt,
          created_by: userId,
        },
      });

      const inTx = await tx.accountTransaction.create({
        data: {
          tenant_id: tenantId,
          account_id: dto.toAccountId,
          branch_id: dto.branchId ?? null,
          type: AccountTransactionType.TRANSFER_IN,
          direction: AccountTransactionDirection.INFLOW,
          amount_paisa: amount,
          signed_amount_paisa: amount,
          balance_after_paisa: newToBal,
          reference_type: 'TRANSFER',
          reference_id: transferId,
          parent_entry_id: outTx.id,
          notes: dto.notes ?? `Transfer from ${fromAcc.name}`,
          occurred_at: occurredAt,
          created_by: userId,
        },
      });

      await tx.moneyAccount.update({
        where: { id: dto.fromAccountId },
        data: { current_balance_paisa: newFromBal },
      });

      await tx.moneyAccount.update({
        where: { id: dto.toAccountId },
        data: { current_balance_paisa: newToBal },
      });

      await this.accountingService.autoPostMoneyTransferInternal(tx, {
        tenantId,
        branchId: dto.branchId ?? null,
        transferId,
        fromAccountType: fromAcc.type,
        toAccountType: toAcc.type,
        fromAccountName: fromAcc.name,
        toAccountName: toAcc.name,
        occurredAt,
        amountPaisa: dto.amountPaisa,
        userId,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'MONEY_ACCOUNT_TRANSFER',
          entity_type: 'MoneyAccount',
          entity_id: transferId,
          new_values: {
            fromAccountId: dto.fromAccountId,
            toAccountId: dto.toAccountId,
            amountPaisa: dto.amountPaisa,
          },
        },
      });

      return {
        transferId,
        outTransaction: outTx,
        inTransaction: inTx,
      };
    });
  }

  // ================= 2. EXPENSE CATEGORIES =================

  async createExpenseCategory(
    tenantId: string,
    userId: string,
    dto: CreateExpenseCategoryInput,
  ) {
    const existing = await this.prisma.expenseCategory.findFirst({
      where: { tenant_id: tenantId, name: dto.name },
    });
    if (existing) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Expense category "${dto.name}" already exists`,
      });
    }

    const category = await this.prisma.expenseCategory.create({
      data: {
        tenant_id: tenantId,
        name: dto.name,
        description: dto.description ?? null,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'EXPENSE_CATEGORY_CREATED',
        entity_type: 'ExpenseCategory',
        entity_id: category.id,
        new_values: { name: category.name },
      },
    });

    return category;
  }

  async listExpenseCategories(tenantId: string, query: ExpenseCategoryQueryInput) {
    const where: Prisma.ExpenseCategoryWhereInput = {
      tenant_id: tenantId,
      ...(query.isActive !== undefined ? { is_active: query.isActive } : {}),
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    };

    return await this.prisma.expenseCategory.findMany({
      where,
      include: { _count: { select: { expenses: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async updateExpenseCategory(
    tenantId: string,
    userId: string,
    categoryId: string,
    dto: UpdateExpenseCategoryInput,
  ) {
    const existing = await this.prisma.expenseCategory.findFirst({
      where: { id: categoryId, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Expense category not found',
      });
    }

    if (dto.name && dto.name !== existing.name) {
      const duplicate = await this.prisma.expenseCategory.findFirst({
        where: { tenant_id: tenantId, name: dto.name, id: { not: categoryId } },
      });
      if (duplicate) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Expense category "${dto.name}" already exists`,
        });
      }
    }

    const updated = await this.prisma.expenseCategory.update({
      where: { id: categoryId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'EXPENSE_CATEGORY_UPDATED',
        entity_type: 'ExpenseCategory',
        entity_id: categoryId,
        old_values: { name: existing.name, isActive: existing.is_active },
        new_values: { name: updated.name, isActive: updated.is_active },
      },
    });

    return updated;
  }

  async deleteExpenseCategory(tenantId: string, categoryId: string) {
    const existing = await this.prisma.expenseCategory.findFirst({
      where: { id: categoryId, tenant_id: tenantId },
      include: { _count: { select: { expenses: true } } },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Expense category not found',
      });
    }

    if (existing._count.expenses > 0) {
      return await this.prisma.expenseCategory.update({
        where: { id: categoryId },
        data: { is_active: false },
      });
    }

    await this.prisma.expenseCategory.delete({ where: { id: categoryId } });
    return { deleted: true, id: categoryId };
  }

  // ================= 3. EXPENSES & ATTACHMENTS =================

  async executeApprovedExpenseInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    requestedBy: string,
    dto: CreateExpenseInput,
  ) {
    const [category, account] = await Promise.all([
      tx.expenseCategory.findFirst({
        where: { id: dto.categoryId, tenant_id: tenantId, is_active: true },
      }),
      tx.moneyAccount.findFirst({
        where: { id: dto.moneyAccountId, tenant_id: tenantId, is_active: true },
      }),
    ]);

    if (!category) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Active expense category not found for this tenant',
      });
    }
    if (!account) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Active money account not found for this tenant',
      });
    }

    return this.createExpenseInternalInTx(tx, tenantId, requestedBy, dto, category, account);
  }

  private async createExpenseInternalInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId: string,
    dto: CreateExpenseInput,
    category: { id: string; name: string },
    account: { id: string; name: string; branch_id: string | null; type: MoneyAccountType },
  ) {
    const expenseNumber =
      dto.expenseNumber?.trim() ||
      `EXP-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const expenseDate = dto.expenseDate ? new Date(dto.expenseDate) : new Date();

    const expense = await tx.expense.create({
      data: {
        tenant_id: tenantId,
        branch_id: dto.branchId ?? account.branch_id ?? null,
        category_id: dto.categoryId,
        money_account_id: dto.moneyAccountId,
        expense_number: expenseNumber,
        title: dto.title,
        amount_paisa: BigInt(dto.amountPaisa),
        expense_date: expenseDate,
        vendor_name: dto.vendorName ?? null,
        reference_number: dto.referenceNumber ?? null,
        notes: dto.notes ?? null,
        status: ExpenseStatus.POSTED,
        created_by: userId,
      },
      include: {
        category: { select: { id: true, name: true } },
        money_account: { select: { id: true, name: true, type: true } },
        branch: { select: { id: true, name: true, code: true } },
        attachments: true,
      },
    });

    await this.appendTransactionInternal(tx, {
      tenantId,
      accountId: dto.moneyAccountId,
      branchId: expense.branch_id,
      type: AccountTransactionType.EXPENSE,
      direction: AccountTransactionDirection.OUTFLOW,
      amountPaisa: dto.amountPaisa,
      referenceType: 'EXPENSE',
      referenceId: expense.id,
      notes: `${category.name}: ${dto.title}`,
      occurredAt: expenseDate,
      userId,
      disallowNegative: false,
    });

    await this.accountingService.autoPostExpenseInternal(tx, {
      tenantId,
      branchId: expense.branch_id,
      expenseId: expense.id,
      expenseNumber,
      title: dto.title,
      moneyAccountType: account.type,
      expenseDate,
      amountPaisa: dto.amountPaisa,
      userId,
    });

    await tx.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'EXPENSE_CREATED',
        entity_type: 'Expense',
        entity_id: expense.id,
        new_values: {
          expenseNumber,
          title: dto.title,
          amountPaisa: dto.amountPaisa,
          categoryId: dto.categoryId,
          moneyAccountId: dto.moneyAccountId,
        },
      },
    });

    return expense;
  }

  async createExpense(tenantId: string, userId: string, dto: CreateExpenseInput) {
    const [category, account] = await Promise.all([
      this.prisma.expenseCategory.findFirst({
        where: { id: dto.categoryId, tenant_id: tenantId, is_active: true },
      }),
      this.prisma.moneyAccount.findFirst({
        where: { id: dto.moneyAccountId, tenant_id: tenantId, is_active: true },
      }),
    ]);

    if (!category) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Active expense category not found for this tenant',
      });
    }

    if (!account) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Active money account not found for this tenant',
      });
    }

    if (dto.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, dto.branchId);
    }

    if (this.approvalsCore) {
      const rule = await this.approvalsCore.findMatchingRule(
        tenantId,
        ApprovalActionType.EXPENSE,
        dto.amountPaisa,
      );
      if (rule) {
        const approvalRequest = await this.approvalsCore.createPendingRequest({
          tenantId,
          rule,
          branchId: dto.branchId ?? account.branch_id ?? null,
          actionType: ApprovalActionType.EXPENSE,
          entityType: 'Expense',
          title: `Expense: ${dto.title} (${(dto.amountPaisa / 100).toFixed(2)})`,
          reason: dto.notes ?? `${category.name} expense`,
          metricValue: dto.amountPaisa,
          payload: { dto },
          beforeSnapshot: {
            categoryName: category.name,
            accountName: account.name,
            accountBalancePaisa: Number(account.current_balance_paisa),
          },
          requestedBy: userId,
        });

        return {
          requiresApproval: true,
          status: 'PENDING_APPROVAL',
          approvalRequest,
        };
      }
    }

    return await this.prisma.$transaction((tx) =>
      this.createExpenseInternalInTx(tx, tenantId, userId, dto, category, account),
    );
  }

  async listExpenses(tenantId: string, query: ExpenseQueryInput) {
    const where: Prisma.ExpenseWhereInput = {
      tenant_id: tenantId,
      ...(query.categoryId ? { category_id: query.categoryId } : {}),
      ...(query.moneyAccountId ? { money_account_id: query.moneyAccountId } : {}),
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { expense_number: { contains: query.search, mode: 'insensitive' } },
              { vendor_name: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.startDate || query.endDate
        ? {
            expense_date: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const [total, items, postedAggregate] = await Promise.all([
      this.prisma.expense.count({ where }),
      this.prisma.expense.findMany({
        where,
        include: {
          category: { select: { id: true, name: true } },
          money_account: { select: { id: true, name: true, type: true } },
          branch: { select: { id: true, name: true, code: true } },
          attachments: true,
        },
        orderBy: [{ expense_date: 'desc' }, { created_at: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.expense.aggregate({
        where: { ...where, status: ExpenseStatus.POSTED },
        _sum: { amount_paisa: true },
      }),
    ]);

    return {
      data: items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        postedTotalPaisa: Number(postedAggregate._sum.amount_paisa ?? 0n),
      },
    };
  }

  async getExpenseById(tenantId: string, expenseId: string) {
    const expense = await this.prisma.expense.findFirst({
      where: { id: expenseId, tenant_id: tenantId },
      include: {
        category: { select: { id: true, name: true } },
        money_account: { select: { id: true, name: true, type: true } },
        branch: { select: { id: true, name: true, code: true } },
        attachments: { orderBy: { created_at: 'desc' } },
      },
    });

    if (!expense) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Expense not found',
      });
    }

    return expense;
  }

  async voidExpense(
    tenantId: string,
    userId: string,
    expenseId: string,
    dto: VoidExpenseInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const expense = await tx.expense.findFirst({
        where: { id: expenseId, tenant_id: tenantId },
        include: { money_account: { select: { type: true } } },
      });

      if (!expense) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Expense not found',
        });
      }

      if (expense.status === ExpenseStatus.VOIDED) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Expense is already voided',
        });
      }

      const updated = await tx.expense.update({
        where: { id: expenseId },
        data: {
          status: ExpenseStatus.VOIDED,
          voided_at: new Date(),
          voided_by: userId,
          void_reason: dto.reason,
        },
        include: {
          category: { select: { id: true, name: true } },
          money_account: { select: { id: true, name: true, type: true } },
          branch: { select: { id: true, name: true, code: true } },
          attachments: true,
        },
      });

      const originalTx = await tx.accountTransaction.findFirst({
        where: {
          tenant_id: tenantId,
          reference_type: 'EXPENSE',
          reference_id: expenseId,
        },
        select: { id: true },
      });

      await this.appendTransactionInternal(tx, {
        tenantId,
        accountId: expense.money_account_id,
        branchId: expense.branch_id,
        type: AccountTransactionType.EXPENSE_REVERSAL,
        direction: AccountTransactionDirection.INFLOW,
        amountPaisa: Number(expense.amount_paisa),
        referenceType: 'EXPENSE_VOID',
        referenceId: expense.id,
        parentEntryId: originalTx?.id ?? null,
        notes: `Void expense ${expense.expense_number}: ${dto.reason}`,
        userId,
        disallowNegative: false,
      });

      await this.accountingService.autoPostExpenseVoidInternal(tx, {
        tenantId,
        branchId: expense.branch_id,
        expenseId: expense.id,
        expenseNumber: expense.expense_number,
        reason: dto.reason,
        moneyAccountType: expense.money_account.type,
        voidDate: new Date(),
        amountPaisa: Number(expense.amount_paisa),
        userId,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'EXPENSE_VOIDED',
          entity_type: 'Expense',
          entity_id: expense.id,
          new_values: { reason: dto.reason, amountPaisa: Number(expense.amount_paisa) },
        },
      });

      return updated;
    });
  }

  async addExpenseAttachment(
    tenantId: string,
    userId: string,
    expenseId: string,
    dto: UploadExpenseAttachmentInput,
  ) {
    await this.getExpenseById(tenantId, expenseId);

    const saved = await this.attachmentService.saveAttachment(tenantId, expenseId, dto);

    const attachment = await this.prisma.expenseAttachment.create({
      data: {
        tenant_id: tenantId,
        expense_id: expenseId,
        filename: saved.filename,
        original_name: saved.originalName,
        mime_type: saved.mimeType,
        size_bytes: saved.sizeBytes,
        storage_path: saved.storagePath,
        url: saved.url,
        created_by: userId,
      },
    });

    return attachment;
  }

  async getExpenseAttachmentFile(tenantId: string, expenseId: string, attachmentId: string) {
    const attachment = await this.prisma.expenseAttachment.findFirst({
      where: { id: attachmentId, expense_id: expenseId, tenant_id: tenantId },
    });

    if (!attachment) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Expense attachment not found',
      });
    }

    const buffer = await this.attachmentService.readAttachmentFile(attachment.storage_path);
    return { attachment, buffer };
  }

  async deleteExpenseAttachment(tenantId: string, expenseId: string, attachmentId: string) {
    const attachment = await this.prisma.expenseAttachment.findFirst({
      where: { id: attachmentId, expense_id: expenseId, tenant_id: tenantId },
    });

    if (!attachment) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Expense attachment not found',
      });
    }

    await this.prisma.expenseAttachment.delete({ where: { id: attachmentId } });
    await this.attachmentService.removeAttachmentFile(attachment.storage_path);
    return { deleted: true, id: attachmentId };
  }

  // ================= 4. CASH BOOK, DAY BOOK, P&L & RECEIVABLES/PAYABLES =================

  async getCashBook(tenantId: string, query: CashBookQueryInput) {
    const accountFilter: Prisma.MoneyAccountWhereInput = {
      tenant_id: tenantId,
      ...(query.accountId ? { id: query.accountId } : {}),
      ...(query.accountType
        ? { type: query.accountType }
        : query.accountId
          ? {}
          : { type: MoneyAccountType.CASH }),
    };

    const matchingAccounts = await this.prisma.moneyAccount.findMany({
      where: accountFilter,
      select: { id: true, name: true, type: true, current_balance_paisa: true },
    });

    const accountIds = matchingAccounts.map((a) => a.id);
    if (accountIds.length === 0) {
      return {
        accounts: [],
        summary: {
          openingBalancePaisa: 0,
          totalInflowPaisa: 0,
          totalOutflowPaisa: 0,
          netChangePaisa: 0,
          closingBalancePaisa: 0,
        },
        entries: [],
        meta: { total: 0, page: query.page, limit: query.limit },
      };
    }

    const baseWhere: Prisma.AccountTransactionWhereInput = {
      tenant_id: tenantId,
      account_id: { in: accountIds },
      ...(query.branchId ? { branch_id: query.branchId } : {}),
    };

    const periodWhere: Prisma.AccountTransactionWhereInput = {
      ...baseWhere,
      ...(query.startDate || query.endDate
        ? {
            occurred_at: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const [openingAgg, inflowAgg, outflowAgg, total, entries] = await Promise.all([
      query.startDate
        ? this.prisma.accountTransaction.aggregate({
            where: { ...baseWhere, occurred_at: { lt: query.startDate } },
            _sum: { signed_amount_paisa: true },
          })
        : Promise.resolve({ _sum: { signed_amount_paisa: 0n } }),
      this.prisma.accountTransaction.aggregate({
        where: { ...periodWhere, direction: AccountTransactionDirection.INFLOW },
        _sum: { amount_paisa: true },
      }),
      this.prisma.accountTransaction.aggregate({
        where: { ...periodWhere, direction: AccountTransactionDirection.OUTFLOW },
        _sum: { amount_paisa: true },
      }),
      this.prisma.accountTransaction.count({ where: periodWhere }),
      this.prisma.accountTransaction.findMany({
        where: periodWhere,
        include: {
          account: { select: { id: true, name: true, type: true } },
          branch: { select: { id: true, name: true, code: true } },
        },
        orderBy: [{ occurred_at: 'desc' }, { created_at: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    const openingBalancePaisa = Number(openingAgg._sum.signed_amount_paisa ?? 0n);
    const totalInflowPaisa = Number(inflowAgg._sum.amount_paisa ?? 0n);
    const totalOutflowPaisa = Number(outflowAgg._sum.amount_paisa ?? 0n);
    const netChangePaisa = totalInflowPaisa - totalOutflowPaisa;
    const closingBalancePaisa = openingBalancePaisa + netChangePaisa;

    return {
      accounts: matchingAccounts,
      summary: {
        openingBalancePaisa,
        totalInflowPaisa,
        totalOutflowPaisa,
        netChangePaisa,
        closingBalancePaisa,
      },
      entries,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
      },
    };
  }

  async getDayBook(tenantId: string, query: DayBookQueryInput) {
    const dateStr = query.date ?? new Date().toISOString().slice(0, 10);
    const start = new Date(`${dateStr}T00:00:00.000Z`);
    const end = new Date(`${dateStr}T23:59:59.999Z`);
    const branchClause = query.branchId ? { branch_id: query.branchId } : {};

    const [
      salesAgg,
      returnsAgg,
      customerPaymentsAgg,
      purchasesAgg,
      supplierPaymentsAgg,
      expensesAgg,
      transactions,
    ] = await Promise.all([
      this.prisma.sale.aggregate({
        where: {
          tenant_id: tenantId,
          status: { not: 'VOIDED' },
          created_at: { gte: start, lte: end },
          ...branchClause,
        },
        _count: { id: true },
        _sum: {
          subtotal_paisa: true,
          discount_paisa: true,
          vat_paisa: true,
          total_paisa: true,
          paid_paisa: true,
          due_paisa: true,
        },
      }),
      this.prisma.saleReturn.aggregate({
        where: {
          tenant_id: tenantId,
          created_at: { gte: start, lte: end },
          ...branchClause,
        },
        _count: { id: true },
        _sum: { total_paisa: true, cash_refund_paisa: true, due_reversed_paisa: true },
      }),
      this.prisma.customerPayment.aggregate({
        where: {
          tenant_id: tenantId,
          payment_date: { gte: start, lte: end },
          ...branchClause,
        },
        _count: { id: true },
        _sum: { amount_paisa: true },
      }),
      this.prisma.purchaseInvoice.aggregate({
        where: {
          tenant_id: tenantId,
          status: 'RECEIVED',
          invoice_date: { gte: start, lte: end },
          ...branchClause,
        },
        _count: { id: true },
        _sum: { total_paisa: true, paid_amount_paisa: true },
      }),
      this.prisma.supplierPayment.aggregate({
        where: {
          tenant_id: tenantId,
          payment_date: { gte: start, lte: end },
        },
        _count: { id: true },
        _sum: { amount_paisa: true },
      }),
      this.prisma.expense.aggregate({
        where: {
          tenant_id: tenantId,
          status: ExpenseStatus.POSTED,
          expense_date: { gte: start, lte: end },
          ...branchClause,
        },
        _count: { id: true },
        _sum: { amount_paisa: true },
      }),
      this.prisma.accountTransaction.findMany({
        where: {
          tenant_id: tenantId,
          occurred_at: { gte: start, lte: end },
          ...branchClause,
        },
        include: {
          account: { select: { id: true, name: true, type: true } },
        },
        orderBy: [{ occurred_at: 'desc' }, { created_at: 'desc' }],
        take: 200,
      }),
    ]);

    let totalInflowsPaisa = 0;
    let totalOutflowsPaisa = 0;
    for (const tx of transactions) {
      if (tx.direction === AccountTransactionDirection.INFLOW) {
        totalInflowsPaisa += Number(tx.amount_paisa);
      } else {
        totalOutflowsPaisa += Number(tx.amount_paisa);
      }
    }

    return {
      date: dateStr,
      branchId: query.branchId ?? null,
      sales: {
        count: salesAgg._count.id,
        subtotalPaisa: Number(salesAgg._sum.subtotal_paisa ?? 0n),
        discountPaisa: Number(salesAgg._sum.discount_paisa ?? 0n),
        vatPaisa: Number(salesAgg._sum.vat_paisa ?? 0n),
        totalPaisa: Number(salesAgg._sum.total_paisa ?? 0n),
        paidPaisa: Number(salesAgg._sum.paid_paisa ?? 0n),
        duePaisa: Number(salesAgg._sum.due_paisa ?? 0n),
      },
      saleReturns: {
        count: returnsAgg._count.id,
        totalPaisa: Number(returnsAgg._sum.total_paisa ?? 0n),
        cashRefundPaisa: Number(returnsAgg._sum.cash_refund_paisa ?? 0n),
        dueReversedPaisa: Number(returnsAgg._sum.due_reversed_paisa ?? 0n),
      },
      customerCollections: {
        count: customerPaymentsAgg._count.id,
        totalPaisa: Number(customerPaymentsAgg._sum.amount_paisa ?? 0n),
      },
      purchases: {
        count: purchasesAgg._count.id,
        totalPaisa: Number(purchasesAgg._sum.total_paisa ?? 0n),
        paidPaisa: Number(purchasesAgg._sum.paid_amount_paisa ?? 0n),
      },
      supplierPayments: {
        count: supplierPaymentsAgg._count.id,
        totalPaisa: Number(supplierPaymentsAgg._sum.amount_paisa ?? 0n),
      },
      expenses: {
        count: expensesAgg._count.id,
        totalPaisa: Number(expensesAgg._sum.amount_paisa ?? 0n),
      },
      cashFlow: {
        totalInflowsPaisa,
        totalOutflowsPaisa,
        netCashFlowPaisa: totalInflowsPaisa - totalOutflowsPaisa,
      },
      transactions,
    };
  }

  async getSimplePnl(tenantId: string, query: PnlQueryInput) {
    const branchId = query.branchId ?? null;
    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;

    const salesRows = await this.prisma.$queryRaw<
      Array<{
        gross_sales_paisa: string | null;
        vat_paisa: string | null;
      }>
    >`
      SELECT
        COALESCE(SUM(s.subtotal_paisa - s.discount_paisa), 0)::bigint AS gross_sales_paisa,
        COALESCE(SUM(s.vat_paisa), 0)::bigint AS vat_paisa
      FROM sales s
      WHERE s.tenant_id = ${tenantId}::uuid
        AND s.status <> 'VOIDED'
        AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
        AND (${startDate}::timestamptz IS NULL OR s.created_at >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR s.created_at <= ${endDate}::timestamptz)
    `;

    const cogsSalesRows = await this.prisma.$queryRaw<
      Array<{ gross_cogs_paisa: string | null }>
    >`
      SELECT
        COALESCE(SUM(ROUND(si.quantity * si.unit_cost_paisa)), 0)::bigint AS gross_cogs_paisa
      FROM sale_items si
      INNER JOIN sales s ON s.id = si.sale_id
      WHERE si.tenant_id = ${tenantId}::uuid
        AND s.tenant_id = ${tenantId}::uuid
        AND s.status <> 'VOIDED'
        AND (${branchId}::uuid IS NULL OR s.branch_id = ${branchId}::uuid)
        AND (${startDate}::timestamptz IS NULL OR s.created_at >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR s.created_at <= ${endDate}::timestamptz)
    `;

    const returnRows = await this.prisma.$queryRaw<
      Array<{
        returns_excl_vat_paisa: string | null;
        returned_vat_paisa: string | null;
        returned_cogs_paisa: string | null;
      }>
    >`
      SELECT
        COALESCE(SUM(sri.total_paisa - sri.vat_paisa), 0)::bigint AS returns_excl_vat_paisa,
        COALESCE(SUM(sri.vat_paisa), 0)::bigint AS returned_vat_paisa,
        COALESCE(SUM(ROUND(sri.quantity * si.unit_cost_paisa)), 0)::bigint AS returned_cogs_paisa
      FROM sale_return_items sri
      INNER JOIN sale_returns sr ON sr.id = sri.sale_return_id
      INNER JOIN sale_items si ON si.id = sri.sale_item_id
      INNER JOIN sales s ON s.id = sr.sale_id
      WHERE sri.tenant_id = ${tenantId}::uuid
        AND sr.tenant_id = ${tenantId}::uuid
        AND s.status <> 'VOIDED'
        AND (${branchId}::uuid IS NULL OR sr.branch_id = ${branchId}::uuid)
        AND (${startDate}::timestamptz IS NULL OR sr.created_at >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR sr.created_at <= ${endDate}::timestamptz)
    `;

    const expenseByCategoryRows = await this.prisma.$queryRaw<
      Array<{
        category_id: string;
        category_name: string;
        total_paisa: string;
      }>
    >`
      SELECT
        ec.id AS category_id,
        ec.name AS category_name,
        COALESCE(SUM(e.amount_paisa), 0)::bigint AS total_paisa
      FROM expenses e
      INNER JOIN expense_categories ec ON ec.id = e.category_id
      WHERE e.tenant_id = ${tenantId}::uuid
        AND e.status = 'POSTED'
        AND (${branchId}::uuid IS NULL OR e.branch_id = ${branchId}::uuid)
        AND (${startDate}::timestamptz IS NULL OR e.expense_date >= ${startDate}::timestamptz)
        AND (${endDate}::timestamptz IS NULL OR e.expense_date <= ${endDate}::timestamptz)
      GROUP BY ec.id, ec.name
      ORDER BY total_paisa DESC
    `;

    const expensesByCategory = expenseByCategoryRows.map((row) => ({
      categoryId: row.category_id,
      categoryName: row.category_name,
      totalPaisa: Number(row.total_paisa),
    }));

    const expensesPaisa = expensesByCategory.reduce((sum, item) => sum + item.totalPaisa, 0);
    const grossSalesPaisa = Number(salesRows[0]?.gross_sales_paisa ?? 0);
    const grossVatPaisa = Number(salesRows[0]?.vat_paisa ?? 0);
    const saleReturnsPaisa = Number(returnRows[0]?.returns_excl_vat_paisa ?? 0);
    const returnedVatPaisa = Number(returnRows[0]?.returned_vat_paisa ?? 0);
    const grossCogsPaisa = Number(cogsSalesRows[0]?.gross_cogs_paisa ?? 0);
    const returnedCogsPaisa = Number(returnRows[0]?.returned_cogs_paisa ?? 0);

    const summary = computeSimplePnl({
      grossSalesPaisa,
      saleReturnsPaisa,
      vatCollectedPaisa: grossVatPaisa - returnedVatPaisa,
      cogsPaisa: grossCogsPaisa - returnedCogsPaisa,
      expensesPaisa,
    });

    return {
      period: {
        startDate: startDate ? startDate.toISOString() : null,
        endDate: endDate ? endDate.toISOString() : null,
        branchId,
      },
      ...summary,
      expensesByCategory,
    };
  }

  async getReceivablesPayablesSummary(tenantId: string) {
    const [customerDueRows, supplierBalanceRows] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          receivables_paisa: string | null;
          advances_paisa: string | null;
          due_count: string;
        }>
      >`
        SELECT
          COALESCE(SUM(CASE WHEN current_due_paisa > 0 THEN current_due_paisa ELSE 0 END), 0)::bigint AS receivables_paisa,
          COALESCE(SUM(CASE WHEN current_due_paisa < 0 THEN ABS(current_due_paisa) ELSE 0 END), 0)::bigint AS advances_paisa,
          COUNT(*) FILTER (WHERE current_due_paisa > 0)::bigint AS due_count
        FROM customers
        WHERE tenant_id = ${tenantId}::uuid AND is_active = true
      `,
      this.prisma.$queryRaw<
        Array<{
          payables_paisa: string | null;
          advances_paisa: string | null;
          payable_count: string;
        }>
      >`
        SELECT
          COALESCE(SUM(CASE WHEN current_balance_paisa > 0 THEN current_balance_paisa ELSE 0 END), 0)::bigint AS payables_paisa,
          COALESCE(SUM(CASE WHEN current_balance_paisa < 0 THEN ABS(current_balance_paisa) ELSE 0 END), 0)::bigint AS advances_paisa,
          COUNT(*) FILTER (WHERE current_balance_paisa > 0)::bigint AS payable_count
        FROM suppliers
        WHERE tenant_id = ${tenantId}::uuid AND is_active = true
      `,
    ]);

    const totalCustomerReceivablesPaisa = Number(customerDueRows[0]?.receivables_paisa ?? 0);
    const totalCustomerAdvancePaisa = Number(customerDueRows[0]?.advances_paisa ?? 0);
    const customersWithDueCount = Number(customerDueRows[0]?.due_count ?? 0);

    const totalSupplierPayablesPaisa = Number(supplierBalanceRows[0]?.payables_paisa ?? 0);
    const totalSupplierAdvancePaisa = Number(supplierBalanceRows[0]?.advances_paisa ?? 0);
    const suppliersWithPayableCount = Number(supplierBalanceRows[0]?.payable_count ?? 0);

    return {
      totalCustomerReceivablesPaisa,
      totalCustomerAdvancePaisa,
      customersWithDueCount,
      totalSupplierPayablesPaisa,
      totalSupplierAdvancePaisa,
      suppliersWithPayableCount,
      netPositionPaisa: totalCustomerReceivablesPaisa - totalSupplierPayablesPaisa,
    };
  }

  private async assertBranchBelongsToTenant(tenantId: string, branchId: string): Promise<void> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!branch) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Branch not found for this tenant',
      });
    }
  }
}
