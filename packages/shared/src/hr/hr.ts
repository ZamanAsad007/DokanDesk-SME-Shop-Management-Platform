import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';

export const EmploymentStatus = {
  ACTIVE: 'ACTIVE',
  ON_LEAVE: 'ON_LEAVE',
  INACTIVE: 'INACTIVE',
  TERMINATED: 'TERMINATED',
} as const;
export type EmploymentStatus = (typeof EmploymentStatus)[keyof typeof EmploymentStatus];

export const AttendanceStatus = {
  PRESENT: 'PRESENT',
  ABSENT: 'ABSENT',
  HALF_DAY: 'HALF_DAY',
  LATE: 'LATE',
  PAID_LEAVE: 'PAID_LEAVE',
  UNPAID_LEAVE: 'UNPAID_LEAVE',
  HOLIDAY: 'HOLIDAY',
} as const;
export type AttendanceStatus = (typeof AttendanceStatus)[keyof typeof AttendanceStatus];

export const AttendanceCheckInMethod = {
  MANUAL: 'MANUAL',
  KIOSK_PIN: 'KIOSK_PIN',
} as const;
export type AttendanceCheckInMethod =
  (typeof AttendanceCheckInMethod)[keyof typeof AttendanceCheckInMethod];

export const LeaveType = {
  CASUAL: 'CASUAL',
  SICK: 'SICK',
  ANNUAL: 'ANNUAL',
  UNPAID: 'UNPAID',
  OTHER: 'OTHER',
} as const;
export type LeaveType = (typeof LeaveType)[keyof typeof LeaveType];

export const LeaveStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
} as const;
export type LeaveStatus = (typeof LeaveStatus)[keyof typeof LeaveStatus];

export const AdvanceStatus = {
  PENDING: 'PENDING',
  DISBURSED: 'DISBURSED',
  RECOVERING: 'RECOVERING',
  SETTLED: 'SETTLED',
  CANCELLED: 'CANCELLED',
} as const;
export type AdvanceStatus = (typeof AdvanceStatus)[keyof typeof AdvanceStatus];

export const CommissionBasis = {
  SALES_REVENUE: 'SALES_REVENUE',
  GROSS_PROFIT: 'GROSS_PROFIT',
} as const;
export type CommissionBasis = (typeof CommissionBasis)[keyof typeof CommissionBasis];

export const PayrollRunStatus = {
  DRAFT: 'DRAFT',
  REVIEWED: 'REVIEWED',
  APPROVED: 'APPROVED',
  PAID: 'PAID',
  CANCELLED: 'CANCELLED',
} as const;
export type PayrollRunStatus = (typeof PayrollRunStatus)[keyof typeof PayrollRunStatus];

// ================= PURE HR & PAYROLL CALCULATION HELPERS =================

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function roundDays2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes eligible days and payable days in a payroll month considering
 * join/termination dates, unpaid absences, half-days, and unpaid leave.
 */
export function computePayableDaysForMonth(params: {
  year: number;
  month: number;
  joinedAt: Date;
  terminatedAt?: Date | null;
  absentDays?: number;
  halfDays?: number;
  unpaidLeaveDays?: number;
}): {
  totalDaysInMonth: number;
  eligibleDays: number;
  payableDays: number;
} {
  const totalDaysInMonth = getDaysInMonth(params.year, params.month);
  const monthStart = Date.UTC(params.year, params.month - 1, 1);
  const monthEnd = Date.UTC(params.year, params.month - 1, totalDaysInMonth);

  const joinUtc = Date.UTC(
    params.joinedAt.getUTCFullYear(),
    params.joinedAt.getUTCMonth(),
    params.joinedAt.getUTCDate(),
  );
  const termUtc = params.terminatedAt
    ? Date.UTC(
        params.terminatedAt.getUTCFullYear(),
        params.terminatedAt.getUTCMonth(),
        params.terminatedAt.getUTCDate(),
      )
    : monthEnd;

  const effectiveStart = Math.max(monthStart, joinUtc);
  const effectiveEnd = Math.min(monthEnd, termUtc);

  let eligibleDays = 0;
  if (effectiveEnd >= effectiveStart) {
    eligibleDays = Math.floor((effectiveEnd - effectiveStart) / 86_400_000) + 1;
  }

  const deductionDays =
    Math.max(0, params.absentDays ?? 0) +
    Math.max(0, params.unpaidLeaveDays ?? 0) +
    Math.max(0, params.halfDays ?? 0) * 0.5;

  const payableDays = roundDays2(Math.max(0, Math.min(eligibleDays, eligibleDays - deductionDays)));
  return {
    totalDaysInMonth,
    eligibleDays,
    payableDays,
  };
}

export interface ProratedSalaryResult {
  totalDaysInMonth: number;
  payableDays: number;
  fullGrossSalaryPaisa: number;
  proratedBasePaisa: number;
  proratedAllowancesPaisa: number;
  proratedGrossPaisa: number;
  prorationDeductionPaisa: number;
}

/**
 * Prorates monthly base salary and fixed allowances based on payableDays / totalDaysInMonth.
 * Guarantees proratedBasePaisa + proratedAllowancesPaisa === proratedGrossPaisa.
 */
export function computeProratedSalary(params: {
  baseSalaryPaisa: number;
  allowancesPaisa: number;
  totalDaysInMonth: number;
  payableDays: number;
}): ProratedSalaryResult {
  const base = Math.max(0, Math.round(params.baseSalaryPaisa));
  const allowances = Math.max(0, Math.round(params.allowancesPaisa));
  const fullGrossSalaryPaisa = base + allowances;

  if (params.totalDaysInMonth <= 0) {
    return {
      totalDaysInMonth: params.totalDaysInMonth,
      payableDays: 0,
      fullGrossSalaryPaisa,
      proratedBasePaisa: 0,
      proratedAllowancesPaisa: 0,
      proratedGrossPaisa: 0,
      prorationDeductionPaisa: fullGrossSalaryPaisa,
    };
  }

  const clampedDays = Math.max(0, Math.min(params.totalDaysInMonth, params.payableDays));
  if (clampedDays === params.totalDaysInMonth) {
    return {
      totalDaysInMonth: params.totalDaysInMonth,
      payableDays: clampedDays,
      fullGrossSalaryPaisa,
      proratedBasePaisa: base,
      proratedAllowancesPaisa: allowances,
      proratedGrossPaisa: fullGrossSalaryPaisa,
      prorationDeductionPaisa: 0,
    };
  }

  const proratedGrossPaisa = Math.round(
    (fullGrossSalaryPaisa * clampedDays) / params.totalDaysInMonth,
  );
  const proratedBasePaisa = Math.round((base * clampedDays) / params.totalDaysInMonth);
  const proratedAllowancesPaisa = Math.max(0, proratedGrossPaisa - proratedBasePaisa);

  return {
    totalDaysInMonth: params.totalDaysInMonth,
    payableDays: roundDays2(clampedDays),
    fullGrossSalaryPaisa,
    proratedBasePaisa,
    proratedAllowancesPaisa,
    proratedGrossPaisa,
    prorationDeductionPaisa: Math.max(0, fullGrossSalaryPaisa - proratedGrossPaisa),
  };
}

export interface AdvanceRecoveryItemInput {
  id: string;
  remainingPaisa: number;
  monthlyDeductionPaisa?: number | null;
}

export interface AdvanceRecoveryAllocation {
  advanceId: string;
  amountPaisa: number;
}

export interface AdvanceRecoveryResult {
  totalRecoveredPaisa: number;
  allocations: AdvanceRecoveryAllocation[];
}

/**
 * Allocates salary advance recoveries FIFO up to `maxRecoverablePaisa`
 * so net pay never becomes negative.
 */
export function computeAdvanceRecovery(params: {
  advances: AdvanceRecoveryItemInput[];
  maxRecoverablePaisa: number;
}): AdvanceRecoveryResult {
  let budget = Math.max(0, Math.round(params.maxRecoverablePaisa));
  const allocations: AdvanceRecoveryAllocation[] = [];
  let totalRecoveredPaisa = 0;

  for (const adv of params.advances) {
    if (budget <= 0) break;
    const remaining = Math.max(0, Math.round(adv.remainingPaisa));
    if (remaining <= 0) continue;

    const scheduled =
      adv.monthlyDeductionPaisa && adv.monthlyDeductionPaisa > 0
        ? Math.min(remaining, Math.round(adv.monthlyDeductionPaisa))
        : remaining;

    const recover = Math.min(scheduled, budget);
    if (recover > 0) {
      allocations.push({ advanceId: adv.id, amountPaisa: recover });
      totalRecoveredPaisa += recover;
      budget -= recover;
    }
  }

  return { totalRecoveredPaisa, allocations };
}

/**
 * Calculates sales-staff commission in integer paisa from sales revenue or gross profit.
 */
export function computeCommissionAmount(params: {
  basis: CommissionBasis;
  salesRevenuePaisa: number;
  grossProfitPaisa: number;
  ratePercent: number;
  minThresholdPaisa?: number;
  maxCapPaisa?: number | null;
  applyOnExcessOnly?: boolean;
}): number {
  const metric = Math.max(
    0,
    Math.round(
      params.basis === CommissionBasis.GROSS_PROFIT
        ? params.grossProfitPaisa
        : params.salesRevenuePaisa,
    ),
  );
  const threshold = Math.max(0, Math.round(params.minThresholdPaisa ?? 0));

  if (metric <= 0 || metric < threshold || params.ratePercent <= 0) {
    return 0;
  }

  const commissionableBase = params.applyOnExcessOnly ? Math.max(0, metric - threshold) : metric;
  let amount = Math.round((commissionableBase * params.ratePercent) / 100);

  if (params.maxCapPaisa !== null && params.maxCapPaisa !== undefined && params.maxCapPaisa >= 0) {
    amount = Math.min(amount, Math.round(params.maxCapPaisa));
  }

  return Math.max(0, amount);
}

export interface PayslipComputationResult {
  totalEarningsPaisa: number;
  taxDeductionPaisa: number;
  otherDeductionsPaisa: number;
  advanceRecoveryPaisa: number;
  advanceAllocations: AdvanceRecoveryAllocation[];
  totalDeductionsPaisa: number;
  netPayPaisa: number;
}

/**
 * Aggregates payslip earnings, fixed deductions, FIFO advance recovery, and net pay.
 */
export function computePayslipTotals(params: {
  proratedGrossPaisa: number;
  overtimePaisa?: number;
  bonusPaisa?: number;
  commissionPaisa?: number;
  taxDeductionPaisa?: number;
  otherDeductionsPaisa?: number;
  advances?: AdvanceRecoveryItemInput[];
}): PayslipComputationResult {
  const totalEarningsPaisa =
    Math.max(0, Math.round(params.proratedGrossPaisa)) +
    Math.max(0, Math.round(params.overtimePaisa ?? 0)) +
    Math.max(0, Math.round(params.bonusPaisa ?? 0)) +
    Math.max(0, Math.round(params.commissionPaisa ?? 0));

  const taxDeductionPaisa = Math.max(0, Math.round(params.taxDeductionPaisa ?? 0));
  const otherDeductionsPaisa = Math.max(0, Math.round(params.otherDeductionsPaisa ?? 0));
  const fixedDeductions = taxDeductionPaisa + otherDeductionsPaisa;
  const availableForAdvance = Math.max(0, totalEarningsPaisa - fixedDeductions);

  const recovery = computeAdvanceRecovery({
    advances: params.advances ?? [],
    maxRecoverablePaisa: availableForAdvance,
  });

  const totalDeductionsPaisa = fixedDeductions + recovery.totalRecoveredPaisa;
  const netPayPaisa = Math.max(0, totalEarningsPaisa - totalDeductionsPaisa);

  return {
    totalEarningsPaisa,
    taxDeductionPaisa,
    otherDeductionsPaisa,
    advanceRecoveryPaisa: recovery.totalRecoveredPaisa,
    advanceAllocations: recovery.allocations,
    totalDeductionsPaisa,
    netPayPaisa,
  };
}

// ================= ZOD SCHEMAS =================

export const salaryStructureInputSchema = z.object({
  effectiveFrom: z.coerce.date().optional(),
  baseSalaryPaisa: z.coerce.number().int().min(0).max(1_000_000_000),
  houseRentPaisa: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  transportAllowancePaisa: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  medicalAllowancePaisa: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  otherAllowancePaisa: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  taxDeductionPaisa: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  otherDeductionPaisa: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  overtimeHourlyRatePaisa: z.coerce.number().int().min(0).max(100_000_000).default(0),
  notes: z.string().trim().max(500).optional(),
});
export type SalaryStructureInput = z.infer<typeof salaryStructureInputSchema>;

export const createEmployeeSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  userId: z.string().uuid().optional().nullable(),
  employeeCode: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, 'Employee code may only contain letters, numbers, - and _')
    .optional(),
  name: z.string().trim().min(1).max(128),
  phone: z.string().trim().max(32).optional().nullable(),
  email: z.string().trim().email().max(191).optional().nullable(),
  designation: z.string().trim().min(1).max(128),
  department: z.string().trim().max(128).optional().nullable(),
  status: z.nativeEnum(EmploymentStatus).default(EmploymentStatus.ACTIVE),
  joinedAt: z.coerce.date().optional(),
  kioskPin: z
    .string()
    .trim()
    .regex(/^\d{4,8}$/, 'Kiosk PIN must be 4 to 8 digits')
    .optional(),
  notes: z.string().trim().max(2000).optional().nullable(),
  salaryStructure: salaryStructureInputSchema.optional(),
});
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

export const updateEmployeeSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  userId: z.string().uuid().optional().nullable(),
  name: z.string().trim().min(1).max(128).optional(),
  phone: z.string().trim().max(32).optional().nullable(),
  email: z.string().trim().email().max(191).optional().nullable(),
  designation: z.string().trim().min(1).max(128).optional(),
  department: z.string().trim().max(128).optional().nullable(),
  status: z.nativeEnum(EmploymentStatus).optional(),
  joinedAt: z.coerce.date().optional(),
  terminatedAt: z.coerce.date().optional().nullable(),
  kioskPin: z
    .string()
    .trim()
    .regex(/^\d{4,8}$/, 'Kiosk PIN must be 4 to 8 digits')
    .optional()
    .nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

export const employeeQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  status: z.nativeEnum(EmploymentStatus).optional(),
  search: z.string().trim().max(128).optional(),
});
export type EmployeeQueryInput = z.infer<typeof employeeQuerySchema>;

export const recordAttendanceSchema = z.object({
  employeeId: z.string().uuid(),
  branchId: z.string().uuid(),
  attendanceDate: z.coerce.date(),
  status: z.nativeEnum(AttendanceStatus),
  checkInAt: z.coerce.date().optional().nullable(),
  checkOutAt: z.coerce.date().optional().nullable(),
  workedMinutes: z.coerce.number().int().min(0).max(1440).optional(),
  overtimeMinutes: z.coerce.number().int().min(0).max(720).default(0),
  notes: z.string().trim().max(500).optional().nullable(),
});
export type RecordAttendanceInput = z.infer<typeof recordAttendanceSchema>;

export const kioskCheckInSchema = z.object({
  branchId: z.string().uuid(),
  employeeCode: z.string().trim().min(1).max(64),
  kioskPin: z.string().trim().regex(/^\d{4,8}$/, 'Kiosk PIN must be 4 to 8 digits'),
  action: z.enum(['CHECK_IN', 'CHECK_OUT']).default('CHECK_IN'),
  notes: z.string().trim().max(500).optional(),
});
export type KioskCheckInInput = z.infer<typeof kioskCheckInSchema>;

export const attendanceQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  employeeId: z.string().uuid().optional(),
  status: z.nativeEnum(AttendanceStatus).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type AttendanceQueryInput = z.infer<typeof attendanceQuerySchema>;

export const createLeaveSchema = z.object({
  employeeId: z.string().uuid(),
  leaveType: z.nativeEnum(LeaveType),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  isPaid: z.boolean().default(true),
  reason: z.string().trim().max(1000).optional(),
});
export type CreateLeaveInput = z.infer<typeof createLeaveSchema>;

export const decideLeaveSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  notes: z.string().trim().max(500).optional(),
});
export type DecideLeaveInput = z.infer<typeof decideLeaveSchema>;

export const leaveQuerySchema = offsetPaginationSchema.extend({
  employeeId: z.string().uuid().optional(),
  status: z.nativeEnum(LeaveStatus).optional(),
  leaveType: z.nativeEnum(LeaveType).optional(),
});
export type LeaveQueryInput = z.infer<typeof leaveQuerySchema>;

export const createSalaryAdvanceSchema = z.object({
  employeeId: z.string().uuid(),
  branchId: z.string().uuid().optional().nullable(),
  moneyAccountId: z.string().uuid().optional().nullable(),
  amountPaisa: z.coerce.number().int().positive().max(1_000_000_000),
  monthlyDeductionPaisa: z.coerce.number().int().positive().max(1_000_000_000).optional().nullable(),
  issuedAt: z.coerce.date().optional(),
  reason: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type CreateSalaryAdvanceInput = z.infer<typeof createSalaryAdvanceSchema>;

export const advanceQuerySchema = offsetPaginationSchema.extend({
  employeeId: z.string().uuid().optional(),
  status: z.nativeEnum(AdvanceStatus).optional(),
});
export type AdvanceQueryInput = z.infer<typeof advanceQuerySchema>;

export const createCommissionRuleSchema = z.object({
  name: z.string().trim().min(1).max(128),
  employeeId: z.string().uuid().optional().nullable(),
  basis: z.nativeEnum(CommissionBasis),
  ratePercent: z.coerce.number().positive().max(100),
  minThresholdPaisa: z.coerce.number().int().min(0).max(10_000_000_000).default(0),
  maxCapPaisa: z.coerce.number().int().positive().max(10_000_000_000).optional().nullable(),
  applyOnExcessOnly: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export type CreateCommissionRuleInput = z.infer<typeof createCommissionRuleSchema>;

export const updateCommissionRuleSchema = createCommissionRuleSchema.partial();
export type UpdateCommissionRuleInput = z.infer<typeof updateCommissionRuleSchema>;

export const createPayrollRunSchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100),
  month: z.coerce.number().int().min(1).max(12),
  branchId: z.string().uuid().optional().nullable(),
  employeeIds: z.array(z.string().uuid()).max(500).optional(),
  notes: z.string().trim().max(2000).optional(),
});
export type CreatePayrollRunInput = z.infer<typeof createPayrollRunSchema>;

export const payrollRunQuerySchema = offsetPaginationSchema.extend({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  branchId: z.string().uuid().optional(),
  status: z.nativeEnum(PayrollRunStatus).optional(),
});
export type PayrollRunQueryInput = z.infer<typeof payrollRunQuerySchema>;

export const updatePayslipAdjustmentSchema = z.object({
  bonusPaisa: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  otherDeductionsPaisa: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
});
export type UpdatePayslipAdjustmentInput = z.infer<typeof updatePayslipAdjustmentSchema>;

export const payPayrollRunSchema = z.object({
  moneyAccountId: z.string().uuid(),
  expenseCategoryId: z.string().uuid().optional(),
  paidAt: z.coerce.date().optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type PayPayrollRunInput = z.infer<typeof payPayrollRunSchema>;

export const payrollSummaryReportQuerySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  branchId: z.string().uuid().optional(),
});
export type PayrollSummaryReportQueryInput = z.infer<typeof payrollSummaryReportQuerySchema>;
