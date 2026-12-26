import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  Inject,
  HttpCode,
  HttpStatus,
  Res,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiProduces } from '@nestjs/swagger';
import type { Response } from 'express';
import { HrService } from './hr.service.js';
import {
  createEmployeeSchema,
  updateEmployeeSchema,
  employeeQuerySchema,
  salaryStructureInputSchema,
  recordAttendanceSchema,
  kioskCheckInSchema,
  attendanceQuerySchema,
  createLeaveSchema,
  decideLeaveSchema,
  leaveQuerySchema,
  createSalaryAdvanceSchema,
  advanceQuerySchema,
  createCommissionRuleSchema,
  updateCommissionRuleSchema,
  createPayrollRunSchema,
  payrollRunQuerySchema,
  updatePayslipAdjustmentSchema,
  payPayrollRunSchema,
  payrollSummaryReportQuerySchema,
} from './dto/hr.dto.js';
import type {
  CreateEmployeeInput,
  UpdateEmployeeInput,
  EmployeeQueryInput,
  SalaryStructureInput,
  RecordAttendanceInput,
  KioskCheckInInput,
  AttendanceQueryInput,
  CreateLeaveInput,
  DecideLeaveInput,
  LeaveQueryInput,
  CreateSalaryAdvanceInput,
  AdvanceQueryInput,
  CreateCommissionRuleInput,
  UpdateCommissionRuleInput,
  CreatePayrollRunInput,
  PayrollRunQueryInput,
  UpdatePayslipAdjustmentInput,
  PayPayrollRunInput,
  PayrollSummaryReportQueryInput,
} from './dto/hr.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Permission } from '@dokandesk/shared';

@ApiTags('Staff, Attendance & Payroll')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('hr')
export class HrController {
  constructor(@Inject(HrService) private readonly hrService: HrService) {}

  // ================= EMPLOYEES & SALARY STRUCTURES =================

  @Get('employees')
  @RequireAnyPermissions(Permission.HR_VIEW, Permission.HR_ATTENDANCE, Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'List employee profiles with active salary structure' })
  async listEmployees(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(employeeQuerySchema)) query: EmployeeQueryInput,
  ) {
    return this.hrService.listEmployees(tenantId, query);
  }

  @Get('employees/:id')
  @RequireAnyPermissions(Permission.HR_VIEW, Permission.HR_ATTENDANCE, Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Get employee profile and salary structure history' })
  async getEmployee(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.hrService.getEmployeeById(tenantId, id);
  }

  @Post('employees')
  @RequireAnyPermissions(Permission.HR_ATTENDANCE, Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Create an employee profile (optionally with salary structure & kiosk PIN)' })
  async createEmployee(
    @CurrentTenant() tenantId: string,
    @Body(new ZodValidationPipe(createEmployeeSchema)) dto: CreateEmployeeInput,
  ) {
    return this.hrService.createEmployee(tenantId, dto);
  }

  @Patch('employees/:id')
  @RequireAnyPermissions(Permission.HR_ATTENDANCE, Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Update employee profile or kiosk PIN' })
  async updateEmployee(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateEmployeeSchema)) dto: UpdateEmployeeInput,
  ) {
    return this.hrService.updateEmployee(tenantId, id, dto);
  }

  @Post('employees/:id/salary-structure')
  @RequirePermissions(Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Assign a new active salary structure to an employee' })
  async setSalaryStructure(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(salaryStructureInputSchema)) dto: SalaryStructureInput,
  ) {
    return this.hrService.setSalaryStructure(tenantId, id, dto);
  }

  // ================= ATTENDANCE & KIOSK PIN =================

  @Get('attendance')
  @RequireAnyPermissions(Permission.HR_VIEW, Permission.HR_ATTENDANCE, Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'List daily attendance records' })
  async listAttendance(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(attendanceQuerySchema)) query: AttendanceQueryInput,
  ) {
    return this.hrService.listAttendance(tenantId, query);
  }

  @Post('attendance')
  @RequirePermissions(Permission.HR_ATTENDANCE)
  @ApiOperation({ summary: 'Record or update daily attendance manually' })
  async recordAttendance(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(recordAttendanceSchema)) dto: RecordAttendanceInput,
  ) {
    return this.hrService.recordAttendance(tenantId, user.sub, dto);
  }

  @Post('attendance/kiosk')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.HR_ATTENDANCE)
  @ApiOperation({ summary: 'Kiosk-style employee PIN check-in / check-out' })
  async kioskCheckIn(
    @CurrentTenant() tenantId: string,
    @Body(new ZodValidationPipe(kioskCheckInSchema)) dto: KioskCheckInInput,
  ) {
    return this.hrService.kioskCheckIn(tenantId, dto);
  }

  // ================= LEAVE RECORDS =================

  @Get('leaves')
  @RequireAnyPermissions(Permission.HR_VIEW, Permission.HR_ATTENDANCE, Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'List employee leave requests and records' })
  async listLeaves(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(leaveQuerySchema)) query: LeaveQueryInput,
  ) {
    return this.hrService.listLeaves(tenantId, query);
  }

  @Post('leaves')
  @RequirePermissions(Permission.HR_ATTENDANCE)
  @ApiOperation({ summary: 'Create a leave record' })
  async createLeave(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createLeaveSchema)) dto: CreateLeaveInput,
  ) {
    return this.hrService.createLeave(tenantId, user.sub, dto);
  }

  @Post('leaves/:id/decide')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.HR_ATTENDANCE)
  @ApiOperation({ summary: 'Approve or reject a pending leave record' })
  async decideLeave(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(decideLeaveSchema)) dto: DecideLeaveInput,
  ) {
    return this.hrService.decideLeave(tenantId, user.sub, id, dto);
  }

  // ================= SALARY ADVANCES =================

  @Get('advances')
  @RequireAnyPermissions(Permission.HR_VIEW, Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'List salary advances and recovery balances' })
  async listAdvances(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(advanceQuerySchema)) query: AdvanceQueryInput,
  ) {
    return this.hrService.listAdvances(tenantId, query);
  }

  @Post('advances')
  @RequirePermissions(Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Issue a salary advance (optionally deducting from a money account)' })
  async createAdvance(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createSalaryAdvanceSchema)) dto: CreateSalaryAdvanceInput,
  ) {
    return this.hrService.createAdvance(tenantId, user.sub, dto);
  }

  // ================= COMMISSION RULES =================

  @Get('commission-rules')
  @RequireAnyPermissions(Permission.HR_VIEW, Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'List sales & gross profit commission rules' })
  async listCommissionRules(@CurrentTenant() tenantId: string) {
    return this.hrService.listCommissionRules(tenantId);
  }

  @Post('commission-rules')
  @RequirePermissions(Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Create a commission rule' })
  async createCommissionRule(
    @CurrentTenant() tenantId: string,
    @Body(new ZodValidationPipe(createCommissionRuleSchema)) dto: CreateCommissionRuleInput,
  ) {
    return this.hrService.createCommissionRule(tenantId, dto);
  }

  @Patch('commission-rules/:id')
  @RequirePermissions(Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Update a commission rule' })
  async updateCommissionRule(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateCommissionRuleSchema)) dto: UpdateCommissionRuleInput,
  ) {
    return this.hrService.updateCommissionRule(tenantId, id, dto);
  }

  @Delete('commission-rules/:id')
  @RequirePermissions(Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Delete a commission rule' })
  async deleteCommissionRule(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.hrService.deleteCommissionRule(tenantId, id);
  }

  // ================= PAYROLL RUNS & PAYSLIPS =================

  @Get('payroll-runs')
  @RequireAnyPermissions(Permission.HR_VIEW, Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'List monthly payroll runs' })
  async listPayrollRuns(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(payrollRunQuerySchema)) query: PayrollRunQueryInput,
  ) {
    return this.hrService.listPayrollRuns(tenantId, query);
  }

  @Get('payroll-runs/:id')
  @RequireAnyPermissions(Permission.HR_VIEW, Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Get payroll run details and payslips' })
  async getPayrollRun(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.hrService.getPayrollRunById(tenantId, id);
  }

  @Post('payroll-runs')
  @RequirePermissions(Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Generate a draft monthly payroll run with proration, commissions & advances' })
  async createPayrollRun(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createPayrollRunSchema)) dto: CreatePayrollRunInput,
  ) {
    return this.hrService.createPayrollRun(tenantId, user.sub, dto);
  }

  @Patch('payslips/:id')
  @RequirePermissions(Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Adjust bonus or other deductions on a draft/reviewed payslip' })
  async updatePayslipAdjustment(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updatePayslipAdjustmentSchema)) dto: UpdatePayslipAdjustmentInput,
  ) {
    return this.hrService.updatePayslipAdjustment(tenantId, id, dto);
  }

  @Post('payroll-runs/:id/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Mark a draft payroll run as REVIEWED' })
  async reviewPayrollRun(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.hrService.reviewPayrollRun(tenantId, user.sub, id);
  }

  @Post('payroll-runs/:id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Approve a draft or reviewed payroll run' })
  async approvePayrollRun(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.hrService.approvePayrollRun(tenantId, user.sub, id);
  }

  @Post('payroll-runs/:id/pay')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.HR_PAYROLL)
  @ApiOperation({
    summary: 'Mark an approved payroll run as PAID, creating expense & account outflow and recovering advances',
  })
  async payPayrollRun(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(payPayrollRunSchema)) dto: PayPayrollRunInput,
  ) {
    return this.hrService.payPayrollRun(tenantId, user.sub, id, dto);
  }

  @Post('payroll-runs/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Cancel an unpaid payroll run' })
  async cancelPayrollRun(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.hrService.cancelPayrollRun(tenantId, id);
  }

  @Get('payslips/:id')
  @RequireAnyPermissions(Permission.HR_VIEW, Permission.HR_PAYROLL)
  @ApiOperation({ summary: 'Get payslip details' })
  async getPayslip(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.hrService.getPayslipById(tenantId, id);
  }

  @Get('payslips/:id/pdf')
  @RequireAnyPermissions(Permission.HR_VIEW, Permission.HR_PAYROLL)
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download A4 payslip PDF' })
  async downloadPayslipPdf(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.hrService.generatePayslipPdf(tenantId, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length.toString());
    res.send(buffer);
  }

  @Get('reports/payroll-summary')
  @RequireAnyPermissions(
    Permission.HR_VIEW,
    Permission.HR_PAYROLL,
    Permission.REPORTS_ALL,
    Permission.REPORTS_FINANCIAL,
  )
  @ApiOperation({ summary: 'Get payroll summary report' })
  async getPayrollSummary(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(payrollSummaryReportQuerySchema))
    query: PayrollSummaryReportQueryInput,
  ) {
    return this.hrService.getPayrollSummaryReport(tenantId, query);
  }
}
