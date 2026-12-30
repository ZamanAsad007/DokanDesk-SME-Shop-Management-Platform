import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';
import { assertIntegerPaisa } from '../money/money.js';

export const MoneyAccountType = {
  CASH: 'CASH',
  BANK: 'BANK',
  MOBILE_MONEY: 'MOBILE_MONEY',
} as const;
export type MoneyAccountType = (typeof MoneyAccountType)[keyof typeof MoneyAccountType];

export const AccountTransactionType = {
  OPENING: 'OPENING',
  DEPOSIT: 'DEPOSIT',
  WITHDRAWAL: 'WITHDRAWAL',
  TRANSFER_IN: 'TRANSFER_IN',
  TRANSFER_OUT: 'TRANSFER_OUT',
  EXPENSE: 'EXPENSE',
  EXPENSE_REVERSAL: 'EXPENSE_REVERSAL',
  SALE_RECEIPT: 'SALE_RECEIPT',
  SALE_REFUND: 'SALE_REFUND',
  CUSTOMER_COLLECTION: 'CUSTOMER_COLLECTION',
  COD_REMITTANCE: 'COD_REMITTANCE',
  SUPPLIER_PAYMENT: 'SUPPLIER_PAYMENT',
  ADJUSTMENT: 'ADJUSTMENT',
} as const;
export type AccountTransactionType =
  (typeof AccountTransactionType)[keyof typeof AccountTransactionType];

export const AccountTransactionDirection = {
  INFLOW: 'INFLOW',
  OUTFLOW: 'OUTFLOW',
} as const;
export type AccountTransactionDirection =
  (typeof AccountTransactionDirection)[keyof typeof AccountTransactionDirection];

export const ExpenseStatus = {
  POSTED: 'POSTED',
  VOIDED: 'VOIDED',
} as const;
export type ExpenseStatus = (typeof ExpenseStatus)[keyof typeof ExpenseStatus];

// ================= MONEY ACCOUNTS =================

export const createMoneyAccountSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required').max(128),
  type: z.nativeEnum(MoneyAccountType),
  branchId: z.string().uuid('Invalid branch ID').optional().nullable(),
  provider: z.string().trim().max(64).optional().nullable(),
  accountNumber: z.string().trim().max(64).optional().nullable(),
  openingBalancePaisa: z.coerce
    .number()
    .int('Opening balance must be integer paisa')
    .nonnegative('Opening balance cannot be negative')
    .default(0),
  isDefault: z.boolean().default(false),
});
export type CreateMoneyAccountInput = z.infer<typeof createMoneyAccountSchema>;

export const updateMoneyAccountSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required').max(128).optional(),
  branchId: z.string().uuid('Invalid branch ID').optional().nullable(),
  provider: z.string().trim().max(64).optional().nullable(),
  accountNumber: z.string().trim().max(64).optional().nullable(),
  isDefault: z.boolean().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateMoneyAccountInput = z.infer<typeof updateMoneyAccountSchema>;

export const moneyAccountQuerySchema = z.object({
  type: z.nativeEnum(MoneyAccountType).optional(),
  branchId: z.string().uuid().optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type MoneyAccountQueryInput = z.infer<typeof moneyAccountQuerySchema>;

// ================= ACCOUNT TRANSACTIONS =================

export const createAccountTransactionSchema = z.object({
  type: z.enum([
    AccountTransactionType.DEPOSIT,
    AccountTransactionType.WITHDRAWAL,
    AccountTransactionType.ADJUSTMENT,
  ]),
  direction: z.nativeEnum(AccountTransactionDirection).optional(),
  amountPaisa: z.coerce
    .number()
    .int('Amount must be integer paisa')
    .positive('Amount must be greater than 0'),
  branchId: z.string().uuid().optional().nullable(),
  referenceType: z.string().trim().max(64).optional().nullable(),
  referenceId: z.string().trim().max(128).optional().nullable(),
  parentEntryId: z.string().uuid().optional().nullable(),
  occurredAt: z.coerce.date().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});
export type CreateAccountTransactionInput = z.infer<typeof createAccountTransactionSchema>;

export const accountTransactionQuerySchema = offsetPaginationSchema.extend({
  type: z.nativeEnum(AccountTransactionType).optional(),
  direction: z.nativeEnum(AccountTransactionDirection).optional(),
  branchId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type AccountTransactionQueryInput = z.infer<typeof accountTransactionQuerySchema>;

export const transferMoneyAccountsSchema = z
  .object({
    fromAccountId: z.string().uuid('Invalid source account ID'),
    toAccountId: z.string().uuid('Invalid destination account ID'),
    amountPaisa: z.coerce
      .number()
      .int('Transfer amount must be integer paisa')
      .positive('Transfer amount must be greater than 0'),
    branchId: z.string().uuid().optional().nullable(),
    occurredAt: z.coerce.date().optional(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .refine((data) => data.fromAccountId !== data.toAccountId, {
    message: 'Source and destination accounts must be different',
    path: ['toAccountId'],
  });
export type TransferMoneyAccountsInput = z.infer<typeof transferMoneyAccountsSchema>;

// ================= EXPENSE CATEGORIES & EXPENSES =================

export const createExpenseCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(128),
  description: z.string().trim().max(500).optional().nullable(),
});
export type CreateExpenseCategoryInput = z.infer<typeof createExpenseCategorySchema>;

export const updateExpenseCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(128).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
});
export type UpdateExpenseCategoryInput = z.infer<typeof updateExpenseCategorySchema>;

export const expenseCategoryQuerySchema = z.object({
  search: z.string().trim().optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type ExpenseCategoryQueryInput = z.infer<typeof expenseCategoryQuerySchema>;

export const createExpenseSchema = z.object({
  categoryId: z.string().uuid('Invalid expense category ID'),
  moneyAccountId: z.string().uuid('Invalid money account ID'),
  branchId: z.string().uuid('Invalid branch ID').optional().nullable(),
  expenseNumber: z.string().trim().max(64).optional(),
  title: z.string().trim().min(1, 'Expense title is required').max(191),
  amountPaisa: z.coerce
    .number()
    .int('Expense amount must be integer paisa')
    .positive('Expense amount must be greater than 0'),
  expenseDate: z.coerce.date().optional(),
  vendorName: z.string().trim().max(128).optional().nullable(),
  referenceNumber: z.string().trim().max(128).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export const voidExpenseSchema = z.object({
  reason: z.string().trim().min(3, 'Void reason must be at least 3 characters').max(255),
});
export type VoidExpenseInput = z.infer<typeof voidExpenseSchema>;

export const expenseQuerySchema = offsetPaginationSchema.extend({
  categoryId: z.string().uuid().optional(),
  moneyAccountId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  status: z.nativeEnum(ExpenseStatus).optional(),
  search: z.string().trim().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type ExpenseQueryInput = z.infer<typeof expenseQuerySchema>;

export const uploadExpenseAttachmentSchema = z.object({
  filename: z.string().trim().min(1, 'Filename is required').max(255),
  mimetype: z.string().trim().min(1, 'MIME type is required').max(128),
  base64Data: z.string().min(1, 'Attachment content is required'),
});
export type UploadExpenseAttachmentInput = z.infer<typeof uploadExpenseAttachmentSchema>;

// ================= CASH BOOK, DAY BOOK & P&L QUERIES =================

export const cashBookQuerySchema = offsetPaginationSchema.extend({
  accountId: z.string().uuid().optional(),
  accountType: z.nativeEnum(MoneyAccountType).optional(),
  branchId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type CashBookQueryInput = z.infer<typeof cashBookQuerySchema>;

export const dayBookQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
    .optional(),
  branchId: z.string().uuid().optional(),
});
export type DayBookQueryInput = z.infer<typeof dayBookQuerySchema>;

export const pnlQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type PnlQueryInput = z.infer<typeof pnlQuerySchema>;

// ================= PURE ACCOUNTS & P&L HELPERS =================

export interface SimplePnlInput {
  grossSalesPaisa: number;
  saleReturnsPaisa: number;
  vatCollectedPaisa: number;
  cogsPaisa: number;
  expensesPaisa: number;
}

export interface SimplePnlSummary {
  grossSalesPaisa: number;
  saleReturnsPaisa: number;
  netRevenuePaisa: number;
  vatCollectedPaisa: number;
  cogsPaisa: number;
  grossProfitPaisa: number;
  grossMarginPercent: number;
  expensesPaisa: number;
  netProfitPaisa: number;
  netMarginPercent: number;
}

/**
 * Computes Simple Profit & Loss purely in integer paisa.
 * netRevenue = grossSales (excl. VAT) - saleReturns (excl. VAT)
 * grossProfit = netRevenue - cogs
 * netProfit = grossProfit - operatingExpenses
 */
export function computeSimplePnl(input: SimplePnlInput): SimplePnlSummary {
  assertIntegerPaisa(input.grossSalesPaisa, 'grossSalesPaisa');
  assertIntegerPaisa(input.saleReturnsPaisa, 'saleReturnsPaisa');
  assertIntegerPaisa(input.vatCollectedPaisa, 'vatCollectedPaisa');
  assertIntegerPaisa(input.cogsPaisa, 'cogsPaisa');
  assertIntegerPaisa(input.expensesPaisa, 'expensesPaisa');

  const netRevenuePaisa = input.grossSalesPaisa - input.saleReturnsPaisa;
  const grossProfitPaisa = netRevenuePaisa - input.cogsPaisa;
  const netProfitPaisa = grossProfitPaisa - input.expensesPaisa;

  const grossMarginPercent =
    netRevenuePaisa > 0 ? Math.round((grossProfitPaisa / netRevenuePaisa) * 10000) / 100 : 0;
  const netMarginPercent =
    netRevenuePaisa > 0 ? Math.round((netProfitPaisa / netRevenuePaisa) * 10000) / 100 : 0;

  return {
    grossSalesPaisa: input.grossSalesPaisa,
    saleReturnsPaisa: input.saleReturnsPaisa,
    netRevenuePaisa,
    vatCollectedPaisa: input.vatCollectedPaisa,
    cogsPaisa: input.cogsPaisa,
    grossProfitPaisa,
    grossMarginPercent,
    expensesPaisa: input.expensesPaisa,
    netProfitPaisa,
    netMarginPercent,
  };
}

/**
 * Maps a payment method string to the default MoneyAccountType.
 */
export function mapPaymentMethodToAccountType(method: string): MoneyAccountType {
  switch (method.toUpperCase()) {
    case 'CASH':
      return MoneyAccountType.CASH;
    case 'MOBILE_MONEY':
      return MoneyAccountType.MOBILE_MONEY;
    case 'CARD':
    case 'BANK_TRANSFER':
    case 'CHEQUE':
    default:
      return MoneyAccountType.BANK;
  }
}
