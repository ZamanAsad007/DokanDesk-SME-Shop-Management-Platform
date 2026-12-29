import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Query,
  UseGuards,
  ParseUUIDPipe,
  Inject,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AccountingService } from './accounting.service.js';
import { AccountingReportsService } from './services/accounting-reports.service.js';
import { BankReconciliationService } from './services/bank-reconciliation.service.js';
import {
  createChartAccountSchema,
  updateChartAccountSchema,
  chartAccountQuerySchema,
  createManualJournalSchema,
  rejectJournalSchema,
  reverseJournalSchema,
  journalEntryQuerySchema,
  closeAccountingPeriodSchema,
  trialBalanceQuerySchema,
  generalLedgerQuerySchema,
  accountingReportDateRangeSchema,
  balanceSheetQuerySchema,
  importBankStatementSchema,
  matchBankStatementLineSchema,
  recordBankAdjustmentSchema,
  completeBankReconciliationSchema,
} from './dto/accounting.dto.js';
import type {
  CreateChartAccountInput,
  UpdateChartAccountInput,
  ChartAccountQueryInput,
  CreateManualJournalInput,
  RejectJournalInput,
  ReverseJournalInput,
  JournalEntryQueryInput,
  CloseAccountingPeriodInput,
  TrialBalanceQueryInput,
  GeneralLedgerQueryInput,
  AccountingReportDateRangeInput,
  BalanceSheetQueryInput,
  ImportBankStatementInput,
  MatchBankStatementLineInput,
  RecordBankAdjustmentInput,
  CompleteBankReconciliationInput,
} from './dto/accounting.dto.js';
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
import { Permission } from '@dokandesk/shared';

@ApiTags('Double-Entry Accounting')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard, BranchAccessGuard)
@Controller('accounting')
export class AccountingController {
  constructor(
    @Inject(AccountingService) private readonly accountingService: AccountingService,
    @Inject(AccountingReportsService)
    private readonly accountingReportsService: AccountingReportsService,
    @Inject(BankReconciliationService)
    private readonly bankReconciliationService: BankReconciliationService,
  ) {}

  // ================= 1. CHART OF ACCOUNTS =================

  @Get('chart-of-accounts')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.ACCOUNTING_JOURNAL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_ALL,
  )
  @ApiOperation({ summary: 'List chart of accounts with live debit/credit balances' })
  async listChartOfAccounts(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(chartAccountQuerySchema)) query: ChartAccountQueryInput,
  ) {
    return this.accountingService.listChartOfAccounts(tenantId, query);
  }

  @Post('chart-of-accounts')
  @RequirePermissions(Permission.ACCOUNTING_JOURNAL)
  @ApiOperation({ summary: 'Create a custom chart of accounts entry' })
  async createChartAccount(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createChartAccountSchema)) dto: CreateChartAccountInput,
  ) {
    return this.accountingService.createChartAccount(tenantId, user.sub, dto);
  }

  @Patch('chart-of-accounts/:id')
  @RequirePermissions(Permission.ACCOUNTING_JOURNAL)
  @ApiOperation({ summary: 'Update a chart of accounts entry' })
  async updateChartAccount(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateChartAccountSchema)) dto: UpdateChartAccountInput,
  ) {
    return this.accountingService.updateChartAccount(tenantId, user.sub, id, dto);
  }

  // ================= 2. JOURNAL ENTRIES & MANUAL VOUCHERS =================

  @Get('journal-entries')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.ACCOUNTING_JOURNAL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_ALL,
  )
  @ApiOperation({ summary: 'List double-entry journal entries with lines' })
  async listJournalEntries(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(journalEntryQuerySchema)) query: JournalEntryQueryInput,
  ) {
    return this.accountingService.listJournalEntries(tenantId, query);
  }

  @Get('journal-entries/:id')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.ACCOUNTING_JOURNAL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_ALL,
  )
  @ApiOperation({ summary: 'Get a single journal entry by ID' })
  async getJournalEntry(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accountingService.getJournalEntryById(tenantId, id);
  }

  @Post('journal-entries')
  @RequirePermissions(Permission.ACCOUNTING_JOURNAL)
  @ApiOperation({ summary: 'Create a balanced manual journal voucher (draft or pending approval)' })
  async createManualJournalEntry(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createManualJournalSchema)) dto: CreateManualJournalInput,
  ) {
    return this.accountingService.createManualJournalEntry(tenantId, user.sub, dto);
  }

  @Post('journal-entries/:id/submit')
  @RequirePermissions(Permission.ACCOUNTING_JOURNAL)
  @ApiOperation({ summary: 'Submit a draft journal voucher for approval' })
  async submitJournalEntry(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accountingService.submitJournalEntry(tenantId, user.sub, id);
  }

  @Post('journal-entries/:id/approve')
  @RequirePermissions(Permission.ACCOUNTING_JOURNAL)
  @ApiOperation({ summary: 'Approve and post a pending journal voucher' })
  async approveJournalEntry(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accountingService.approveJournalEntry(tenantId, user.sub, id);
  }

  @Post('journal-entries/:id/reject')
  @RequirePermissions(Permission.ACCOUNTING_JOURNAL)
  @ApiOperation({ summary: 'Reject a pending journal voucher' })
  async rejectJournalEntry(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(rejectJournalSchema)) dto: RejectJournalInput,
  ) {
    return this.accountingService.rejectJournalEntry(tenantId, user.sub, id, dto);
  }

  @Post('journal-entries/:id/reverse')
  @RequirePermissions(Permission.ACCOUNTING_JOURNAL)
  @ApiOperation({ summary: 'Post a compensating reversal entry in an open accounting period' })
  async reverseJournalEntry(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reverseJournalSchema)) dto: ReverseJournalInput,
  ) {
    return this.accountingService.reverseJournalEntry(tenantId, user.sub, id, dto);
  }

  // ================= 3. ACCOUNTING PERIODS =================

  @Get('periods')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.ACCOUNTING_JOURNAL,
    Permission.ACCOUNTING_CLOSE_PERIOD,
  )
  @ApiOperation({ summary: 'List monthly accounting periods and lock statuses' })
  async listAccountingPeriods(@CurrentTenant() tenantId: string) {
    return this.accountingService.listAccountingPeriods(tenantId);
  }

  @Post('periods/close')
  @RequirePermissions(Permission.ACCOUNTING_CLOSE_PERIOD)
  @ApiOperation({ summary: 'Close and lock an accounting period (rejects subsequent postings)' })
  async closeAccountingPeriod(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(closeAccountingPeriodSchema)) dto: CloseAccountingPeriodInput,
  ) {
    return this.accountingService.closeAccountingPeriod(tenantId, user.sub, dto);
  }

  // ================= 4. FINANCIAL STATEMENTS & REPORTS =================

  @Get('reports/trial-balance')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.ACCOUNTING_JOURNAL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_ALL,
  )
  @ApiOperation({ summary: 'Get Trial Balance report' })
  async getTrialBalance(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(trialBalanceQuerySchema)) query: TrialBalanceQueryInput,
  ) {
    return this.accountingReportsService.getTrialBalance(tenantId, query);
  }

  @Get('reports/general-ledger')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.ACCOUNTING_JOURNAL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_ALL,
  )
  @ApiOperation({ summary: 'Get General Ledger entries with running account balance' })
  async getGeneralLedger(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(generalLedgerQuerySchema)) query: GeneralLedgerQueryInput,
  ) {
    return this.accountingReportsService.getGeneralLedger(tenantId, query);
  }

  @Get('reports/profit-and-loss')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.ACCOUNTING_JOURNAL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_ALL,
  )
  @ApiOperation({ summary: 'Get double-entry Profit & Loss (Income Statement)' })
  async getProfitAndLoss(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(accountingReportDateRangeSchema))
    query: AccountingReportDateRangeInput,
  ) {
    return this.accountingReportsService.getProfitAndLoss(tenantId, query);
  }

  @Get('reports/balance-sheet')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.ACCOUNTING_JOURNAL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_ALL,
  )
  @ApiOperation({ summary: 'Get Balance Sheet (Assets = Liabilities + Equity)' })
  async getBalanceSheet(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(balanceSheetQuerySchema)) query: BalanceSheetQueryInput,
  ) {
    return this.accountingReportsService.getBalanceSheet(tenantId, query);
  }

  @Get('reports/cash-flow')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.ACCOUNTING_JOURNAL,
    Permission.REPORTS_FINANCIAL,
    Permission.REPORTS_ALL,
  )
  @ApiOperation({ summary: 'Get Cash Flow Summary across cash, bank, and mobile accounts' })
  async getCashFlowSummary(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(accountingReportDateRangeSchema))
    query: AccountingReportDateRangeInput,
  ) {
    return this.accountingReportsService.getCashFlowSummary(tenantId, query);
  }

  // ================= 5. BANK STATEMENT IMPORT & RECONCILIATION =================

  @Post('bank-statements/import')
  @RequireAnyPermissions(Permission.ACCOUNTING_JOURNAL, Permission.ACCOUNTS_MANAGE)
  @ApiOperation({ summary: 'Import a CSV bank statement for reconciliation' })
  async importBankStatement(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(importBankStatementSchema)) dto: ImportBankStatementInput,
  ) {
    return this.bankReconciliationService.importStatement(tenantId, user.sub, dto);
  }

  @Get('bank-statements')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.ACCOUNTING_JOURNAL,
    Permission.ACCOUNTS_MANAGE,
  )
  @ApiOperation({ summary: 'List imported bank statements' })
  async listBankStatements(
    @CurrentTenant() tenantId: string,
    @Query('moneyAccountId') moneyAccountId?: string,
  ) {
    return this.bankReconciliationService.listStatements(tenantId, moneyAccountId);
  }

  @Get('bank-statements/:id')
  @RequireAnyPermissions(
    Permission.ACCOUNTS_VIEW,
    Permission.ACCOUNTING_JOURNAL,
    Permission.ACCOUNTS_MANAGE,
  )
  @ApiOperation({ summary: 'Get bank statement lines and candidate book transactions' })
  async getBankStatementDetail(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bankReconciliationService.getStatementDetail(tenantId, id);
  }

  @Post('bank-statements/:id/auto-match')
  @RequireAnyPermissions(Permission.ACCOUNTING_JOURNAL, Permission.ACCOUNTS_MANAGE)
  @ApiOperation({ summary: 'Auto-match bank statement lines to book transactions' })
  async autoMatchBankStatement(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bankReconciliationService.autoMatchStatement(tenantId, user.sub, id);
  }

  @Post('bank-statements/:id/lines/:lineId/match')
  @RequireAnyPermissions(Permission.ACCOUNTING_JOURNAL, Permission.ACCOUNTS_MANAGE)
  @ApiOperation({ summary: 'Manually match or exclude a bank statement line' })
  async matchBankStatementLine(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body(new ZodValidationPipe(matchBankStatementLineSchema)) dto: MatchBankStatementLineInput,
  ) {
    return this.bankReconciliationService.matchOrExcludeLine(tenantId, id, lineId, dto);
  }

  @Post('bank-statements/:id/lines/:lineId/unmatch')
  @RequireAnyPermissions(Permission.ACCOUNTING_JOURNAL, Permission.ACCOUNTS_MANAGE)
  @ApiOperation({ summary: 'Unmatch a bank statement line' })
  async unmatchBankStatementLine(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
  ) {
    return this.bankReconciliationService.unmatchLine(tenantId, id, lineId);
  }

  @Post('bank-statements/:id/lines/:lineId/record-adjustment')
  @RequireAnyPermissions(Permission.ACCOUNTING_JOURNAL, Permission.ACCOUNTS_MANAGE)
  @ApiOperation({ summary: 'Create a book transaction and journal entry for a bank charge/interest line' })
  async recordBankAdjustment(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body(new ZodValidationPipe(recordBankAdjustmentSchema)) dto: RecordBankAdjustmentInput,
  ) {
    return this.bankReconciliationService.recordAdjustmentForLine(
      tenantId,
      user.sub,
      id,
      lineId,
      dto,
    );
  }

  @Post('bank-statements/:id/reconcile')
  @RequireAnyPermissions(Permission.ACCOUNTING_JOURNAL, Permission.ACCOUNTS_MANAGE)
  @ApiOperation({ summary: 'Complete reconciliation for an imported bank statement' })
  async completeBankReconciliation(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(completeBankReconciliationSchema))
    dto: CompleteBankReconciliationInput,
  ) {
    return this.bankReconciliationService.completeReconciliation(tenantId, user.sub, id, dto);
  }
}
