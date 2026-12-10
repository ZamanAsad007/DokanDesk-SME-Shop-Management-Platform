import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  ParseUUIDPipe,
  Inject,
  Res,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiProduces } from '@nestjs/swagger';
import type { Response } from 'express';
import { AccountsService } from './accounts.service.js';
import {
  createMoneyAccountSchema,
  updateMoneyAccountSchema,
  moneyAccountQuerySchema,
  createAccountTransactionSchema,
  accountTransactionQuerySchema,
  transferMoneyAccountsSchema,
  createExpenseCategorySchema,
  updateExpenseCategorySchema,
  expenseCategoryQuerySchema,
  createExpenseSchema,
  voidExpenseSchema,
  expenseQuerySchema,
  uploadExpenseAttachmentSchema,
  cashBookQuerySchema,
  dayBookQuerySchema,
  pnlQuerySchema,
} from './dto/accounts.dto.js';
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
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { BranchAccessGuard } from '../auth/guards/branch-access.guard.js';
import {
  RequirePermissions,
  RequireAnyPermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { sanitizeDownloadFilename } from '../common/security/security.config.js';
import { Permission } from '@dokandesk/shared';

@ApiTags('Accounts & Expenses')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard, BranchAccessGuard)
@Controller('accounts')
export class AccountsController {
  constructor(@Inject(AccountsService) private readonly accountsService: AccountsService) {}

  // ================= 1. MONEY ACCOUNTS =================

  @Post('money-accounts/transfer')
  @RequirePermissions(Permission.ACCOUNTS_MANAGE)
  @ApiOperation({ summary: 'Transfer funds atomically between two money accounts' })
  async transferBetweenAccounts(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(transferMoneyAccountsSchema)) dto: TransferMoneyAccountsInput,
  ) {
    return this.accountsService.transferBetweenAccounts(tenantId, user.sub, dto);
  }

  @Post('money-accounts')
  @RequirePermissions(Permission.ACCOUNTS_MANAGE)
  @ApiOperation({ summary: 'Create a money account (Cash, Bank, Mobile Money)' })
  async createMoneyAccount(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createMoneyAccountSchema)) dto: CreateMoneyAccountInput,
  ) {
    return this.accountsService.createMoneyAccount(tenantId, user.sub, dto);
  }

  @Get('money-accounts')
  @RequirePermissions(Permission.ACCOUNTS_VIEW)
  @ApiOperation({ summary: 'List money accounts and total balances by type' })
  async listMoneyAccounts(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(moneyAccountQuerySchema)) query: MoneyAccountQueryInput,
  ) {
    return this.accountsService.listMoneyAccounts(tenantId, query);
  }

  @Get('money-accounts/:id')
  @RequirePermissions(Permission.ACCOUNTS_VIEW)
  @ApiOperation({ summary: 'Get money account details by ID' })
  async getMoneyAccount(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accountsService.getMoneyAccountById(tenantId, id);
  }

  @Patch('money-accounts/:id')
  @RequirePermissions(Permission.ACCOUNTS_MANAGE)
  @ApiOperation({ summary: 'Update money account metadata or active status' })
  async updateMoneyAccount(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateMoneyAccountSchema)) dto: UpdateMoneyAccountInput,
  ) {
    return this.accountsService.updateMoneyAccount(tenantId, user.sub, id, dto);
  }

  @Get('money-accounts/:id/transactions')
  @RequirePermissions(Permission.ACCOUNTS_VIEW)
  @ApiOperation({ summary: 'List append-only ledger transactions for a money account' })
  async listAccountTransactions(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(accountTransactionQuerySchema)) query: AccountTransactionQueryInput,
  ) {
    return this.accountsService.listAccountTransactions(tenantId, id, query);
  }

  @Post('money-accounts/:id/transactions')
  @RequirePermissions(Permission.ACCOUNTS_MANAGE)
  @ApiOperation({ summary: 'Record deposit, withdrawal, or adjustment transaction' })
  async recordManualTransaction(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createAccountTransactionSchema)) dto: CreateAccountTransactionInput,
  ) {
    return this.accountsService.recordManualTransaction(tenantId, user.sub, id, dto);
  }

  // ================= 2. EXPENSE CATEGORIES =================

  @Post('expense-categories')
  @RequirePermissions(Permission.EXPENSES_MANAGE)
  @ApiOperation({ summary: 'Create an expense category (e.g. Rent, Salary, Utilities)' })
  async createExpenseCategory(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createExpenseCategorySchema)) dto: CreateExpenseCategoryInput,
  ) {
    return this.accountsService.createExpenseCategory(tenantId, user.sub, dto);
  }

  @Get('expense-categories')
  @RequirePermissions(Permission.EXPENSES_VIEW)
  @ApiOperation({ summary: 'List expense categories' })
  async listExpenseCategories(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(expenseCategoryQuerySchema)) query: ExpenseCategoryQueryInput,
  ) {
    return this.accountsService.listExpenseCategories(tenantId, query);
  }

  @Patch('expense-categories/:id')
  @RequirePermissions(Permission.EXPENSES_MANAGE)
  @ApiOperation({ summary: 'Update an expense category' })
  async updateExpenseCategory(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateExpenseCategorySchema)) dto: UpdateExpenseCategoryInput,
  ) {
    return this.accountsService.updateExpenseCategory(tenantId, user.sub, id, dto);
  }

  @Delete('expense-categories/:id')
  @RequirePermissions(Permission.EXPENSES_MANAGE)
  @ApiOperation({ summary: 'Delete or deactivate an expense category' })
  async deleteExpenseCategory(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accountsService.deleteExpenseCategory(tenantId, id);
  }

  // ================= 3. EXPENSES & ATTACHMENTS =================

  @Post('expenses')
  @RequirePermissions(Permission.EXPENSES_MANAGE)
  @ApiOperation({ summary: 'Record a shop expense and append money account outflow' })
  async createExpense(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createExpenseSchema)) dto: CreateExpenseInput,
  ) {
    return this.accountsService.createExpense(tenantId, user.sub, dto);
  }

  @Get('expenses')
  @RequirePermissions(Permission.EXPENSES_VIEW)
  @ApiOperation({ summary: 'List expenses with filters and posted total' })
  async listExpenses(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(expenseQuerySchema)) query: ExpenseQueryInput,
  ) {
    return this.accountsService.listExpenses(tenantId, query);
  }

  @Get('expenses/:id')
  @RequirePermissions(Permission.EXPENSES_VIEW)
  @ApiOperation({ summary: 'Get expense details and attachments' })
  async getExpense(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.accountsService.getExpenseById(tenantId, id);
  }

  @Post('expenses/:id/void')
  @RequirePermissions(Permission.EXPENSES_MANAGE)
  @ApiOperation({ summary: 'Void a posted expense with compensating ledger reversal' })
  async voidExpense(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(voidExpenseSchema)) dto: VoidExpenseInput,
  ) {
    return this.accountsService.voidExpense(tenantId, user.sub, id, dto);
  }

  @Post('expenses/:id/attachments')
  @RequirePermissions(Permission.EXPENSES_MANAGE)
  @ApiOperation({ summary: 'Upload receipt attachment for an expense (JPEG, PNG, WebP, PDF)' })
  async addExpenseAttachment(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(uploadExpenseAttachmentSchema)) dto: UploadExpenseAttachmentInput,
  ) {
    return this.accountsService.addExpenseAttachment(tenantId, user.sub, id, dto);
  }

  @Get('expenses/:id/attachments/:attachmentId/download')
  @RequirePermissions(Permission.EXPENSES_VIEW)
  @ApiProduces('application/octet-stream')
  @ApiOperation({ summary: 'Download an expense receipt attachment' })
  async downloadExpenseAttachment(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Res() res: Response,
  ) {
    const { attachment, buffer } = await this.accountsService.getExpenseAttachmentFile(
      tenantId,
      id,
      attachmentId,
    );
    const safeName = sanitizeDownloadFilename(attachment.original_name, attachment.filename);
    res.setHeader('Content-Type', attachment.mime_type);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', buffer.length.toString());
    res.send(buffer);
  }

  @Delete('expenses/:id/attachments/:attachmentId')
  @RequirePermissions(Permission.EXPENSES_MANAGE)
  @ApiOperation({ summary: 'Remove an expense attachment' })
  async deleteExpenseAttachment(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ) {
    return this.accountsService.deleteExpenseAttachment(tenantId, id, attachmentId);
  }

  // ================= 4. CASH BOOK, DAY BOOK, P&L & RECEIVABLES/PAYABLES =================

  @Get('cash-book')
  @RequirePermissions(Permission.ACCOUNTS_VIEW)
  @ApiOperation({ summary: 'Get cash book entries with opening, inflows, outflows, closing' })
  async getCashBook(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(cashBookQuerySchema)) query: CashBookQueryInput,
  ) {
    return this.accountsService.getCashBook(tenantId, query);
  }

  @Get('day-book')
  @RequirePermissions(Permission.ACCOUNTS_VIEW)
  @ApiOperation({ summary: 'Get daily consolidated day book across sales, purchases, collections, expenses' })
  async getDayBook(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(dayBookQuerySchema)) query: DayBookQueryInput,
  ) {
    return this.accountsService.getDayBook(tenantId, query);
  }

  @Get('pnl')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
  )
  @ApiOperation({ summary: 'Get Simple Profit & Loss (Revenue - COGS - Expenses)' })
  async getSimplePnl(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(pnlQuerySchema)) query: PnlQueryInput,
  ) {
    return this.accountsService.getSimplePnl(tenantId, query);
  }

  @Get('receivables-payables')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
  )
  @ApiOperation({ summary: 'Get customer receivables vs supplier payables summary' })
  async getReceivablesPayablesSummary(@CurrentTenant() tenantId: string) {
    return this.accountsService.getReceivablesPayablesSummary(tenantId);
  }
}
