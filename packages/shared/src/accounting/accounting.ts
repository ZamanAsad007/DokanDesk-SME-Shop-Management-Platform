import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';
import { assertIntegerPaisa } from '../money/money.js';

// ================= ENUMS =================

export const ChartAccountType = {
  ASSET: 'ASSET',
  LIABILITY: 'LIABILITY',
  EQUITY: 'EQUITY',
  REVENUE: 'REVENUE',
  EXPENSE: 'EXPENSE',
} as const;
export type ChartAccountType = (typeof ChartAccountType)[keyof typeof ChartAccountType];

export const NormalBalance = {
  DEBIT: 'DEBIT',
  CREDIT: 'CREDIT',
} as const;
export type NormalBalance = (typeof NormalBalance)[keyof typeof NormalBalance];

export const JournalEntryStatus = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  POSTED: 'POSTED',
  REJECTED: 'REJECTED',
  REVERSED: 'REVERSED',
} as const;
export type JournalEntryStatus = (typeof JournalEntryStatus)[keyof typeof JournalEntryStatus];

export const JournalEntrySource = {
  MANUAL: 'MANUAL',
  SALE: 'SALE',
  SALE_RETURN: 'SALE_RETURN',
  SALE_VOID: 'SALE_VOID',
  PURCHASE: 'PURCHASE',
  PURCHASE_RETURN: 'PURCHASE_RETURN',
  CUSTOMER_PAYMENT: 'CUSTOMER_PAYMENT',
  COD_REMITTANCE: 'COD_REMITTANCE',
  SUPPLIER_PAYMENT: 'SUPPLIER_PAYMENT',
  EXPENSE: 'EXPENSE',
  EXPENSE_VOID: 'EXPENSE_VOID',
  PAYROLL: 'PAYROLL',
  SALARY_ADVANCE: 'SALARY_ADVANCE',
  MONEY_TRANSFER: 'MONEY_TRANSFER',
  ACCOUNT_TRANSACTION: 'ACCOUNT_TRANSACTION',
  PERIOD_CLOSE: 'PERIOD_CLOSE',
  BANK_RECONCILIATION: 'BANK_RECONCILIATION',
  REVERSAL: 'REVERSAL',
} as const;
export type JournalEntrySource = (typeof JournalEntrySource)[keyof typeof JournalEntrySource];

export const AccountingPeriodStatus = {
  OPEN: 'OPEN',
  CLOSED: 'CLOSED',
} as const;
export type AccountingPeriodStatus =
  (typeof AccountingPeriodStatus)[keyof typeof AccountingPeriodStatus];

export const BankStatementStatus = {
  IMPORTED: 'IMPORTED',
  RECONCILING: 'RECONCILING',
  RECONCILED: 'RECONCILED',
} as const;
export type BankStatementStatus = (typeof BankStatementStatus)[keyof typeof BankStatementStatus];

export const BankStatementLineStatus = {
  UNMATCHED: 'UNMATCHED',
  MATCHED: 'MATCHED',
  EXCLUDED: 'EXCLUDED',
} as const;
export type BankStatementLineStatus =
  (typeof BankStatementLineStatus)[keyof typeof BankStatementLineStatus];

export const BankReconciliationStatus = {
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
} as const;
export type BankReconciliationStatus =
  (typeof BankReconciliationStatus)[keyof typeof BankReconciliationStatus];

export const SystemAccountKey = {
  CASH: 'CASH',
  BANK: 'BANK',
  MOBILE_MONEY: 'MOBILE_MONEY',
  ACCOUNTS_RECEIVABLE: 'ACCOUNTS_RECEIVABLE',
  INVENTORY: 'INVENTORY',
  INPUT_VAT: 'INPUT_VAT',
  SALARY_ADVANCES: 'SALARY_ADVANCES',
  ACCOUNTS_PAYABLE: 'ACCOUNTS_PAYABLE',
  OUTPUT_VAT: 'OUTPUT_VAT',
  PAYROLL_PAYABLE: 'PAYROLL_PAYABLE',
  OWNERS_EQUITY: 'OWNERS_EQUITY',
  OPENING_BALANCE_EQUITY: 'OPENING_BALANCE_EQUITY',
  RETAINED_EARNINGS: 'RETAINED_EARNINGS',
  SALES_REVENUE: 'SALES_REVENUE',
  SALES_RETURNS: 'SALES_RETURNS',
  OTHER_INCOME: 'OTHER_INCOME',
  COGS: 'COGS',
  OPERATING_EXPENSE: 'OPERATING_EXPENSE',
  PAYROLL_EXPENSE: 'PAYROLL_EXPENSE',
  INVENTORY_ADJUSTMENT: 'INVENTORY_ADJUSTMENT',
  BANK_CHARGES: 'BANK_CHARGES',
} as const;
export type SystemAccountKey = (typeof SystemAccountKey)[keyof typeof SystemAccountKey];

export interface DefaultChartAccountTemplate {
  code: string;
  name: string;
  type: ChartAccountType;
  normalBalance: NormalBalance;
  systemKey: SystemAccountKey;
  description: string;
}

export const DEFAULT_CHART_OF_ACCOUNTS: readonly DefaultChartAccountTemplate[] = [
  {
    code: '1010',
    name: 'Cash in Hand',
    type: ChartAccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.CASH,
    description: 'Physical cash registers and petty cash',
  },
  {
    code: '1020',
    name: 'Bank Account',
    type: ChartAccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.BANK,
    description: 'Commercial bank current and merchant card settlements',
  },
  {
    code: '1030',
    name: 'Mobile Money',
    type: ChartAccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.MOBILE_MONEY,
    description: 'bKash, Nagad, Rocket and mobile wallet balances',
  },
  {
    code: '1100',
    name: 'Accounts Receivable',
    type: ChartAccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.ACCOUNTS_RECEIVABLE,
    description: 'Customer credit dues (Baki) receivable',
  },
  {
    code: '1200',
    name: 'Inventory',
    type: ChartAccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.INVENTORY,
    description: 'Merchandise inventory on hand at cost',
  },
  {
    code: '1300',
    name: 'Input VAT Receivable',
    type: ChartAccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.INPUT_VAT,
    description: 'Recoverable VAT paid on supplier purchases',
  },
  {
    code: '1400',
    name: 'Staff Salary Advances',
    type: ChartAccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.SALARY_ADVANCES,
    description: 'Recoverable salary advances disbursed to employees',
  },
  {
    code: '2010',
    name: 'Accounts Payable',
    type: ChartAccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    systemKey: SystemAccountKey.ACCOUNTS_PAYABLE,
    description: 'Amounts owed to suppliers for inventory purchases',
  },
  {
    code: '2100',
    name: 'Output VAT Payable',
    type: ChartAccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    systemKey: SystemAccountKey.OUTPUT_VAT,
    description: 'VAT collected on sales payable to tax authority',
  },
  {
    code: '2200',
    name: 'Payroll & Deductions Payable',
    type: ChartAccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    systemKey: SystemAccountKey.PAYROLL_PAYABLE,
    description: 'Tax and payroll deductions withheld from staff salaries',
  },
  {
    code: '3010',
    name: "Owner's Equity",
    type: ChartAccountType.EQUITY,
    normalBalance: NormalBalance.CREDIT,
    systemKey: SystemAccountKey.OWNERS_EQUITY,
    description: 'Owner capital contributions and drawings',
  },
  {
    code: '3020',
    name: 'Opening Balance Equity',
    type: ChartAccountType.EQUITY,
    normalBalance: NormalBalance.CREDIT,
    systemKey: SystemAccountKey.OPENING_BALANCE_EQUITY,
    description: 'Offsetting equity for initial opening balances',
  },
  {
    code: '3030',
    name: 'Retained Earnings',
    type: ChartAccountType.EQUITY,
    normalBalance: NormalBalance.CREDIT,
    systemKey: SystemAccountKey.RETAINED_EARNINGS,
    description: 'Accumulated net profits retained in the business',
  },
  {
    code: '4010',
    name: 'Sales Revenue',
    type: ChartAccountType.REVENUE,
    normalBalance: NormalBalance.CREDIT,
    systemKey: SystemAccountKey.SALES_REVENUE,
    description: 'Net retail and wholesale sales excluding VAT',
  },
  {
    code: '4020',
    name: 'Sales Returns & Allowances',
    type: ChartAccountType.REVENUE,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.SALES_RETURNS,
    description: 'Contra-revenue for returned merchandise excluding VAT',
  },
  {
    code: '4090',
    name: 'Other Income',
    type: ChartAccountType.REVENUE,
    normalBalance: NormalBalance.CREDIT,
    systemKey: SystemAccountKey.OTHER_INCOME,
    description: 'Bank interest, miscellaneous income, and adjustments',
  },
  {
    code: '5010',
    name: 'Cost of Goods Sold',
    type: ChartAccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.COGS,
    description: 'Direct cost of inventory sold',
  },
  {
    code: '5100',
    name: 'Operating Expenses',
    type: ChartAccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.OPERATING_EXPENSE,
    description: 'Rent, utilities, supplies, and general shop operating expenses',
  },
  {
    code: '5200',
    name: 'Staff Payroll Expense',
    type: ChartAccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.PAYROLL_EXPENSE,
    description: 'Salaries, allowances, overtime, bonuses, and sales commissions',
  },
  {
    code: '5300',
    name: 'Inventory Shrinkage & Adjustment',
    type: ChartAccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.INVENTORY_ADJUSTMENT,
    description: 'Stock write-offs, wastage, and inventory valuation adjustments',
  },
  {
    code: '5400',
    name: 'Bank Charges & Fees',
    type: ChartAccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemKey: SystemAccountKey.BANK_CHARGES,
    description: 'Bank account maintenance, card processing, and transfer fees',
  },
];

// ================= ZOD SCHEMAS =================

export const createChartAccountSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, 'Account code must be at least 2 characters')
    .max(32)
    .regex(/^[A-Za-z0-9.-]+$/, 'Code can only contain letters, numbers, dots, and hyphens'),
  name: z.string().trim().min(1, 'Account name is required').max(128),
  type: z.nativeEnum(ChartAccountType),
  normalBalance: z.nativeEnum(NormalBalance).optional(),
  parentId: z.string().uuid().optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
});
export type CreateChartAccountInput = z.infer<typeof createChartAccountSchema>;

export const updateChartAccountSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required').max(128).optional(),
  parentId: z.string().uuid().optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
});
export type UpdateChartAccountInput = z.infer<typeof updateChartAccountSchema>;

export const chartAccountQuerySchema = z.object({
  type: z.nativeEnum(ChartAccountType).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  search: z.string().trim().optional(),
});
export type ChartAccountQueryInput = z.infer<typeof chartAccountQuerySchema>;

export const journalLineInputSchema = z
  .object({
    accountId: z.string().uuid('Invalid chart account ID'),
    debitPaisa: z.coerce.number().int().nonnegative().default(0),
    creditPaisa: z.coerce.number().int().nonnegative().default(0),
    description: z.string().trim().max(255).optional().nullable(),
  })
  .refine(
    (line) =>
      (line.debitPaisa > 0 && line.creditPaisa === 0) ||
      (line.creditPaisa > 0 && line.debitPaisa === 0),
    {
      message: 'Each journal line must have either a positive debit or a positive credit, not both',
    },
  );
export type JournalLineInput = z.infer<typeof journalLineInputSchema>;

export const createManualJournalSchema = z.object({
  entryDate: z.coerce.date().optional(),
  branchId: z.string().uuid().optional().nullable(),
  description: z.string().trim().min(3, 'Description must be at least 3 characters').max(500),
  referenceType: z.string().trim().max(64).optional().nullable(),
  referenceId: z.string().trim().max(128).optional().nullable(),
  submitForApproval: z.boolean().default(true),
  lines: z.array(journalLineInputSchema).min(2, 'Journal entry requires at least 2 lines').max(100),
});
export type CreateManualJournalInput = z.infer<typeof createManualJournalSchema>;

export const rejectJournalSchema = z.object({
  reason: z.string().trim().min(3, 'Rejection reason is required').max(255),
});
export type RejectJournalInput = z.infer<typeof rejectJournalSchema>;

export const reverseJournalSchema = z.object({
  reversalDate: z.coerce.date().optional(),
  reason: z.string().trim().min(3, 'Reversal reason is required').max(255),
});
export type ReverseJournalInput = z.infer<typeof reverseJournalSchema>;

export const journalEntryQuerySchema = offsetPaginationSchema.extend({
  status: z.nativeEnum(JournalEntryStatus).optional(),
  source: z.nativeEnum(JournalEntrySource).optional(),
  branchId: z.string().uuid().optional(),
  accountId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  search: z.string().trim().optional(),
});
export type JournalEntryQueryInput = z.infer<typeof journalEntryQuerySchema>;

export const closeAccountingPeriodSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
  notes: z.string().trim().max(500).optional().nullable(),
});
export type CloseAccountingPeriodInput = z.infer<typeof closeAccountingPeriodSchema>;

export const trialBalanceQuerySchema = z.object({
  startDate: z.coerce.date().optional(),
  asOfDate: z.coerce.date().optional(),
  branchId: z.string().uuid().optional(),
  includeZero: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .default('false'),
});
export type TrialBalanceQueryInput = z.infer<typeof trialBalanceQuerySchema>;

export const generalLedgerQuerySchema = offsetPaginationSchema.extend({
  accountId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type GeneralLedgerQueryInput = z.infer<typeof generalLedgerQuerySchema>;

export const accountingReportDateRangeSchema = z.object({
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  branchId: z.string().uuid().optional(),
});
export type AccountingReportDateRangeInput = z.infer<typeof accountingReportDateRangeSchema>;

export const balanceSheetQuerySchema = z.object({
  asOfDate: z.coerce.date().optional(),
  branchId: z.string().uuid().optional(),
});
export type BalanceSheetQueryInput = z.infer<typeof balanceSheetQuerySchema>;

export const importBankStatementSchema = z.object({
  moneyAccountId: z.string().uuid('Invalid money account ID'),
  statementName: z.string().trim().min(1, 'Statement name is required').max(191),
  fileName: z.string().trim().min(1).max(255).default('statement.csv'),
  openingBalancePaisa: z.coerce.number().int('Opening balance must be integer paisa').default(0),
  csvContent: z.string().min(1, 'CSV content is required').max(2_000_000),
});
export type ImportBankStatementInput = z.infer<typeof importBankStatementSchema>;

export const matchBankStatementLineSchema = z.object({
  action: z.enum(['MATCH', 'EXCLUDE']),
  accountTransactionId: z.string().uuid().optional(),
  notes: z.string().trim().max(255).optional().nullable(),
});
export type MatchBankStatementLineInput = z.infer<typeof matchBankStatementLineSchema>;

export const recordBankAdjustmentSchema = z.object({
  chartAccountId: z.string().uuid('Invalid chart account ID'),
  description: z.string().trim().min(3).max(255),
  entryDate: z.coerce.date().optional(),
});
export type RecordBankAdjustmentInput = z.infer<typeof recordBankAdjustmentSchema>;

export const completeBankReconciliationSchema = z.object({
  notes: z.string().trim().max(500).optional().nullable(),
});
export type CompleteBankReconciliationInput = z.infer<typeof completeBankReconciliationSchema>;

// ================= PURE ACCOUNTING HELPERS =================

export function getNormalBalanceForAccountType(type: ChartAccountType): NormalBalance {
  switch (type) {
    case ChartAccountType.ASSET:
    case ChartAccountType.EXPENSE:
      return NormalBalance.DEBIT;
    case ChartAccountType.LIABILITY:
    case ChartAccountType.EQUITY:
    case ChartAccountType.REVENUE:
      return NormalBalance.CREDIT;
  }
}

export interface BalancedValidationResult {
  totalDebitPaisa: number;
  totalCreditPaisa: number;
  isBalanced: boolean;
}

/**
 * Validates that journal lines are non-empty, strictly positive on one side per line,
 * expressed in integer paisa, and sum to equal debits and credits.
 */
export function validateBalancedJournalLines(
  lines: ReadonlyArray<{ debitPaisa: number; creditPaisa: number }>,
): BalancedValidationResult {
  if (lines.length < 2) {
    throw new Error('Journal entry must contain at least 2 lines');
  }

  let totalDebitPaisa = 0;
  let totalCreditPaisa = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    assertIntegerPaisa(line.debitPaisa, `lines[${i}].debitPaisa`);
    assertIntegerPaisa(line.creditPaisa, `lines[${i}].creditPaisa`);

    if (line.debitPaisa < 0 || line.creditPaisa < 0) {
      throw new Error(`Journal line ${i + 1} cannot have negative amounts`);
    }
    if ((line.debitPaisa > 0 && line.creditPaisa > 0) || (line.debitPaisa === 0 && line.creditPaisa === 0)) {
      throw new Error(`Journal line ${i + 1} must have exactly one positive debit or credit amount`);
    }

    totalDebitPaisa += line.debitPaisa;
    totalCreditPaisa += line.creditPaisa;
  }

  if (totalDebitPaisa <= 0 || totalDebitPaisa !== totalCreditPaisa) {
    throw new Error(
      `Journal entry is unbalanced: debits (${totalDebitPaisa}) != credits (${totalCreditPaisa})`,
    );
  }

  return {
    totalDebitPaisa,
    totalCreditPaisa,
    isBalanced: true,
  };
}

export interface TrialBalanceAccountInput {
  accountId: string;
  code: string;
  name: string;
  type: ChartAccountType;
  normalBalance: NormalBalance;
  debitPaisa: number;
  creditPaisa: number;
}

export interface TrialBalanceRow extends TrialBalanceAccountInput {
  netBalancePaisa: number;
  closingDebitPaisa: number;
  closingCreditPaisa: number;
}

export interface TrialBalanceSummary {
  rows: TrialBalanceRow[];
  totalDebitsPaisa: number;
  totalCreditsPaisa: number;
  totalClosingDebitPaisa: number;
  totalClosingCreditPaisa: number;
  isBalanced: boolean;
}

export function computeTrialBalance(
  accounts: readonly TrialBalanceAccountInput[],
  includeZero = false,
): TrialBalanceSummary {
  let totalDebitsPaisa = 0;
  let totalCreditsPaisa = 0;
  let totalClosingDebitPaisa = 0;
  let totalClosingCreditPaisa = 0;

  const rows: TrialBalanceRow[] = [];

  for (const acc of accounts) {
    assertIntegerPaisa(acc.debitPaisa, `${acc.code}.debitPaisa`);
    assertIntegerPaisa(acc.creditPaisa, `${acc.code}.creditPaisa`);

    const rawNet = acc.debitPaisa - acc.creditPaisa;
    const closingDebitPaisa = rawNet > 0 ? rawNet : 0;
    const closingCreditPaisa = rawNet < 0 ? -rawNet : 0;
    const netBalancePaisa =
      acc.normalBalance === NormalBalance.DEBIT
        ? acc.debitPaisa - acc.creditPaisa
        : acc.creditPaisa - acc.debitPaisa;

    totalDebitsPaisa += acc.debitPaisa;
    totalCreditsPaisa += acc.creditPaisa;
    totalClosingDebitPaisa += closingDebitPaisa;
    totalClosingCreditPaisa += closingCreditPaisa;

    if (!includeZero && acc.debitPaisa === 0 && acc.creditPaisa === 0) {
      continue;
    }

    rows.push({
      ...acc,
      netBalancePaisa,
      closingDebitPaisa,
      closingCreditPaisa,
    });
  }

  return {
    rows,
    totalDebitsPaisa,
    totalCreditsPaisa,
    totalClosingDebitPaisa,
    totalClosingCreditPaisa,
    isBalanced:
      totalDebitsPaisa === totalCreditsPaisa &&
      totalClosingDebitPaisa === totalClosingCreditPaisa,
  };
}

export interface ParsedBankStatementLine {
  lineNumber: number;
  txDate: Date;
  description: string;
  reference: string | null;
  debitPaisa: number;
  creditPaisa: number;
  balancePaisa: number | null;
}

function splitCsvRow(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseMoneyCellToPaisa(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[৳$,\s]/g, '').trim();
  if (!cleaned || cleaned === '-') return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid monetary value "${raw}" in CSV`);
  }
  return Math.round(parsed * 100);
}

/**
 * Parses a CSV bank statement string into normalized bank statement lines in integer paisa.
 * Supports either (debit, credit) columns or a signed (amount) column.
 */
export function parseBankStatementCsv(csvContent: string): ParsedBankStatementLine[] {
  const stripped = csvContent.replace(/^\uFEFF/, '').trim();
  if (!stripped) {
    throw new Error('Bank statement CSV is empty');
  }

  const rawLines = stripped
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawLines.length < 2) {
    throw new Error('Bank statement CSV must include a header row and at least one transaction row');
  }

  const headers = splitCsvRow(rawLines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const idxDate = headers.findIndex((h) =>
    ['date', 'txdate', 'transactiondate', 'valuedate', 'postingdate'].includes(h),
  );
  const idxDesc = headers.findIndex((h) =>
    ['description', 'narration', 'memo', 'particulars', 'details'].includes(h),
  );
  const idxRef = headers.findIndex((h) => ['reference', 'ref', 'refno', 'chequeno', 'txid'].includes(h));
  const idxDebit = headers.findIndex((h) => ['debit', 'withdrawal', 'dr', 'outflow'].includes(h));
  const idxCredit = headers.findIndex((h) => ['credit', 'deposit', 'cr', 'inflow'].includes(h));
  const idxAmount = headers.findIndex((h) => ['amount', 'netamount'].includes(h));
  const idxBalance = headers.findIndex((h) => ['balance', 'runningbalance', 'closingbalance'].includes(h));

  if (idxDate === -1) {
    throw new Error('CSV header must include a Date column');
  }
  if (idxDebit === -1 && idxCredit === -1 && idxAmount === -1) {
    throw new Error('CSV header must include Debit/Credit columns or an Amount column');
  }

  const parsed: ParsedBankStatementLine[] = [];

  for (let i = 1; i < rawLines.length; i++) {
    const cols = splitCsvRow(rawLines[i]);
    const dateRaw = cols[idxDate];
    if (!dateRaw) {
      throw new Error(`Row ${i + 1}: missing transaction date`);
    }
    const txDate = new Date(dateRaw);
    if (Number.isNaN(txDate.getTime())) {
      throw new Error(`Row ${i + 1}: invalid date "${dateRaw}"`);
    }

    const description =
      idxDesc !== -1 && cols[idxDesc] ? cols[idxDesc].slice(0, 500) : `Bank transaction row ${i}`;
    const reference = idxRef !== -1 && cols[idxRef] ? cols[idxRef].slice(0, 128) : null;

    let debitPaisa = 0;
    let creditPaisa = 0;

    if (idxDebit !== -1 || idxCredit !== -1) {
      debitPaisa = Math.abs(parseMoneyCellToPaisa(idxDebit !== -1 ? cols[idxDebit] : undefined));
      creditPaisa = Math.abs(parseMoneyCellToPaisa(idxCredit !== -1 ? cols[idxCredit] : undefined));
    } else if (idxAmount !== -1) {
      const signed = parseMoneyCellToPaisa(cols[idxAmount]);
      if (signed >= 0) {
        creditPaisa = signed;
      } else {
        debitPaisa = -signed;
      }
    }

    if (debitPaisa === 0 && creditPaisa === 0) {
      throw new Error(`Row ${i + 1}: both debit and credit are zero`);
    }

    const balancePaisa =
      idxBalance !== -1 && cols[idxBalance] ? parseMoneyCellToPaisa(cols[idxBalance]) : null;

    parsed.push({
      lineNumber: i,
      txDate,
      description,
      reference,
      debitPaisa,
      creditPaisa,
      balancePaisa,
    });
  }

  return parsed;
}
