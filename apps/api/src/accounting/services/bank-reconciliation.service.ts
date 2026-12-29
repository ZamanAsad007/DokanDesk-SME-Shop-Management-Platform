import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  BankReconciliationStatus,
  BankStatementLineStatus,
  BankStatementStatus,
  JournalEntrySource,
  MoneyAccountType,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AccountsService } from '../../accounts/accounts.service.js';
import { AccountingService } from '../accounting.service.js';
import {
  ApiErrorCode,
  SystemAccountKey,
  parseBankStatementCsv,
} from '@dokandesk/shared';
import type {
  CompleteBankReconciliationInput,
  ImportBankStatementInput,
  MatchBankStatementLineInput,
  RecordBankAdjustmentInput,
} from '../dto/accounting.dto.js';

function mapMoneyTypeToSystemKey(type: MoneyAccountType): SystemAccountKey {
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
export class BankReconciliationService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AccountsService) private readonly accountsService: AccountsService,
    @Inject(AccountingService) private readonly accountingService: AccountingService,
  ) {}

  async importStatement(tenantId: string, userId: string, dto: ImportBankStatementInput) {
    const account = await this.prisma.moneyAccount.findFirst({
      where: { id: dto.moneyAccountId, tenant_id: tenantId },
    });
    if (!account) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Money account not found for this tenant',
      });
    }

    let parsedLines;
    try {
      parsedLines = parseBankStatementCsv(dto.csvContent);
    } catch (err) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: err instanceof Error ? err.message : 'Invalid bank statement CSV',
      });
    }

    const sortedByDate = [...parsedLines].sort((a, b) => a.txDate.getTime() - b.txDate.getTime());
    const periodStart = sortedByDate[0].txDate;
    const periodEnd = sortedByDate[sortedByDate.length - 1].txDate;

    const totalNetChange = parsedLines.reduce(
      (sum, line) => sum + line.creditPaisa - line.debitPaisa,
      0,
    );
    const closingBalancePaisa = dto.openingBalancePaisa + totalNetChange;

    return this.prisma.$transaction(async (tx) => {
      const systemAccounts = await this.accountingService.ensureDefaultChartOfAccountsInternal(
        tx,
        tenantId,
        userId,
      );
      const chartAccount = systemAccounts.get(mapMoneyTypeToSystemKey(account.type));

      const statement = await tx.bankStatement.create({
        data: {
          tenant_id: tenantId,
          money_account_id: account.id,
          chart_account_id: chartAccount?.id ?? null,
          statement_name: dto.statementName,
          file_name: dto.fileName,
          period_start: periodStart,
          period_end: periodEnd,
          opening_balance_paisa: BigInt(dto.openingBalancePaisa),
          closing_balance_paisa: BigInt(closingBalancePaisa),
          total_lines: parsedLines.length,
          matched_lines: 0,
          status: BankStatementStatus.IMPORTED,
          imported_by: userId,
          lines: {
            create: parsedLines.map((line) => ({
              tenant_id: tenantId,
              line_number: line.lineNumber,
              tx_date: line.txDate,
              description: line.description,
              reference: line.reference,
              debit_paisa: BigInt(line.debitPaisa),
              credit_paisa: BigInt(line.creditPaisa),
              balance_paisa: line.balancePaisa !== null ? BigInt(line.balancePaisa) : null,
              status: BankStatementLineStatus.UNMATCHED,
            })),
          },
        },
        include: {
          money_account: { select: { id: true, name: true, type: true, current_balance_paisa: true } },
          lines: { orderBy: { line_number: 'asc' } },
        },
      });

      const reconciliation = await tx.bankReconciliation.create({
        data: {
          tenant_id: tenantId,
          money_account_id: account.id,
          statement_id: statement.id,
          reconciliation_date: new Date(),
          statement_ending_balance_paisa: BigInt(closingBalancePaisa),
          book_balance_paisa: account.current_balance_paisa,
          matched_count: 0,
          unmatched_statement_count: parsedLines.length,
          unmatched_book_count: 0,
          difference_paisa: BigInt(closingBalancePaisa) - account.current_balance_paisa,
          status: BankReconciliationStatus.IN_PROGRESS,
          created_by: userId,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'BANK_STATEMENT_IMPORTED',
          entity_type: 'BankStatement',
          entity_id: statement.id,
          new_values: {
            statementName: statement.statement_name,
            totalLines: parsedLines.length,
            closingBalancePaisa,
          },
        },
      });

      return { statement, reconciliation };
    });
  }

  async listStatements(tenantId: string, moneyAccountId?: string) {
    return this.prisma.bankStatement.findMany({
      where: {
        tenant_id: tenantId,
        ...(moneyAccountId ? { money_account_id: moneyAccountId } : {}),
      },
      include: {
        money_account: { select: { id: true, name: true, type: true, current_balance_paisa: true } },
        reconciliations: { orderBy: { created_at: 'desc' }, take: 1 },
      },
      orderBy: { created_at: 'desc' },
    });
  }

  async getStatementDetail(tenantId: string, statementId: string) {
    const statement = await this.prisma.bankStatement.findFirst({
      where: { id: statementId, tenant_id: tenantId },
      include: {
        money_account: { select: { id: true, name: true, type: true, current_balance_paisa: true } },
        lines: { orderBy: { line_number: 'asc' } },
        reconciliations: { orderBy: { created_at: 'desc' }, take: 1 },
      },
    });
    if (!statement) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Bank statement not found',
      });
    }

    const windowStart = new Date(statement.period_start.getTime() - 7 * 24 * 60 * 60 * 1000);
    const windowEnd = new Date(statement.period_end.getTime() + 7 * 24 * 60 * 60 * 1000);

    const matchedTxIds = new Set(
      statement.lines
        .map((l) => l.matched_account_tx_id)
        .filter((id): id is string => Boolean(id)),
    );

    const bookTransactions = await this.prisma.accountTransaction.findMany({
      where: {
        tenant_id: tenantId,
        account_id: statement.money_account_id,
        occurred_at: { gte: windowStart, lte: windowEnd },
      },
      orderBy: { occurred_at: 'asc' },
    });

    return {
      statement,
      bookTransactions: bookTransactions.map((tx) => ({
        ...tx,
        isMatchedToThisStatement: matchedTxIds.has(tx.id),
      })),
    };
  }

  async autoMatchStatement(tenantId: string, userId: string, statementId: string) {
    await this.prisma.$transaction(async (tx) => {
      const statement = await tx.bankStatement.findFirst({
        where: { id: statementId, tenant_id: tenantId },
        include: { lines: { orderBy: { line_number: 'asc' } } },
      });
      if (!statement) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Bank statement not found',
        });
      }

      const windowStart = new Date(statement.period_start.getTime() - 5 * 24 * 60 * 60 * 1000);
      const windowEnd = new Date(statement.period_end.getTime() + 5 * 24 * 60 * 60 * 1000);

      const candidates = await tx.accountTransaction.findMany({
        where: {
          tenant_id: tenantId,
          account_id: statement.money_account_id,
          occurred_at: { gte: windowStart, lte: windowEnd },
        },
        orderBy: { occurred_at: 'asc' },
      });

      const alreadyMatchedRows = await tx.bankStatementLine.findMany({
        where: {
          tenant_id: tenantId,
          matched_account_tx_id: { not: null },
        },
        select: { matched_account_tx_id: true },
      });
      const usedTxIds = new Set(
        alreadyMatchedRows
          .map((r) => r.matched_account_tx_id)
          .filter((id): id is string => Boolean(id)),
      );

      let newlyMatched = 0;
      const threeDaysMs = 3 * 24 * 60 * 60 * 1000;

      for (const line of statement.lines) {
        if (line.status !== BankStatementLineStatus.UNMATCHED) continue;

        const isInflow = line.credit_paisa > 0n;
        const targetAmount = isInflow ? line.credit_paisa : line.debit_paisa;
        const targetDirection = isInflow
          ? AccountTransactionDirection.INFLOW
          : AccountTransactionDirection.OUTFLOW;

        const match = candidates.find((c) => {
          if (usedTxIds.has(c.id)) return false;
          if (c.direction !== targetDirection) return false;
          if (c.amount_paisa !== targetAmount) return false;
          return Math.abs(c.occurred_at.getTime() - line.tx_date.getTime()) <= threeDaysMs;
        });

        if (match) {
          usedTxIds.add(match.id);
          await tx.bankStatementLine.update({
            where: { id: line.id },
            data: {
              status: BankStatementLineStatus.MATCHED,
              matched_account_tx_id: match.id,
            },
          });
          newlyMatched++;
        }
      }

      await this.refreshStatementCountersInternal(tx, tenantId, statementId);

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'BANK_STATEMENT_AUTO_MATCHED',
          entity_type: 'BankStatement',
          entity_id: statementId,
          new_values: { newlyMatched },
        },
      });
    });

    return this.getStatementDetail(tenantId, statementId);
  }

  async matchOrExcludeLine(
    tenantId: string,
    statementId: string,
    lineId: string,
    dto: MatchBankStatementLineInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const line = await tx.bankStatementLine.findFirst({
        where: { id: lineId, statement_id: statementId, tenant_id: tenantId },
        include: { statement: true },
      });
      if (!line) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Bank statement line not found',
        });
      }

      if (dto.action === 'EXCLUDE') {
        await tx.bankStatementLine.update({
          where: { id: lineId },
          data: {
            status: BankStatementLineStatus.EXCLUDED,
            matched_account_tx_id: null,
            notes: dto.notes ?? null,
          },
        });
      } else {
        if (!dto.accountTransactionId) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'accountTransactionId is required when matching a line',
          });
        }

        const accTx = await tx.accountTransaction.findFirst({
          where: {
            id: dto.accountTransactionId,
            tenant_id: tenantId,
            account_id: line.statement.money_account_id,
          },
        });
        if (!accTx) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Matching book transaction not found on this money account',
          });
        }

        const expectedAmount =
          line.credit_paisa > 0n ? line.credit_paisa : line.debit_paisa;
        const expectedDirection =
          line.credit_paisa > 0n
            ? AccountTransactionDirection.INFLOW
            : AccountTransactionDirection.OUTFLOW;

        if (accTx.direction !== expectedDirection || accTx.amount_paisa !== expectedAmount) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'Selected transaction amount or direction does not match bank statement line',
          });
        }

        const existingMatch = await tx.bankStatementLine.findFirst({
          where: {
            tenant_id: tenantId,
            matched_account_tx_id: accTx.id,
            id: { not: lineId },
          },
        });
        if (existingMatch) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'This book transaction is already matched to another statement line',
          });
        }

        await tx.bankStatementLine.update({
          where: { id: lineId },
          data: {
            status: BankStatementLineStatus.MATCHED,
            matched_account_tx_id: accTx.id,
            notes: dto.notes ?? null,
          },
        });
      }

      await this.refreshStatementCountersInternal(tx, tenantId, statementId);
      return tx.bankStatementLine.findUnique({ where: { id: lineId } });
    });
  }

  async unmatchLine(tenantId: string, statementId: string, lineId: string) {
    return this.prisma.$transaction(async (tx) => {
      const line = await tx.bankStatementLine.findFirst({
        where: { id: lineId, statement_id: statementId, tenant_id: tenantId },
      });
      if (!line) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Bank statement line not found',
        });
      }

      const updated = await tx.bankStatementLine.update({
        where: { id: lineId },
        data: {
          status: BankStatementLineStatus.UNMATCHED,
          matched_account_tx_id: null,
        },
      });

      await this.refreshStatementCountersInternal(tx, tenantId, statementId);
      return updated;
    });
  }

  async recordAdjustmentForLine(
    tenantId: string,
    userId: string,
    statementId: string,
    lineId: string,
    dto: RecordBankAdjustmentInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const line = await tx.bankStatementLine.findFirst({
        where: { id: lineId, statement_id: statementId, tenant_id: tenantId },
        include: { statement: { include: { money_account: true } } },
      });
      if (!line) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Bank statement line not found',
        });
      }
      if (line.status === BankStatementLineStatus.MATCHED) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Statement line is already matched',
        });
      }

      const chartAccount = await tx.chartOfAccount.findFirst({
        where: { id: dto.chartAccountId, tenant_id: tenantId, is_active: true },
      });
      if (!chartAccount) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Active chart account not found for adjustment',
        });
      }

      const systemAccounts = await this.accountingService.ensureDefaultChartOfAccountsInternal(
        tx,
        tenantId,
        userId,
      );
      const bankChartAccount = systemAccounts.get(
        mapMoneyTypeToSystemKey(line.statement.money_account.type),
      );
      if (!bankChartAccount) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Bank chart account missing',
        });
      }

      const isInflow = line.credit_paisa > 0n;
      const amountPaisa = Number(isInflow ? line.credit_paisa : line.debit_paisa);
      const entryDate = dto.entryDate ?? line.tx_date;

      const accTx = await this.accountsService.appendTransactionInternal(tx, {
        tenantId,
        accountId: line.statement.money_account_id,
        branchId: line.statement.money_account.branch_id,
        type: AccountTransactionType.ADJUSTMENT,
        direction: isInflow
          ? AccountTransactionDirection.INFLOW
          : AccountTransactionDirection.OUTFLOW,
        amountPaisa,
        referenceType: 'BANK_RECONCILIATION',
        referenceId: line.id,
        notes: dto.description,
        occurredAt: entryDate,
        userId,
        disallowNegative: false,
      });

      const journalEntry = await this.accountingService.postJournalEntryInternal(tx, {
        tenantId,
        branchId: line.statement.money_account.branch_id,
        entryDate,
        source: JournalEntrySource.BANK_RECONCILIATION,
        referenceType: 'BANK_STATEMENT_LINE',
        referenceId: line.id,
        description: `Bank reconciliation adjustment: ${dto.description}`,
        userId,
        lines: isInflow
          ? [
              { accountId: bankChartAccount.id, debitPaisa: amountPaisa, creditPaisa: 0 },
              { accountId: chartAccount.id, debitPaisa: 0, creditPaisa: amountPaisa },
            ]
          : [
              { accountId: chartAccount.id, debitPaisa: amountPaisa, creditPaisa: 0 },
              { accountId: bankChartAccount.id, debitPaisa: 0, creditPaisa: amountPaisa },
            ],
      });

      const updatedLine = await tx.bankStatementLine.update({
        where: { id: lineId },
        data: {
          status: BankStatementLineStatus.MATCHED,
          matched_account_tx_id: accTx.id,
          matched_journal_entry_id: journalEntry.id,
          notes: dto.description,
        },
      });

      await this.refreshStatementCountersInternal(tx, tenantId, statementId);

      return { line: updatedLine, accountTransaction: accTx, journalEntry };
    });
  }

  async completeReconciliation(
    tenantId: string,
    userId: string,
    statementId: string,
    dto: CompleteBankReconciliationInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const statement = await tx.bankStatement.findFirst({
        where: { id: statementId, tenant_id: tenantId },
        include: {
          money_account: true,
          lines: true,
          reconciliations: { orderBy: { created_at: 'desc' }, take: 1 },
        },
      });
      if (!statement) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Bank statement not found',
        });
      }

      const matchedCount = statement.lines.filter(
        (l) => l.status === BankStatementLineStatus.MATCHED,
      ).length;
      const unmatchedStmtCount = statement.lines.filter(
        (l) => l.status === BankStatementLineStatus.UNMATCHED,
      ).length;

      const bookBalancePaisa = statement.money_account.current_balance_paisa;
      const differencePaisa = statement.closing_balance_paisa - bookBalancePaisa;

      await tx.bankStatement.update({
        where: { id: statement.id },
        data: {
          matched_lines: matchedCount,
          status:
            unmatchedStmtCount === 0
              ? BankStatementStatus.RECONCILED
              : BankStatementStatus.RECONCILING,
        },
      });

      const existingRec = statement.reconciliations[0];
      const recData = {
        reconciliation_date: new Date(),
        statement_ending_balance_paisa: statement.closing_balance_paisa,
        book_balance_paisa: bookBalancePaisa,
        matched_count: matchedCount,
        unmatched_statement_count: unmatchedStmtCount,
        difference_paisa: differencePaisa,
        status: BankReconciliationStatus.COMPLETED,
        notes: dto.notes ?? null,
        completed_by: userId,
        completed_at: new Date(),
      };

      const reconciliation = existingRec
        ? await tx.bankReconciliation.update({
            where: { id: existingRec.id },
            data: recData,
          })
        : await tx.bankReconciliation.create({
            data: {
              tenant_id: tenantId,
              money_account_id: statement.money_account_id,
              statement_id: statement.id,
              created_by: userId,
              ...recData,
            },
          });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'BANK_RECONCILIATION_COMPLETED',
          entity_type: 'BankReconciliation',
          entity_id: reconciliation.id,
          new_values: {
            statementId: statement.id,
            matchedCount,
            unmatchedStmtCount,
            differencePaisa: Number(differencePaisa),
          },
        },
      });

      return reconciliation;
    });
  }

  private async refreshStatementCountersInternal(
    tx: any,
    tenantId: string,
    statementId: string,
  ) {
    const lines = await tx.bankStatementLine.findMany({
      where: { tenant_id: tenantId, statement_id: statementId },
      select: { status: true },
    });
    const matched = lines.filter((l: any) => l.status === BankStatementLineStatus.MATCHED).length;
    const unmatched = lines.filter(
      (l: any) => l.status === BankStatementLineStatus.UNMATCHED,
    ).length;

    await tx.bankStatement.update({
      where: { id: statementId },
      data: {
        matched_lines: matched,
        status:
          unmatched === 0 && lines.length > 0
            ? BankStatementStatus.RECONCILED
            : BankStatementStatus.RECONCILING,
      },
    });
  }
}
