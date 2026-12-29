import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import argon2 from 'argon2';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  AdvanceStatus,
  AttendanceCheckInMethod,
  AttendanceStatus,
  CommissionBasis,
  EmploymentStatus,
  ExpenseStatus,
  LeaveStatus,
  PayrollRunStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { AccountingService } from '../accounting/accounting.service.js';
import { PayslipPdfService } from './services/payslip-pdf.service.js';
import {
  ApiErrorCode,
  computeCommissionAmount,
  computePayableDaysForMonth,
  computePayslipTotals,
  computeProratedSalary,
  getDaysInMonth,
  roundDays2,
} from '@dokandesk/shared';
import type {
  AdvanceQueryInput,
  AttendanceQueryInput,
  CreateCommissionRuleInput,
  CreateEmployeeInput,
  CreateLeaveInput,
  CreatePayrollRunInput,
  CreateSalaryAdvanceInput,
  DecideLeaveInput,
  EmployeeQueryInput,
  KioskCheckInInput,
  LeaveQueryInput,
  PayPayrollRunInput,
  PayrollRunQueryInput,
  PayrollSummaryReportQueryInput,
  RecordAttendanceInput,
  SalaryStructureInput,
  UpdateCommissionRuleInput,
  UpdateEmployeeInput,
  UpdatePayslipAdjustmentInput,
} from './dto/hr.dto.js';

const EMPLOYEE_INCLUDE = {
  branch: { select: { id: true, name: true, code: true } },
  user: { select: { id: true, name: true, email: true, role: true } },
  salary_structures: {
    where: { is_active: true },
    orderBy: { effective_from: 'desc' as const },
    take: 1,
  },
} satisfies Prisma.EmployeeInclude;

const PAYROLL_RUN_INCLUDE = {
  branch: { select: { id: true, name: true, code: true } },
  money_account: { select: { id: true, name: true, type: true } },
  expense: { select: { id: true, expense_number: true, amount_paisa: true, status: true } },
  payslips: {
    include: {
      employee: {
        select: {
          id: true,
          employee_code: true,
          name: true,
          designation: true,
          department: true,
          branch: { select: { id: true, name: true, code: true } },
        },
      },
    },
    orderBy: { employee: { name: 'asc' as const } },
  },
} satisfies Prisma.PayrollRunInclude;

function toUtcDateOnly(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

@Injectable()
export class HrService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AccountsService) private readonly accountsService: AccountsService,
    @Inject(PayslipPdfService) private readonly payslipPdfService: PayslipPdfService,
    @Inject(AccountingService) private readonly accountingService: AccountingService,
  ) {}

  private sanitizeEmployee<T extends { pin_hash?: string | null }>(emp: T) {
    const { pin_hash, ...rest } = emp;
    return {
      ...rest,
      has_kiosk_pin: Boolean(pin_hash),
    };
  }

  private async assertBranchBelongsToTenant(tenantId: string, branchId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenant_id: tenantId },
      select: { id: true, name: true, code: true },
    });
    if (!branch) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Branch not found for this tenant',
      });
    }
    return branch;
  }

  // ================= 1. EMPLOYEES & SALARY STRUCTURES =================

  async listEmployees(tenantId: string, query: EmployeeQueryInput) {
    const where: Prisma.EmployeeWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { employee_code: { contains: query.search, mode: 'insensitive' } },
              { designation: { contains: query.search, mode: 'insensitive' } },
              { phone: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.employee.count({ where }),
      this.prisma.employee.findMany({
        where,
        include: EMPLOYEE_INCLUDE,
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items: rows.map((e) => this.sanitizeEmployee(e)),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getEmployeeById(tenantId: string, employeeId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, tenant_id: tenantId },
      include: {
        ...EMPLOYEE_INCLUDE,
        salary_structures: { orderBy: { effective_from: 'desc' } },
      },
    });
    if (!employee) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Employee not found',
      });
    }
    return this.sanitizeEmployee(employee);
  }

  async createEmployee(tenantId: string, dto: CreateEmployeeInput) {
    if (dto.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, dto.branchId);
    }

    if (dto.userId) {
      const user = await this.prisma.user.findFirst({
        where: { id: dto.userId, tenant_id: tenantId },
        select: { id: true },
      });
      if (!user) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Linked login user not found for this tenant',
        });
      }
      const alreadyLinked = await this.prisma.employee.findFirst({
        where: { tenant_id: tenantId, user_id: dto.userId },
        select: { id: true },
      });
      if (alreadyLinked) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'This login user is already linked to another employee profile',
        });
      }
    }

    const pinHash = dto.kioskPin ? await argon2.hash(dto.kioskPin) : null;

    return await this.prisma.$transaction(async (tx) => {
      let code = dto.employeeCode?.trim().toUpperCase();
      if (!code) {
        const count = await tx.employee.count({ where: { tenant_id: tenantId } });
        code = `EMP-${String(count + 1).padStart(4, '0')}`;
      }

      const dupCode = await tx.employee.findFirst({
        where: { tenant_id: tenantId, employee_code: code },
        select: { id: true },
      });
      if (dupCode) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Employee code "${code}" already exists`,
        });
      }

      const employee = await tx.employee.create({
        data: {
          tenant_id: tenantId,
          branch_id: dto.branchId ?? null,
          user_id: dto.userId ?? null,
          employee_code: code,
          name: dto.name,
          phone: dto.phone ?? null,
          email: dto.email ?? null,
          designation: dto.designation,
          department: dto.department ?? null,
          status: dto.status,
          joined_at: toUtcDateOnly(dto.joinedAt ?? new Date()),
          pin_hash: pinHash,
          notes: dto.notes ?? null,
          ...(dto.salaryStructure
            ? {
                salary_structures: {
                  create: {
                    tenant_id: tenantId,
                    effective_from: toUtcDateOnly(dto.salaryStructure.effectiveFrom ?? new Date()),
                    base_salary_paisa: BigInt(dto.salaryStructure.baseSalaryPaisa),
                    house_rent_paisa: BigInt(dto.salaryStructure.houseRentPaisa),
                    transport_allowance_paisa: BigInt(dto.salaryStructure.transportAllowancePaisa),
                    medical_allowance_paisa: BigInt(dto.salaryStructure.medicalAllowancePaisa),
                    other_allowance_paisa: BigInt(dto.salaryStructure.otherAllowancePaisa),
                    tax_deduction_paisa: BigInt(dto.salaryStructure.taxDeductionPaisa),
                    other_deduction_paisa: BigInt(dto.salaryStructure.otherDeductionPaisa),
                    overtime_hourly_rate_paisa: BigInt(dto.salaryStructure.overtimeHourlyRatePaisa),
                    is_active: true,
                    notes: dto.salaryStructure.notes ?? null,
                  },
                },
              }
            : {}),
        },
        include: EMPLOYEE_INCLUDE,
      });

      return this.sanitizeEmployee(employee);
    });
  }

  async updateEmployee(tenantId: string, employeeId: string, dto: UpdateEmployeeInput) {
    const existing = await this.prisma.employee.findFirst({
      where: { id: employeeId, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Employee not found',
      });
    }

    if (dto.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, dto.branchId);
    }

    if (dto.userId && dto.userId !== existing.user_id) {
      const user = await this.prisma.user.findFirst({
        where: { id: dto.userId, tenant_id: tenantId },
        select: { id: true },
      });
      if (!user) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Linked login user not found for this tenant',
        });
      }
      const dup = await this.prisma.employee.findFirst({
        where: { tenant_id: tenantId, user_id: dto.userId, id: { not: employeeId } },
        select: { id: true },
      });
      if (dup) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'This login user is already linked to another employee',
        });
      }
    }

    const nextPinHash =
      dto.kioskPin === null
        ? null
        : dto.kioskPin
          ? await argon2.hash(dto.kioskPin)
          : undefined;

    const updated = await this.prisma.employee.update({
      where: { id: employeeId },
      data: {
        ...(dto.branchId !== undefined ? { branch_id: dto.branchId } : {}),
        ...(dto.userId !== undefined ? { user_id: dto.userId } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.email !== undefined ? { email: dto.email } : {}),
        ...(dto.designation !== undefined ? { designation: dto.designation } : {}),
        ...(dto.department !== undefined ? { department: dto.department } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.joinedAt !== undefined ? { joined_at: toUtcDateOnly(dto.joinedAt) } : {}),
        ...(dto.terminatedAt !== undefined
          ? { terminated_at: dto.terminatedAt ? toUtcDateOnly(dto.terminatedAt) : null }
          : {}),
        ...(nextPinHash !== undefined ? { pin_hash: nextPinHash } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
      },
      include: EMPLOYEE_INCLUDE,
    });

    return this.sanitizeEmployee(updated);
  }

  async setSalaryStructure(tenantId: string, employeeId: string, dto: SalaryStructureInput) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!employee) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Employee not found',
      });
    }

    return await this.prisma.$transaction(async (tx) => {
      await tx.salaryStructure.updateMany({
        where: { tenant_id: tenantId, employee_id: employeeId, is_active: true },
        data: { is_active: false },
      });

      return await tx.salaryStructure.create({
        data: {
          tenant_id: tenantId,
          employee_id: employeeId,
          effective_from: toUtcDateOnly(dto.effectiveFrom ?? new Date()),
          base_salary_paisa: BigInt(dto.baseSalaryPaisa),
          house_rent_paisa: BigInt(dto.houseRentPaisa),
          transport_allowance_paisa: BigInt(dto.transportAllowancePaisa),
          medical_allowance_paisa: BigInt(dto.medicalAllowancePaisa),
          other_allowance_paisa: BigInt(dto.otherAllowancePaisa),
          tax_deduction_paisa: BigInt(dto.taxDeductionPaisa),
          other_deduction_paisa: BigInt(dto.otherDeductionPaisa),
          overtime_hourly_rate_paisa: BigInt(dto.overtimeHourlyRatePaisa),
          is_active: true,
          notes: dto.notes ?? null,
        },
      });
    });
  }

  // ================= 2. ATTENDANCE & KIOSK PIN CHECK-IN =================

  async listAttendance(tenantId: string, query: AttendanceQueryInput) {
    const where: Prisma.AttendanceRecordWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.employeeId ? { employee_id: query.employeeId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.startDate || query.endDate
        ? {
            attendance_date: {
              ...(query.startDate ? { gte: toUtcDateOnly(query.startDate) } : {}),
              ...(query.endDate ? { lte: toUtcDateOnly(query.endDate) } : {}),
            },
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.attendanceRecord.count({ where }),
      this.prisma.attendanceRecord.findMany({
        where,
        include: {
          employee: { select: { id: true, employee_code: true, name: true, designation: true } },
          branch: { select: { id: true, name: true, code: true } },
        },
        orderBy: [{ attendance_date: 'desc' }, { created_at: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async recordAttendance(tenantId: string, userId: string, dto: RecordAttendanceInput) {
    await this.assertBranchBelongsToTenant(tenantId, dto.branchId);
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!employee) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Employee not found',
      });
    }

    const attDate = toUtcDateOnly(dto.attendanceDate);
    let workedMinutes = dto.workedMinutes ?? 0;
    if (dto.workedMinutes === undefined && dto.checkInAt && dto.checkOutAt) {
      workedMinutes = Math.max(
        0,
        Math.round((dto.checkOutAt.getTime() - dto.checkInAt.getTime()) / 60_000),
      );
    }

    return await this.prisma.attendanceRecord.upsert({
      where: {
        tenant_id_employee_id_attendance_date: {
          tenant_id: tenantId,
          employee_id: dto.employeeId,
          attendance_date: attDate,
        },
      },
      update: {
        branch_id: dto.branchId,
        status: dto.status,
        check_in_at: dto.checkInAt ?? null,
        check_out_at: dto.checkOutAt ?? null,
        check_in_method: AttendanceCheckInMethod.MANUAL,
        worked_minutes: workedMinutes,
        overtime_minutes: dto.overtimeMinutes,
        notes: dto.notes ?? null,
        recorded_by: userId,
      },
      create: {
        tenant_id: tenantId,
        employee_id: dto.employeeId,
        branch_id: dto.branchId,
        attendance_date: attDate,
        status: dto.status,
        check_in_at: dto.checkInAt ?? null,
        check_out_at: dto.checkOutAt ?? null,
        check_in_method: AttendanceCheckInMethod.MANUAL,
        worked_minutes: workedMinutes,
        overtime_minutes: dto.overtimeMinutes,
        notes: dto.notes ?? null,
        recorded_by: userId,
      },
      include: {
        employee: { select: { id: true, employee_code: true, name: true, designation: true } },
        branch: { select: { id: true, name: true, code: true } },
      },
    });
  }

  async kioskCheckIn(tenantId: string, dto: KioskCheckInInput) {
    await this.assertBranchBelongsToTenant(tenantId, dto.branchId);
    const code = dto.employeeCode.trim().toUpperCase();

    const employee = await this.prisma.employee.findFirst({
      where: { tenant_id: tenantId, employee_code: code },
    });

    if (!employee || !employee.pin_hash) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid employee code or kiosk PIN',
      });
    }

    if (
      employee.status === EmploymentStatus.INACTIVE ||
      employee.status === EmploymentStatus.TERMINATED
    ) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Employee is not active',
      });
    }

    const pinValid = await argon2.verify(employee.pin_hash, dto.kioskPin);
    if (!pinValid) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Invalid employee code or kiosk PIN',
      });
    }

    const now = new Date();
    const today = toUtcDateOnly(now);

    const existing = await this.prisma.attendanceRecord.findUnique({
      where: {
        tenant_id_employee_id_attendance_date: {
          tenant_id: tenantId,
          employee_id: employee.id,
          attendance_date: today,
        },
      },
    });

    if (dto.action === 'CHECK_IN') {
      if (existing && existing.check_in_at) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `${employee.name} is already checked in today`,
        });
      }

      return await this.prisma.attendanceRecord.upsert({
        where: {
          tenant_id_employee_id_attendance_date: {
            tenant_id: tenantId,
            employee_id: employee.id,
            attendance_date: today,
          },
        },
        update: {
          branch_id: dto.branchId,
          status: AttendanceStatus.PRESENT,
          check_in_at: now,
          check_in_method: AttendanceCheckInMethod.KIOSK_PIN,
          notes: dto.notes ?? existing?.notes ?? null,
        },
        create: {
          tenant_id: tenantId,
          employee_id: employee.id,
          branch_id: dto.branchId,
          attendance_date: today,
          status: AttendanceStatus.PRESENT,
          check_in_at: now,
          check_in_method: AttendanceCheckInMethod.KIOSK_PIN,
          notes: dto.notes ?? null,
        },
        include: {
          employee: { select: { id: true, employee_code: true, name: true, designation: true } },
          branch: { select: { id: true, name: true, code: true } },
        },
      });
    }

    // CHECK_OUT
    if (!existing || !existing.check_in_at) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `${employee.name} has not checked in today`,
      });
    }
    if (existing.check_out_at) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `${employee.name} has already checked out today`,
      });
    }

    const workedMinutes = Math.max(
      0,
      Math.round((now.getTime() - existing.check_in_at.getTime()) / 60_000),
    );
    const overtimeMinutes = Math.max(0, workedMinutes - 480);

    return await this.prisma.attendanceRecord.update({
      where: { id: existing.id },
      data: {
        check_out_at: now,
        worked_minutes: workedMinutes,
        overtime_minutes: Math.max(existing.overtime_minutes, overtimeMinutes),
        notes: dto.notes ?? existing.notes,
      },
      include: {
        employee: { select: { id: true, employee_code: true, name: true, designation: true } },
        branch: { select: { id: true, name: true, code: true } },
      },
    });
  }

  // ================= 3. LEAVE RECORDS =================

  async listLeaves(tenantId: string, query: LeaveQueryInput) {
    const where: Prisma.LeaveRecordWhereInput = {
      tenant_id: tenantId,
      ...(query.employeeId ? { employee_id: query.employeeId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.leaveType ? { leave_type: query.leaveType } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.leaveRecord.count({ where }),
      this.prisma.leaveRecord.findMany({
        where,
        include: {
          employee: { select: { id: true, employee_code: true, name: true, designation: true } },
        },
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async createLeave(tenantId: string, userId: string, dto: CreateLeaveInput) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!employee) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Employee not found',
      });
    }

    const start = toUtcDateOnly(dto.startDate);
    const end = toUtcDateOnly(dto.endDate);
    if (end < start) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Leave end date cannot be before start date',
      });
    }

    const totalDays = Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
    const isPaid = dto.leaveType === 'UNPAID' ? false : dto.isPaid;

    return await this.prisma.leaveRecord.create({
      data: {
        tenant_id: tenantId,
        employee_id: dto.employeeId,
        leave_type: dto.leaveType,
        status: LeaveStatus.PENDING,
        start_date: start,
        end_date: end,
        total_days: new Prisma.Decimal(totalDays),
        is_paid: isPaid,
        reason: dto.reason ?? null,
        created_by: userId,
      },
      include: {
        employee: { select: { id: true, employee_code: true, name: true, designation: true } },
      },
    });
  }

  async decideLeave(tenantId: string, userId: string, leaveId: string, dto: DecideLeaveInput) {
    return await this.prisma.$transaction(async (tx) => {
      const leave = await tx.leaveRecord.findFirst({
        where: { id: leaveId, tenant_id: tenantId },
        include: { employee: { select: { id: true, branch_id: true } } },
      });
      if (!leave) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Leave record not found',
        });
      }
      if (leave.status !== LeaveStatus.PENDING) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Leave record is already ${leave.status}`,
        });
      }

      const updated = await tx.leaveRecord.update({
        where: { id: leaveId },
        data: {
          status: dto.decision === 'APPROVED' ? LeaveStatus.APPROVED : LeaveStatus.REJECTED,
          decision_notes: dto.notes ?? null,
          approved_by: userId,
          approved_at: new Date(),
        },
        include: {
          employee: { select: { id: true, employee_code: true, name: true, designation: true } },
        },
      });

      if (dto.decision === 'APPROVED') {
        let branchId = leave.employee.branch_id;
        if (!branchId) {
          const fallbackBranch = await tx.branch.findFirst({
            where: { tenant_id: tenantId },
            orderBy: { is_main: 'desc' },
            select: { id: true },
          });
          branchId = fallbackBranch?.id ?? null;
        }
        if (branchId) {
          const attStatus = leave.is_paid
            ? AttendanceStatus.PAID_LEAVE
            : AttendanceStatus.UNPAID_LEAVE;
          for (
            let t = leave.start_date.getTime();
            t <= leave.end_date.getTime();
            t += 86_400_000
          ) {
            const d = new Date(t);
            await tx.attendanceRecord.upsert({
              where: {
                tenant_id_employee_id_attendance_date: {
                  tenant_id: tenantId,
                  employee_id: leave.employee_id,
                  attendance_date: d,
                },
              },
              update: {
                status: attStatus,
                notes: `Leave approved (${leave.leave_type})`,
                recorded_by: userId,
              },
              create: {
                tenant_id: tenantId,
                employee_id: leave.employee_id,
                branch_id: branchId,
                attendance_date: d,
                status: attStatus,
                check_in_method: AttendanceCheckInMethod.MANUAL,
                notes: `Leave approved (${leave.leave_type})`,
                recorded_by: userId,
              },
            });
          }
        }
      }

      return updated;
    });
  }

  // ================= 4. SALARY ADVANCES =================

  async listAdvances(tenantId: string, query: AdvanceQueryInput) {
    const where: Prisma.SalaryAdvanceWhereInput = {
      tenant_id: tenantId,
      ...(query.employeeId ? { employee_id: query.employeeId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.salaryAdvance.count({ where }),
      this.prisma.salaryAdvance.findMany({
        where,
        include: {
          employee: { select: { id: true, employee_code: true, name: true, designation: true } },
          branch: { select: { id: true, name: true, code: true } },
          money_account: { select: { id: true, name: true, type: true } },
        },
        orderBy: { issued_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async createAdvance(tenantId: string, userId: string, dto: CreateSalaryAdvanceInput) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: dto.employeeId, tenant_id: tenantId },
      select: { id: true, name: true, branch_id: true },
    });
    if (!employee) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Employee not found',
      });
    }

    if (dto.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, dto.branchId);
    }

    return await this.prisma.$transaction(async (tx) => {
      const count = await tx.salaryAdvance.count({ where: { tenant_id: tenantId } });
      const advanceNumber = `ADV-${String(count + 1).padStart(5, '0')}`;
      const issuedAt = dto.issuedAt ?? new Date();

      const advance = await tx.salaryAdvance.create({
        data: {
          tenant_id: tenantId,
          employee_id: dto.employeeId,
          branch_id: dto.branchId ?? employee.branch_id ?? null,
          money_account_id: dto.moneyAccountId ?? null,
          advance_number: advanceNumber,
          amount_paisa: BigInt(dto.amountPaisa),
          recovered_paisa: 0n,
          remaining_paisa: BigInt(dto.amountPaisa),
          monthly_deduction_paisa: dto.monthlyDeductionPaisa
            ? BigInt(dto.monthlyDeductionPaisa)
            : null,
          status: AdvanceStatus.DISBURSED,
          issued_at: issuedAt,
          reason: dto.reason ?? null,
          notes: dto.notes ?? null,
          created_by: userId,
        },
        include: {
          employee: { select: { id: true, employee_code: true, name: true, designation: true } },
          branch: { select: { id: true, name: true, code: true } },
          money_account: { select: { id: true, name: true, type: true } },
        },
      });

      if (dto.moneyAccountId) {
        await this.accountsService.appendTransactionInternal(tx, {
          tenantId,
          accountId: dto.moneyAccountId,
          branchId: advance.branch_id,
          type: AccountTransactionType.WITHDRAWAL,
          direction: AccountTransactionDirection.OUTFLOW,
          amountPaisa: dto.amountPaisa,
          referenceType: 'SALARY_ADVANCE',
          referenceId: advance.id,
          notes: `Salary advance ${advanceNumber} for ${employee.name}`,
          occurredAt: issuedAt,
          userId,
          disallowNegative: false,
        });

        if (advance.money_account) {
          await this.accountingService.autoPostSalaryAdvanceInternal(tx, {
            tenantId,
            branchId: advance.branch_id,
            advanceId: advance.id,
            advanceNumber,
            employeeName: employee.name,
            moneyAccountType: advance.money_account.type,
            issuedAt,
            amountPaisa: dto.amountPaisa,
            userId,
          });
        }
      }

      return advance;
    });
  }

  // ================= 5. COMMISSION RULES =================

  async listCommissionRules(tenantId: string) {
    return await this.prisma.commissionRule.findMany({
      where: { tenant_id: tenantId },
      include: {
        employee: { select: { id: true, employee_code: true, name: true, designation: true } },
      },
      orderBy: { created_at: 'desc' },
    });
  }

  async createCommissionRule(tenantId: string, dto: CreateCommissionRuleInput) {
    if (dto.employeeId) {
      const emp = await this.prisma.employee.findFirst({
        where: { id: dto.employeeId, tenant_id: tenantId },
        select: { id: true },
      });
      if (!emp) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Employee not found for this tenant',
        });
      }
    }

    return await this.prisma.commissionRule.create({
      data: {
        tenant_id: tenantId,
        employee_id: dto.employeeId ?? null,
        name: dto.name,
        basis: dto.basis,
        rate_percent: new Prisma.Decimal(dto.ratePercent),
        min_threshold_paisa: BigInt(dto.minThresholdPaisa),
        max_cap_paisa: dto.maxCapPaisa ? BigInt(dto.maxCapPaisa) : null,
        apply_on_excess_only: dto.applyOnExcessOnly,
        is_active: dto.isActive,
      },
      include: {
        employee: { select: { id: true, employee_code: true, name: true, designation: true } },
      },
    });
  }

  async updateCommissionRule(tenantId: string, ruleId: string, dto: UpdateCommissionRuleInput) {
    const existing = await this.prisma.commissionRule.findFirst({
      where: { id: ruleId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Commission rule not found',
      });
    }

    return await this.prisma.commissionRule.update({
      where: { id: ruleId },
      data: {
        ...(dto.employeeId !== undefined ? { employee_id: dto.employeeId } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.basis !== undefined ? { basis: dto.basis } : {}),
        ...(dto.ratePercent !== undefined ? { rate_percent: new Prisma.Decimal(dto.ratePercent) } : {}),
        ...(dto.minThresholdPaisa !== undefined
          ? { min_threshold_paisa: BigInt(dto.minThresholdPaisa) }
          : {}),
        ...(dto.maxCapPaisa !== undefined
          ? { max_cap_paisa: dto.maxCapPaisa ? BigInt(dto.maxCapPaisa) : null }
          : {}),
        ...(dto.applyOnExcessOnly !== undefined
          ? { apply_on_excess_only: dto.applyOnExcessOnly }
          : {}),
        ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
      },
      include: {
        employee: { select: { id: true, employee_code: true, name: true, designation: true } },
      },
    });
  }

  async deleteCommissionRule(tenantId: string, ruleId: string) {
    const existing = await this.prisma.commissionRule.findFirst({
      where: { id: ruleId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Commission rule not found',
      });
    }
    await this.prisma.commissionRule.delete({ where: { id: ruleId } });
    return { deleted: true };
  }

  // ================= 6. MONTHLY PAYROLL RUNS & PAYSLIPS =================

  async listPayrollRuns(tenantId: string, query: PayrollRunQueryInput) {
    const where: Prisma.PayrollRunWhereInput = {
      tenant_id: tenantId,
      ...(query.year ? { year: query.year } : {}),
      ...(query.month ? { month: query.month } : {}),
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.payrollRun.count({ where }),
      this.prisma.payrollRun.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          money_account: { select: { id: true, name: true, type: true } },
          expense: { select: { id: true, expense_number: true } },
        },
        orderBy: [{ year: 'desc' }, { month: 'desc' }, { created_at: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getPayrollRunById(tenantId: string, runId: string) {
    const run = await this.prisma.payrollRun.findFirst({
      where: { id: runId, tenant_id: tenantId },
      include: PAYROLL_RUN_INCLUDE,
    });
    if (!run) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Payroll run not found',
      });
    }
    return run;
  }

  async createPayrollRun(tenantId: string, userId: string, dto: CreatePayrollRunInput) {
    if (dto.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, dto.branchId);
    }

    const totalDaysInMonth = getDaysInMonth(dto.year, dto.month);
    const monthStart = new Date(Date.UTC(dto.year, dto.month - 1, 1, 0, 0, 0, 0));
    const monthEnd = new Date(Date.UTC(dto.year, dto.month - 1, totalDaysInMonth, 23, 59, 59, 999));
    const monthStartDateOnly = new Date(Date.UTC(dto.year, dto.month - 1, 1));
    const monthEndDateOnly = new Date(Date.UTC(dto.year, dto.month - 1, totalDaysInMonth));

    return await this.prisma.$transaction(async (tx) => {
      const employees = await tx.employee.findMany({
        where: {
          tenant_id: tenantId,
          ...(dto.branchId ? { branch_id: dto.branchId } : {}),
          ...(dto.employeeIds && dto.employeeIds.length > 0 ? { id: { in: dto.employeeIds } } : {}),
          joined_at: { lte: monthEndDateOnly },
          OR: [{ terminated_at: null }, { terminated_at: { gte: monthStartDateOnly } }],
          status: { not: EmploymentStatus.INACTIVE },
        },
        include: {
          salary_structures: {
            where: { is_active: true },
            orderBy: { effective_from: 'desc' },
            take: 1,
          },
          attendance_records: {
            where: {
              attendance_date: { gte: monthStartDateOnly, lte: monthEndDateOnly },
            },
          },
          salary_advances: {
            where: {
              status: { in: [AdvanceStatus.DISBURSED, AdvanceStatus.RECOVERING] },
              remaining_paisa: { gt: 0n },
            },
            orderBy: { issued_at: 'asc' },
          },
        },
        orderBy: { name: 'asc' },
      });

      const eligibleEmployees = employees.filter((e) => e.salary_structures.length > 0);
      if (eligibleEmployees.length === 0) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'No active employees with an active salary structure found for this period',
        });
      }

      // Compute sales revenue & gross profit per linked user_id in this month
      const linkedUserIds = eligibleEmployees
        .map((e) => e.user_id)
        .filter((id): id is string => Boolean(id));

      const salesStatsMap = new Map<string, { revenuePaisa: number; profitPaisa: number }>();
      if (linkedUserIds.length > 0) {
        const salesRows = await tx.$queryRaw<
          Array<{
            cashier_id: string;
            net_revenue_paisa: string;
            cogs_paisa: string;
          }>
        >`
          SELECT
            s.cashier_id,
            COALESCE(SUM(
              CASE WHEN si.quantity > 0
                THEN ROUND((si.total_paisa - si.vat_paisa) * ((si.quantity - si.returned_quantity) / si.quantity))
                ELSE 0
              END
            ), 0)::bigint AS net_revenue_paisa,
            COALESCE(SUM(ROUND((si.quantity - si.returned_quantity) * si.unit_cost_paisa)), 0)::bigint AS cogs_paisa
          FROM sale_items si
          INNER JOIN sales s ON s.id = si.sale_id
          WHERE si.tenant_id = ${tenantId}::uuid
            AND s.tenant_id = ${tenantId}::uuid
            AND s.status <> 'VOIDED'
            AND s.created_at >= ${monthStart}::timestamptz
            AND s.created_at <= ${monthEnd}::timestamptz
            AND s.cashier_id = ANY(${linkedUserIds}::uuid[])
          GROUP BY s.cashier_id
        `;

        for (const r of salesRows) {
          const rev = Number(r.net_revenue_paisa ?? 0);
          const cogs = Number(r.cogs_paisa ?? 0);
          salesStatsMap.set(r.cashier_id, {
            revenuePaisa: rev,
            profitPaisa: rev - cogs,
          });
        }
      }

      const activeRules = await tx.commissionRule.findMany({
        where: { tenant_id: tenantId, is_active: true },
      });

      const runCount = await tx.payrollRun.count({
        where: { tenant_id: tenantId, year: dto.year, month: dto.month },
      });
      const periodKey = `${dto.year}${String(dto.month).padStart(2, '0')}`;
      const runNumber = `PAY-${periodKey}-${String(runCount + 1).padStart(3, '0')}`;

      const payslipInputs: Array<Prisma.PayslipCreateWithoutPayroll_runInput> = [];

      let totalGrossPaisa = 0;
      let totalCommissionPaisa = 0;
      let totalDeductionsPaisa = 0;
      let totalAdvanceRecoveryPaisa = 0;
      let totalNetPaisa = 0;

      for (let idx = 0; idx < eligibleEmployees.length; idx++) {
        const emp = eligibleEmployees[idx];
        const structure = emp.salary_structures[0];

        let presentDays = 0;
        let absentDays = 0;
        let halfDays = 0;
        let paidLeaveDays = 0;
        let unpaidLeaveDays = 0;
        let overtimeMinutes = 0;

        for (const rec of emp.attendance_records) {
          overtimeMinutes += rec.overtime_minutes;
          switch (rec.status) {
            case AttendanceStatus.PRESENT:
            case AttendanceStatus.LATE:
            case AttendanceStatus.HOLIDAY:
              presentDays += 1;
              break;
            case AttendanceStatus.HALF_DAY:
              presentDays += 0.5;
              halfDays += 1;
              break;
            case AttendanceStatus.ABSENT:
              absentDays += 1;
              break;
            case AttendanceStatus.PAID_LEAVE:
              paidLeaveDays += 1;
              break;
            case AttendanceStatus.UNPAID_LEAVE:
              unpaidLeaveDays += 1;
              break;
          }
        }

        const dayCalc = computePayableDaysForMonth({
          year: dto.year,
          month: dto.month,
          joinedAt: emp.joined_at,
          terminatedAt: emp.terminated_at,
          absentDays,
          halfDays,
          unpaidLeaveDays,
        });

        const baseSalaryPaisa = Number(structure.base_salary_paisa);
        const allowancesPaisa =
          Number(structure.house_rent_paisa) +
          Number(structure.transport_allowance_paisa) +
          Number(structure.medical_allowance_paisa) +
          Number(structure.other_allowance_paisa);

        const prorated = computeProratedSalary({
          baseSalaryPaisa,
          allowancesPaisa,
          totalDaysInMonth: dayCalc.totalDaysInMonth,
          payableDays: dayCalc.payableDays,
        });

        const overtimePaisa = Math.round(
          (overtimeMinutes / 60) * Number(structure.overtime_hourly_rate_paisa),
        );

        const salesStats = emp.user_id
          ? salesStatsMap.get(emp.user_id) ?? { revenuePaisa: 0, profitPaisa: 0 }
          : { revenuePaisa: 0, profitPaisa: 0 };

        // Apply employee-specific rules if any exist for this employee, otherwise global rules
        const empSpecificRules = activeRules.filter((r) => r.employee_id === emp.id);
        const applicableRules =
          empSpecificRules.length > 0
            ? empSpecificRules
            : activeRules.filter((r) => r.employee_id === null);

        const commissionPaisa = emp.user_id
          ? applicableRules.reduce(
              (sum, rule) =>
                sum +
                computeCommissionAmount({
                  basis: rule.basis as CommissionBasis,
                  salesRevenuePaisa: salesStats.revenuePaisa,
                  grossProfitPaisa: salesStats.profitPaisa,
                  ratePercent: Number(rule.rate_percent),
                  minThresholdPaisa: Number(rule.min_threshold_paisa),
                  maxCapPaisa: rule.max_cap_paisa ? Number(rule.max_cap_paisa) : null,
                  applyOnExcessOnly: rule.apply_on_excess_only,
                }),
              0,
            )
          : 0;

        const totals = computePayslipTotals({
          proratedGrossPaisa: prorated.proratedGrossPaisa,
          overtimePaisa,
          bonusPaisa: 0,
          commissionPaisa,
          taxDeductionPaisa: Number(structure.tax_deduction_paisa),
          otherDeductionsPaisa: Number(structure.other_deduction_paisa),
          advances: emp.salary_advances.map((a) => ({
            id: a.id,
            remainingPaisa: Number(a.remaining_paisa),
            monthlyDeductionPaisa: a.monthly_deduction_paisa
              ? Number(a.monthly_deduction_paisa)
              : null,
          })),
        });

        totalGrossPaisa += totals.totalEarningsPaisa;
        totalCommissionPaisa += commissionPaisa;
        totalDeductionsPaisa += totals.totalDeductionsPaisa;
        totalAdvanceRecoveryPaisa += totals.advanceRecoveryPaisa;
        totalNetPaisa += totals.netPayPaisa;

        payslipInputs.push({
          tenant: { connect: { id: tenantId } },
          employee: { connect: { id: emp.id } },
          payslip_number: `PS-${periodKey}-${String(runCount + 1).padStart(3, '0')}-${String(idx + 1).padStart(3, '0')}`,
          year: dto.year,
          month: dto.month,
          total_days_in_month: dayCalc.totalDaysInMonth,
          payable_days: new Prisma.Decimal(dayCalc.payableDays),
          present_days: new Prisma.Decimal(roundDays2(presentDays)),
          absent_days: new Prisma.Decimal(roundDays2(absentDays)),
          paid_leave_days: new Prisma.Decimal(roundDays2(paidLeaveDays)),
          unpaid_leave_days: new Prisma.Decimal(roundDays2(unpaidLeaveDays)),
          overtime_minutes: overtimeMinutes,
          base_salary_paisa: BigInt(baseSalaryPaisa),
          allowances_paisa: BigInt(allowancesPaisa),
          prorated_gross_paisa: BigInt(prorated.proratedGrossPaisa),
          overtime_paisa: BigInt(overtimePaisa),
          bonus_paisa: 0n,
          sales_revenue_paisa: BigInt(salesStats.revenuePaisa),
          gross_profit_paisa: BigInt(salesStats.profitPaisa),
          commission_paisa: BigInt(commissionPaisa),
          total_earnings_paisa: BigInt(totals.totalEarningsPaisa),
          tax_deduction_paisa: BigInt(totals.taxDeductionPaisa),
          other_deductions_paisa: BigInt(totals.otherDeductionsPaisa),
          advance_recovery_paisa: BigInt(totals.advanceRecoveryPaisa),
          total_deductions_paisa: BigInt(totals.totalDeductionsPaisa),
          net_pay_paisa: BigInt(totals.netPayPaisa),
          advance_allocations: totals.advanceAllocations as unknown as Prisma.InputJsonValue,
        });
      }

      return await tx.payrollRun.create({
        data: {
          tenant_id: tenantId,
          branch_id: dto.branchId ?? null,
          run_number: runNumber,
          year: dto.year,
          month: dto.month,
          status: PayrollRunStatus.DRAFT,
          total_employees: payslipInputs.length,
          total_gross_paisa: BigInt(totalGrossPaisa),
          total_commission_paisa: BigInt(totalCommissionPaisa),
          total_deductions_paisa: BigInt(totalDeductionsPaisa),
          total_advance_recovery_paisa: BigInt(totalAdvanceRecoveryPaisa),
          total_net_paisa: BigInt(totalNetPaisa),
          notes: dto.notes ?? null,
          created_by: userId,
          payslips: {
            create: payslipInputs,
          },
        },
        include: PAYROLL_RUN_INCLUDE,
      });
    });
  }

  async updatePayslipAdjustment(
    tenantId: string,
    payslipId: string,
    dto: UpdatePayslipAdjustmentInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const payslip = await tx.payslip.findFirst({
        where: { id: payslipId, tenant_id: tenantId },
        include: { payroll_run: true },
      });
      if (!payslip) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Payslip not found',
        });
      }
      if (
        payslip.payroll_run.status !== PayrollRunStatus.DRAFT &&
        payslip.payroll_run.status !== PayrollRunStatus.REVIEWED
      ) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot edit payslips in payroll run with status ${payslip.payroll_run.status}`,
        });
      }

      const advances = await tx.salaryAdvance.findMany({
        where: {
          tenant_id: tenantId,
          employee_id: payslip.employee_id,
          status: { in: [AdvanceStatus.DISBURSED, AdvanceStatus.RECOVERING] },
          remaining_paisa: { gt: 0n },
        },
        orderBy: { issued_at: 'asc' },
      });

      const bonusPaisa = dto.bonusPaisa ?? Number(payslip.bonus_paisa);
      const otherDeductionsPaisa =
        dto.otherDeductionsPaisa ?? Number(payslip.other_deductions_paisa);

      const totals = computePayslipTotals({
        proratedGrossPaisa: Number(payslip.prorated_gross_paisa),
        overtimePaisa: Number(payslip.overtime_paisa),
        bonusPaisa,
        commissionPaisa: Number(payslip.commission_paisa),
        taxDeductionPaisa: Number(payslip.tax_deduction_paisa),
        otherDeductionsPaisa,
        advances: advances.map((a) => ({
          id: a.id,
          remainingPaisa: Number(a.remaining_paisa),
          monthlyDeductionPaisa: a.monthly_deduction_paisa
            ? Number(a.monthly_deduction_paisa)
            : null,
        })),
      });

      await tx.payslip.update({
        where: { id: payslipId },
        data: {
          bonus_paisa: BigInt(bonusPaisa),
          other_deductions_paisa: BigInt(otherDeductionsPaisa),
          total_earnings_paisa: BigInt(totals.totalEarningsPaisa),
          advance_recovery_paisa: BigInt(totals.advanceRecoveryPaisa),
          total_deductions_paisa: BigInt(totals.totalDeductionsPaisa),
          net_pay_paisa: BigInt(totals.netPayPaisa),
          advance_allocations: totals.advanceAllocations as unknown as Prisma.InputJsonValue,
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        },
      });

      // Recalculate run totals
      const allSlips = await tx.payslip.findMany({
        where: { payroll_run_id: payslip.payroll_run_id },
      });
      await tx.payrollRun.update({
        where: { id: payslip.payroll_run_id },
        data: {
          total_gross_paisa: allSlips.reduce((s, p) => s + p.total_earnings_paisa, 0n),
          total_commission_paisa: allSlips.reduce((s, p) => s + p.commission_paisa, 0n),
          total_deductions_paisa: allSlips.reduce((s, p) => s + p.total_deductions_paisa, 0n),
          total_advance_recovery_paisa: allSlips.reduce((s, p) => s + p.advance_recovery_paisa, 0n),
          total_net_paisa: allSlips.reduce((s, p) => s + p.net_pay_paisa, 0n),
        },
      });

      return await tx.payrollRun.findFirstOrThrow({
        where: { id: payslip.payroll_run_id },
        include: PAYROLL_RUN_INCLUDE,
      });
    });
  }

  async reviewPayrollRun(tenantId: string, userId: string, runId: string) {
    const run = await this.prisma.payrollRun.findFirst({
      where: { id: runId, tenant_id: tenantId },
    });
    if (!run) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Payroll run not found',
      });
    }
    if (run.status !== PayrollRunStatus.DRAFT) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Only DRAFT payroll runs can be reviewed (current status: ${run.status})`,
      });
    }

    return await this.prisma.payrollRun.update({
      where: { id: runId },
      data: {
        status: PayrollRunStatus.REVIEWED,
        reviewed_by: userId,
        reviewed_at: new Date(),
      },
      include: PAYROLL_RUN_INCLUDE,
    });
  }

  async approvePayrollRun(tenantId: string, userId: string, runId: string) {
    const run = await this.prisma.payrollRun.findFirst({
      where: { id: runId, tenant_id: tenantId },
    });
    if (!run) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Payroll run not found',
      });
    }
    if (run.status !== PayrollRunStatus.DRAFT && run.status !== PayrollRunStatus.REVIEWED) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Cannot approve payroll run with status ${run.status}`,
      });
    }

    return await this.prisma.payrollRun.update({
      where: { id: runId },
      data: {
        status: PayrollRunStatus.APPROVED,
        approved_by: userId,
        approved_at: new Date(),
      },
      include: PAYROLL_RUN_INCLUDE,
    });
  }

  async payPayrollRun(tenantId: string, userId: string, runId: string, dto: PayPayrollRunInput) {
    return await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string; status: PayrollRunStatus }>>`
        SELECT id, status
        FROM payroll_runs
        WHERE id = ${runId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!locked) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Payroll run not found',
        });
      }
      if (locked.status !== PayrollRunStatus.APPROVED) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Only APPROVED payroll runs can be marked paid (current status: ${locked.status})`,
        });
      }

      const run = await tx.payrollRun.findFirstOrThrow({
        where: { id: runId, tenant_id: tenantId },
        include: { payslips: true },
      });

      const account = await tx.moneyAccount.findFirst({
        where: { id: dto.moneyAccountId, tenant_id: tenantId, is_active: true },
      });
      if (!account) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Active money account not found for this tenant',
        });
      }

      const paidAt = dto.paidAt ?? new Date();
      let expenseId: string | null = null;
      const totalNetPaisa = Number(run.total_net_paisa);

      if (totalNetPaisa > 0) {
        let categoryId = dto.expenseCategoryId;
        if (categoryId) {
          const cat = await tx.expenseCategory.findFirst({
            where: { id: categoryId, tenant_id: tenantId, is_active: true },
            select: { id: true },
          });
          if (!cat) {
            throw new NotFoundException({
              code: ApiErrorCode.NOT_FOUND,
              message: 'Active expense category not found for this tenant',
            });
          }
        } else {
          let payrollCat = await tx.expenseCategory.findFirst({
            where: { tenant_id: tenantId, name: 'Staff Payroll' },
          });
          if (!payrollCat) {
            payrollCat = await tx.expenseCategory.create({
              data: {
                tenant_id: tenantId,
                name: 'Staff Payroll',
                description: 'Employee salaries, overtime, bonuses, and sales commissions',
              },
            });
          }
          categoryId = payrollCat.id;
        }

        const expenseNumber = `EXP-PAY-${run.run_number}`;
        const expense = await tx.expense.create({
          data: {
            tenant_id: tenantId,
            branch_id: run.branch_id ?? account.branch_id ?? null,
            category_id: categoryId,
            money_account_id: dto.moneyAccountId,
            expense_number: expenseNumber,
            title: `Payroll Disbursement ${run.run_number} (${run.year}-${String(run.month).padStart(2, '0')})`,
            amount_paisa: run.total_net_paisa,
            expense_date: paidAt,
            reference_number: run.run_number,
            notes: dto.notes ?? `Net payroll for ${run.total_employees} employees`,
            status: ExpenseStatus.POSTED,
            created_by: userId,
          },
        });
        expenseId = expense.id;

        await this.accountsService.appendTransactionInternal(tx, {
          tenantId,
          accountId: dto.moneyAccountId,
          branchId: expense.branch_id,
          type: AccountTransactionType.EXPENSE,
          direction: AccountTransactionDirection.OUTFLOW,
          amountPaisa: totalNetPaisa,
          referenceType: 'EXPENSE',
          referenceId: expense.id,
          notes: `Payroll ${run.run_number}`,
          occurredAt: paidAt,
          userId,
          disallowNegative: false,
        });
      }

      // Recover salary advances atomically
      for (const slip of run.payslips) {
        const allocations = Array.isArray(slip.advance_allocations)
          ? (slip.advance_allocations as Array<{ advanceId: string; amountPaisa: number }>)
          : [];
        for (const alloc of allocations) {
          if (!alloc.advanceId || alloc.amountPaisa <= 0) continue;
          const [advRow] = await tx.$queryRaw<
            Array<{
              id: string;
              recovered_paisa: string;
              remaining_paisa: string;
            }>
          >`
            SELECT id, recovered_paisa, remaining_paisa
            FROM salary_advances
            WHERE id = ${alloc.advanceId}::uuid AND tenant_id = ${tenantId}::uuid
            FOR UPDATE
          `;
          if (!advRow) continue;

          const currentRem = BigInt(advRow.remaining_paisa);
          const recover = BigInt(alloc.amountPaisa) > currentRem ? currentRem : BigInt(alloc.amountPaisa);
          const nextRem = currentRem - recover;
          const nextRecovered = BigInt(advRow.recovered_paisa) + recover;

          await tx.salaryAdvance.update({
            where: { id: advRow.id },
            data: {
              recovered_paisa: nextRecovered,
              remaining_paisa: nextRem,
              status: nextRem === 0n ? AdvanceStatus.SETTLED : AdvanceStatus.RECOVERING,
            },
          });
        }
      }

      const paidRun = await tx.payrollRun.update({
        where: { id: run.id },
        data: {
          status: PayrollRunStatus.PAID,
          money_account_id: dto.moneyAccountId,
          expense_id: expenseId,
          paid_by: userId,
          paid_at: paidAt,
          ...(dto.notes ? { notes: dto.notes } : {}),
        },
        include: PAYROLL_RUN_INCLUDE,
      });

      const advanceRecoveryPaisa = Number(run.total_advance_recovery_paisa);
      const otherDeductionsPaisa = Math.max(
        0,
        Number(run.total_deductions_paisa) - advanceRecoveryPaisa,
      );
      await this.accountingService.autoPostPayrollPaidInternal(tx, {
        tenantId,
        branchId: run.branch_id ?? account.branch_id ?? null,
        payrollRunId: run.id,
        runNumber: run.run_number,
        year: run.year,
        month: run.month,
        paidAt,
        moneyAccountType: account.type,
        netPayPaisa: totalNetPaisa,
        advanceRecoveryPaisa,
        otherDeductionsPaisa,
        userId,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'PAYROLL_RUN_PAID',
          entity_type: 'PayrollRun',
          entity_id: run.id,
          new_values: {
            runNumber: run.run_number,
            totalNetPaisa,
            moneyAccountId: dto.moneyAccountId,
            expenseId,
          },
        },
      });

      return paidRun;
    });
  }

  async cancelPayrollRun(tenantId: string, runId: string) {
    const run = await this.prisma.payrollRun.findFirst({
      where: { id: runId, tenant_id: tenantId },
    });
    if (!run) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Payroll run not found',
      });
    }
    if (run.status === PayrollRunStatus.PAID || run.status === PayrollRunStatus.CANCELLED) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Cannot cancel payroll run with status ${run.status}`,
      });
    }
    return await this.prisma.payrollRun.update({
      where: { id: runId },
      data: { status: PayrollRunStatus.CANCELLED },
      include: PAYROLL_RUN_INCLUDE,
    });
  }

  async getPayslipById(tenantId: string, payslipId: string) {
    const payslip = await this.prisma.payslip.findFirst({
      where: { id: payslipId, tenant_id: tenantId },
      include: {
        payroll_run: { select: { id: true, run_number: true, status: true, paid_at: true } },
        employee: {
          select: {
            id: true,
            employee_code: true,
            name: true,
            designation: true,
            department: true,
            branch: { select: { id: true, name: true, code: true } },
          },
        },
      },
    });
    if (!payslip) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Payslip not found',
      });
    }
    return payslip;
  }

  async generatePayslipPdf(tenantId: string, payslipId: string) {
    const [tenant, payslip] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true, currency: true },
      }),
      this.getPayslipById(tenantId, payslipId),
    ]);

    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    const buffer = await this.payslipPdfService.generatePayslipPdfBuffer({
      tenant: { name: tenant.name, currency: tenant.currency },
      payrollRun: {
        runNumber: payslip.payroll_run.run_number,
        status: payslip.payroll_run.status,
        paidAt: payslip.payroll_run.paid_at,
      },
      employee: {
        employeeCode: payslip.employee.employee_code,
        name: payslip.employee.name,
        designation: payslip.employee.designation,
        department: payslip.employee.department,
        branchName: payslip.employee.branch?.name ?? null,
      },
      payslip: {
        payslipNumber: payslip.payslip_number,
        year: payslip.year,
        month: payslip.month,
        totalDaysInMonth: payslip.total_days_in_month,
        payableDays: Number(payslip.payable_days),
        presentDays: Number(payslip.present_days),
        absentDays: Number(payslip.absent_days),
        paidLeaveDays: Number(payslip.paid_leave_days),
        unpaidLeaveDays: Number(payslip.unpaid_leave_days),
        overtimeMinutes: payslip.overtime_minutes,
        baseSalaryPaisa: Number(payslip.base_salary_paisa),
        allowancesPaisa: Number(payslip.allowances_paisa),
        proratedGrossPaisa: Number(payslip.prorated_gross_paisa),
        overtimePaisa: Number(payslip.overtime_paisa),
        bonusPaisa: Number(payslip.bonus_paisa),
        salesRevenuePaisa: Number(payslip.sales_revenue_paisa),
        grossProfitPaisa: Number(payslip.gross_profit_paisa),
        commissionPaisa: Number(payslip.commission_paisa),
        totalEarningsPaisa: Number(payslip.total_earnings_paisa),
        taxDeductionPaisa: Number(payslip.tax_deduction_paisa),
        otherDeductionsPaisa: Number(payslip.other_deductions_paisa),
        advanceRecoveryPaisa: Number(payslip.advance_recovery_paisa),
        totalDeductionsPaisa: Number(payslip.total_deductions_paisa),
        netPayPaisa: Number(payslip.net_pay_paisa),
        notes: payslip.notes,
      },
    });

    return {
      filename: `${payslip.payslip_number}.pdf`,
      buffer,
    };
  }

  // ================= 7. PAYROLL SUMMARY REPORT =================

  async getPayrollSummaryReport(tenantId: string, query: PayrollSummaryReportQueryInput) {
    if (query.branchId) {
      await this.assertBranchBelongsToTenant(tenantId, query.branchId);
    }

    const runs = await this.prisma.payrollRun.findMany({
      where: {
        tenant_id: tenantId,
        status: { not: PayrollRunStatus.CANCELLED },
        ...(query.year ? { year: query.year } : {}),
        ...(query.month ? { month: query.month } : {}),
        ...(query.branchId ? { branch_id: query.branchId } : {}),
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ year: 'desc' }, { month: 'desc' }, { created_at: 'desc' }],
    });

    const items = runs.map((r) => ({
      runId: r.id,
      runNumber: r.run_number,
      year: r.year,
      month: r.month,
      status: r.status,
      branchName: r.branch?.name ?? 'All Branches',
      totalEmployees: r.total_employees,
      totalGrossPaisa: Number(r.total_gross_paisa),
      totalCommissionPaisa: Number(r.total_commission_paisa),
      totalDeductionsPaisa: Number(r.total_deductions_paisa),
      totalAdvanceRecoveryPaisa: Number(r.total_advance_recovery_paisa),
      totalNetPaisa: Number(r.total_net_paisa),
      paidAt: r.paid_at,
    }));

    return {
      items,
      summary: {
        totalRuns: items.length,
        totalEmployeesPaid: items
          .filter((i) => i.status === PayrollRunStatus.PAID)
          .reduce((s, i) => s + i.totalEmployees, 0),
        totalGrossPaisa: items.reduce((s, i) => s + i.totalGrossPaisa, 0),
        totalCommissionPaisa: items.reduce((s, i) => s + i.totalCommissionPaisa, 0),
        totalDeductionsPaisa: items.reduce((s, i) => s + i.totalDeductionsPaisa, 0),
        totalAdvanceRecoveryPaisa: items.reduce((s, i) => s + i.totalAdvanceRecoveryPaisa, 0),
        totalNetPaisa: items.reduce((s, i) => s + i.totalNetPaisa, 0),
        paidNetPaisa: items
          .filter((i) => i.status === PayrollRunStatus.PAID)
          .reduce((s, i) => s + i.totalNetPaisa, 0),
      },
    };
  }
}
