import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission, fromPaisa, toPaisa } from '@dokandesk/shared';
import {
  BadgeDollarSign,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  FileDown,
  HandCoins,
  KeyRound,
  Percent,
  Plus,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { accountsApi, branchesApi, hrApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDate, formatDateTime } from '@/lib/utils';
import type {
  AttendanceStatus,
  CommissionBasis,
  EmployeeRecord,
  LeaveType,
  PayrollRunRecord,
  PayrollRunStatus,
} from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const RUN_STATUS_VARIANT: Record<
  PayrollRunStatus,
  'secondary' | 'outline' | 'default' | 'destructive'
> = {
  DRAFT: 'secondary',
  REVIEWED: 'outline',
  APPROVED: 'outline',
  PAID: 'default',
  CANCELLED: 'destructive',
};

export function HrPayrollPage() {
  const { activeBranchId, tenant, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = tenant?.currency ?? 'BDT';
  const canAttendance = hasPermission(Permission.HR_ATTENDANCE);
  const canPayroll = hasPermission(Permission.HR_PAYROLL);

  const [tab, setTab] = useState<'employees' | 'attendance' | 'leaves' | 'advances' | 'payroll'>(
    'employees',
  );
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>(activeBranchId || 'ALL');

  // Employee dialog state
  const [empDialogOpen, setEmpDialogOpen] = useState(false);
  const [empName, setEmpName] = useState('');
  const [empCode, setEmpCode] = useState('');
  const [empDesignation, setEmpDesignation] = useState('');
  const [empDepartment, setEmpDepartment] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empBranchId, setEmpBranchId] = useState(activeBranchId || '');
  const [empKioskPin, setEmpKioskPin] = useState('');
  const [empBaseSalary, setEmpBaseSalary] = useState('15000');
  const [empHouseRent, setEmpHouseRent] = useState('3000');
  const [empTransport, setEmpTransport] = useState('1000');
  const [empMedical, setEmpMedical] = useState('1000');

  // Kiosk PIN dialog
  const [kioskCode, setKioskCode] = useState('');
  const [kioskPin, setKioskPin] = useState('');
  const [kioskAction, setKioskAction] = useState<'CHECK_IN' | 'CHECK_OUT'>('CHECK_IN');

  // Manual Attendance dialog
  const [attDialogOpen, setAttDialogOpen] = useState(false);
  const [attEmployeeId, setAttEmployeeId] = useState('');
  const [attBranchId, setAttBranchId] = useState(activeBranchId || '');
  const [attDate, setAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attStatus, setAttStatus] = useState<AttendanceStatus>('PRESENT');
  const [attOvertimeMin, setAttOvertimeMin] = useState('0');

  // Leave dialog
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [leaveEmployeeId, setLeaveEmployeeId] = useState('');
  const [leaveType, setLeaveType] = useState<LeaveType>('CASUAL');
  const [leaveStart, setLeaveStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [leaveEnd, setLeaveEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [leaveIsPaid, setLeaveIsPaid] = useState(true);
  const [leaveReason, setLeaveReason] = useState('');

  // Advance dialog
  const [advDialogOpen, setAdvDialogOpen] = useState(false);
  const [advEmployeeId, setAdvEmployeeId] = useState('');
  const [advAmount, setAdvAmount] = useState('5000');
  const [advMonthlyRecovery, setAdvMonthlyRecovery] = useState('2500');
  const [advAccountId, setAdvAccountId] = useState('NONE');
  const [advReason, setAdvReason] = useState('');

  // Commission rule dialog
  const [commDialogOpen, setCommDialogOpen] = useState(false);
  const [commName, setCommName] = useState('');
  const [commEmployeeId, setCommEmployeeId] = useState('ALL');
  const [commBasis, setCommBasis] = useState<CommissionBasis>('SALES_REVENUE');
  const [commRate, setCommRate] = useState('2');
  const [commThreshold, setCommThreshold] = useState('0');

  // Payroll run dialogs
  const [runDialogOpen, setRunDialogOpen] = useState(false);
  const [runYear, setRunYear] = useState(() => String(new Date().getUTCFullYear()));
  const [runMonth, setRunMonth] = useState(() => String(new Date().getUTCMonth() + 1));
  const [runNotes, setRunNotes] = useState('');

  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [payingRun, setPayingRun] = useState<PayrollRunRecord | null>(null);
  const [payAccountId, setPayAccountId] = useState('');

  const branchesQuery = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: () => branchesApi.list(),
    enabled: hasPermission(Permission.BRANCHES_VIEW),
  });

  const accountsQuery = useQuery({
    queryKey: ['accounts', 'money-accounts'],
    queryFn: () => accountsApi.listMoneyAccounts(),
    enabled: canPayroll,
  });

  const activeBranchParam = branchFilter === 'ALL' ? undefined : branchFilter;

  const employeesQuery = useQuery({
    queryKey: ['hr', 'employees', { branchFilter, search }],
    queryFn: () =>
      hrApi.listEmployees({
        branchId: activeBranchParam,
        search: search.trim() || undefined,
        limit: 100,
      }),
  });

  const attendanceQuery = useQuery({
    queryKey: ['hr', 'attendance', { branchFilter }],
    queryFn: () =>
      hrApi.listAttendance({
        branchId: activeBranchParam,
        limit: 100,
      }),
    enabled: tab === 'attendance',
  });

  const leavesQuery = useQuery({
    queryKey: ['hr', 'leaves'],
    queryFn: () => hrApi.listLeaves({ limit: 100 }),
    enabled: tab === 'leaves',
  });

  const advancesQuery = useQuery({
    queryKey: ['hr', 'advances'],
    queryFn: () => hrApi.listAdvances({ limit: 100 }),
    enabled: tab === 'advances',
  });

  const commissionRulesQuery = useQuery({
    queryKey: ['hr', 'commission-rules'],
    queryFn: () => hrApi.listCommissionRules(),
    enabled: tab === 'advances',
  });

  const payrollRunsQuery = useQuery({
    queryKey: ['hr', 'payroll-runs', { branchFilter }],
    queryFn: () =>
      hrApi.listPayrollRuns({
        branchId: activeBranchParam,
        limit: 100,
      }),
    enabled: tab === 'payroll',
  });

  const selectedRunQuery = useQuery({
    queryKey: ['hr', 'payroll-run', selectedRunId],
    queryFn: () => hrApi.getPayrollRun(selectedRunId!),
    enabled: Boolean(selectedRunId),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['hr'] });
    queryClient.invalidateQueries({ queryKey: ['accounts'] });
    queryClient.invalidateQueries({ queryKey: ['reports'] });
  };

  const createEmployeeMutation = useMutation({
    mutationFn: () =>
      hrApi.createEmployee({
        branchId: empBranchId || activeBranchId || branchesQuery.data?.[0]?.id || null,
        employeeCode: empCode.trim() || undefined,
        name: empName.trim(),
        designation: empDesignation.trim(),
        department: empDepartment.trim() || null,
        phone: empPhone.trim() || null,
        kioskPin: empKioskPin.trim() || undefined,
        salaryStructure: {
          baseSalaryPaisa: toPaisa(Number(empBaseSalary || 0)),
          houseRentPaisa: toPaisa(Number(empHouseRent || 0)),
          transportAllowancePaisa: toPaisa(Number(empTransport || 0)),
          medicalAllowancePaisa: toPaisa(Number(empMedical || 0)),
        },
      }),
    onSuccess: (emp: EmployeeRecord) => {
      toast.success(`Added employee ${emp.name} (${emp.employee_code})`);
      setEmpDialogOpen(false);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create employee')),
  });

  const kioskMutation = useMutation({
    mutationFn: () =>
      hrApi.kioskCheckIn({
        branchId: activeBranchId || branchesQuery.data?.[0]?.id || '',
        employeeCode: kioskCode.trim(),
        kioskPin: kioskPin.trim(),
        action: kioskAction,
      }),
    onSuccess: (rec) => {
      toast.success(
        `${rec.employee.name} ${kioskAction === 'CHECK_IN' ? 'checked in' : 'checked out'}`,
      );
      setKioskPin('');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Kiosk check-in failed')),
  });

  const recordAttendanceMutation = useMutation({
    mutationFn: () =>
      hrApi.recordAttendance({
        employeeId: attEmployeeId,
        branchId: attBranchId || activeBranchId || branchesQuery.data?.[0]?.id || '',
        attendanceDate: attDate,
        status: attStatus,
        overtimeMinutes: Number(attOvertimeMin || 0),
      }),
    onSuccess: () => {
      toast.success('Attendance recorded');
      setAttDialogOpen(false);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to record attendance')),
  });

  const createLeaveMutation = useMutation({
    mutationFn: () =>
      hrApi.createLeave({
        employeeId: leaveEmployeeId,
        leaveType,
        startDate: leaveStart,
        endDate: leaveEnd,
        isPaid: leaveIsPaid,
        reason: leaveReason.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success('Leave record created');
      setLeaveDialogOpen(false);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create leave record')),
  });

  const decideLeaveMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      hrApi.decideLeave(id, { decision }),
    onSuccess: () => {
      toast.success('Leave decision saved');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update leave')),
  });

  const createAdvanceMutation = useMutation({
    mutationFn: () =>
      hrApi.createAdvance({
        employeeId: advEmployeeId,
        amountPaisa: toPaisa(Number(advAmount || 0)),
        monthlyDeductionPaisa: advMonthlyRecovery
          ? toPaisa(Number(advMonthlyRecovery))
          : null,
        moneyAccountId: advAccountId === 'NONE' ? null : advAccountId,
        reason: advReason.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success('Salary advance issued');
      setAdvDialogOpen(false);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to issue salary advance')),
  });

  const createCommissionMutation = useMutation({
    mutationFn: () =>
      hrApi.createCommissionRule({
        name: commName.trim(),
        employeeId: commEmployeeId === 'ALL' ? null : commEmployeeId,
        basis: commBasis,
        ratePercent: Number(commRate),
        minThresholdPaisa: toPaisa(Number(commThreshold || 0)),
      }),
    onSuccess: () => {
      toast.success('Commission rule created');
      setCommDialogOpen(false);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to create commission rule')),
  });

  const deleteCommissionMutation = useMutation({
    mutationFn: (id: string) => hrApi.deleteCommissionRule(id),
    onSuccess: () => {
      toast.success('Commission rule deleted');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to delete commission rule')),
  });

  const createPayrollRunMutation = useMutation({
    mutationFn: () =>
      hrApi.createPayrollRun({
        year: Number(runYear),
        month: Number(runMonth),
        branchId: activeBranchParam ?? null,
        notes: runNotes.trim() || undefined,
      }),
    onSuccess: (run) => {
      toast.success(`Generated draft payroll ${run.run_number}`);
      setRunDialogOpen(false);
      setSelectedRunId(run.id);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to generate payroll run')),
  });

  const reviewRunMutation = useMutation({
    mutationFn: (id: string) => hrApi.reviewPayrollRun(id),
    onSuccess: () => {
      toast.success('Payroll run marked as Reviewed');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to review payroll run')),
  });

  const approveRunMutation = useMutation({
    mutationFn: (id: string) => hrApi.approvePayrollRun(id),
    onSuccess: () => {
      toast.success('Payroll run Approved');
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to approve payroll run')),
  });

  const payRunMutation = useMutation({
    mutationFn: () => {
      if (!payingRun) throw new Error('No run selected');
      return hrApi.payPayrollRun(payingRun.id, { moneyAccountId: payAccountId });
    },
    onSuccess: (run) => {
      toast.success(`Paid payroll ${run.run_number} and posted expense`);
      setPayingRun(null);
      invalidateAll();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to pay payroll run')),
  });

  const handleDownloadPayslipPdf = async (payslipId: string, payslipNumber: string) => {
    try {
      const { blob, filename } = await hrApi.downloadPayslipPdf(payslipId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || `${payslipNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(formatApiError(err, 'Failed to download payslip PDF'));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Staff, Attendance & Payroll"
        description="Manage employee profiles, salary structures, kiosk PIN attendance, leaves, advances, commissions, and monthly payroll runs."
        actions={
          <div className="flex flex-wrap gap-2">
            {(canAttendance || canPayroll) && (
              <Button
                variant="outline"
                onClick={() => {
                  setEmpName('');
                  setEmpCode('');
                  setEmpDesignation('');
                  setEmpDepartment('');
                  setEmpPhone('');
                  setEmpKioskPin('');
                  setEmpBranchId(activeBranchId || branchesQuery.data?.[0]?.id || '');
                  setEmpDialogOpen(true);
                }}
              >
                <UserPlus className="mr-2 h-4 w-4" />
                Add Employee
              </Button>
            )}
            {canPayroll && (
              <Button
                onClick={() => {
                  setRunNotes('');
                  setRunDialogOpen(true);
                }}
              >
                <Wallet className="mr-2 h-4 w-4" />
                Run Monthly Payroll
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2">
        <Input
          placeholder="Search employees by name, code, or designation..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select value={branchFilter} onValueChange={setBranchFilter}>
          <SelectTrigger>
            <SelectValue placeholder="All branches" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Branches</SelectItem>
            {(branchesQuery.data ?? []).map((b) => (
              <SelectItem key={b.id} value={b.id}>
                {b.name} ({b.code})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="employees">Employees & Salaries</TabsTrigger>
          <TabsTrigger value="attendance">Attendance & Kiosk</TabsTrigger>
          <TabsTrigger value="leaves">Leaves</TabsTrigger>
          <TabsTrigger value="advances">Advances & Commissions</TabsTrigger>
          <TabsTrigger value="payroll">Payroll Runs</TabsTrigger>
        </TabsList>

        {/* TAB 1: EMPLOYEES */}
        <TabsContent value="employees" className="mt-4">
          {employeesQuery.isLoading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : (employeesQuery.data?.items ?? []).length === 0 ? (
            <EmptyState
              icon={Users}
              title="No employees yet"
              description="Add employee profiles with salary structures and optional kiosk PINs."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code & Name</TableHead>
                    <TableHead>Designation</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Kiosk PIN</TableHead>
                    <TableHead className="text-right">Monthly Gross</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(employeesQuery.data?.items ?? []).map((emp) => {
                    const sal = emp.salary_structures?.[0];
                    const gross = sal
                      ? sal.base_salary_paisa +
                        sal.house_rent_paisa +
                        sal.transport_allowance_paisa +
                        sal.medical_allowance_paisa +
                        sal.other_allowance_paisa
                      : 0;
                    return (
                      <TableRow key={emp.id}>
                        <TableCell>
                          <div className="font-medium">{emp.name}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {emp.employee_code}
                            {emp.user ? ` · Linked: ${emp.user.email}` : ''}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div>{emp.designation}</div>
                          <div className="text-xs text-muted-foreground">
                            {emp.department ?? 'General'}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">
                          {emp.branch?.name ?? 'All Branches'}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{emp.status}</Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          {emp.has_kiosk_pin ? (
                            <Badge variant="secondary">PIN Set</Badge>
                          ) : (
                            <span className="text-muted-foreground">None</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {sal ? (
                            <MoneyDisplay paisa={gross} currency={currency} />
                          ) : (
                            <span className="text-xs text-muted-foreground">Not set</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* TAB 2: ATTENDANCE & KIOSK */}
        <TabsContent value="attendance" className="mt-4 space-y-4">
          {canAttendance && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <KeyRound className="h-4 w-4" />
                    Kiosk PIN Check-In / Check-Out
                  </CardTitle>
                  <CardDescription>
                    Staff enter their employee code and 4–8 digit PIN to clock in or out.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2">
                  <Input
                    placeholder="Employee Code (e.g. EMP-0001)"
                    value={kioskCode}
                    onChange={(e) => setKioskCode(e.target.value)}
                  />
                  <Input
                    type="password"
                    placeholder="Kiosk PIN"
                    value={kioskPin}
                    onChange={(e) => setKioskPin(e.target.value)}
                  />
                  <Select
                    value={kioskAction}
                    onValueChange={(v) => setKioskAction(v as 'CHECK_IN' | 'CHECK_OUT')}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CHECK_IN">Check In</SelectItem>
                      <SelectItem value="CHECK_OUT">Check Out</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    onClick={() => kioskMutation.mutate()}
                    disabled={kioskMutation.isPending || !kioskCode || !kioskPin}
                  >
                    <Clock className="mr-2 h-4 w-4" />
                    Submit Kiosk Punch
                  </Button>
                </CardContent>
              </Card>

              <Card className="flex flex-col justify-between">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <CalendarCheck className="h-4 w-4" />
                    Manual Attendance Entry
                  </CardTitle>
                  <CardDescription>
                    Record daily presence, absences, half-days, or overtime minutes.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setAttEmployeeId(employeesQuery.data?.items[0]?.id ?? '');
                      setAttBranchId(activeBranchId || branchesQuery.data?.[0]?.id || '');
                      setAttDialogOpen(true);
                    }}
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    Record Manual Attendance
                  </Button>
                </CardContent>
              </Card>
            </div>
          )}

          {attendanceQuery.isLoading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : (attendanceQuery.data?.items ?? []).length === 0 ? (
            <EmptyState
              icon={CalendarCheck}
              title="No attendance records"
              description="Use the Kiosk PIN terminal or manual entry to log daily attendance."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Employee</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead className="text-right">Worked / OT</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(attendanceQuery.data?.items ?? []).map((rec) => (
                    <TableRow key={rec.id}>
                      <TableCell className="text-sm">{formatDate(rec.attendance_date)}</TableCell>
                      <TableCell>
                        <div className="font-medium">{rec.employee.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {rec.employee.employee_code}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{rec.branch.name}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{rec.status}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">{rec.check_in_method}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {rec.worked_minutes}m {rec.overtime_minutes > 0 ? `(+${rec.overtime_minutes}m OT)` : ''}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* TAB 3: LEAVES */}
        <TabsContent value="leaves" className="mt-4 space-y-4">
          {canAttendance && (
            <div className="flex justify-end">
              <Button
                variant="outline"
                onClick={() => {
                  setLeaveEmployeeId(employeesQuery.data?.items[0]?.id ?? '');
                  setLeaveReason('');
                  setLeaveDialogOpen(true);
                }}
              >
                <Plus className="mr-2 h-4 w-4" />
                Record Leave Request
              </Button>
            </div>
          )}
          {leavesQuery.isLoading ? (
            <TableSkeleton rows={4} columns={6} />
          ) : (leavesQuery.data?.items ?? []).length === 0 ? (
            <EmptyState
              icon={CalendarCheck}
              title="No leave records"
              description="Submit and approve paid or unpaid employee leave requests."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead className="text-right">Days</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(leavesQuery.data?.items ?? []).map((lv) => (
                    <TableRow key={lv.id}>
                      <TableCell className="font-medium">{lv.employee.name}</TableCell>
                      <TableCell className="text-xs">
                        {lv.leave_type} ({lv.is_paid ? 'Paid' : 'Unpaid'})
                      </TableCell>
                      <TableCell className="text-xs">
                        {formatDate(lv.start_date)} → {formatDate(lv.end_date)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{lv.total_days}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{lv.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {canAttendance && lv.status === 'PENDING' && (
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                decideLeaveMutation.mutate({ id: lv.id, decision: 'APPROVED' })
                              }
                            >
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                decideLeaveMutation.mutate({ id: lv.id, decision: 'REJECTED' })
                              }
                            >
                              <X className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* TAB 4: ADVANCES & COMMISSIONS */}
        <TabsContent value="advances" className="mt-4 space-y-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <HandCoins className="h-4 w-4" />
                Salary Advances
              </h3>
              {canPayroll && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setAdvEmployeeId(employeesQuery.data?.items[0]?.id ?? '');
                    setAdvReason('');
                    setAdvDialogOpen(true);
                  }}
                >
                  <Plus className="mr-1.5 h-4 w-4" />
                  Issue Advance
                </Button>
              )}
            </div>
            {advancesQuery.isLoading ? (
              <TableSkeleton rows={3} columns={6} />
            ) : (advancesQuery.data?.items ?? []).length === 0 ? (
              <EmptyState
                icon={HandCoins}
                title="No salary advances"
                description="Issued advances are automatically recovered during monthly payroll."
              />
            ) : (
              <div className="rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Advance #</TableHead>
                      <TableHead>Employee</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead className="text-right">Recovered</TableHead>
                      <TableHead className="text-right">Remaining</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(advancesQuery.data?.items ?? []).map((adv) => (
                      <TableRow key={adv.id}>
                        <TableCell className="font-mono text-xs">{adv.advance_number}</TableCell>
                        <TableCell className="font-medium">{adv.employee.name}</TableCell>
                        <TableCell>
                          <Badge variant="outline">{adv.status}</Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <MoneyDisplay paisa={adv.amount_paisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right text-emerald-700">
                          <MoneyDisplay paisa={adv.recovered_paisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right font-semibold">
                          <MoneyDisplay paisa={adv.remaining_paisa} currency={currency} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <Percent className="h-4 w-4" />
                Sales & Profit Commission Rules
              </h3>
              {canPayroll && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setCommName('');
                    setCommEmployeeId('ALL');
                    setCommDialogOpen(true);
                  }}
                >
                  <Plus className="mr-1.5 h-4 w-4" />
                  Add Commission Rule
                </Button>
              )}
            </div>
            {commissionRulesQuery.isLoading ? (
              <TableSkeleton rows={3} columns={5} />
            ) : (commissionRulesQuery.data ?? []).length === 0 ? (
              <EmptyState
                icon={BadgeDollarSign}
                title="No commission rules"
                description="Define percentage commission rules on sales revenue or gross profit."
              />
            ) : (
              <div className="rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Rule Name</TableHead>
                      <TableHead>Target</TableHead>
                      <TableHead>Basis</TableHead>
                      <TableHead className="text-right">Rate</TableHead>
                      <TableHead className="text-right">Min Threshold</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(commissionRulesQuery.data ?? []).map((rule) => (
                      <TableRow key={rule.id}>
                        <TableCell className="font-medium">{rule.name}</TableCell>
                        <TableCell className="text-sm">
                          {rule.employee ? rule.employee.name : 'All Linked Sales Staff'}
                        </TableCell>
                        <TableCell className="text-xs">{rule.basis}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {rule.rate_percent}%
                        </TableCell>
                        <TableCell className="text-right">
                          <MoneyDisplay paisa={rule.min_threshold_paisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right">
                          {canPayroll && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => deleteCommissionMutation.mutate(rule.id)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </TabsContent>

        {/* TAB 5: PAYROLL RUNS */}
        <TabsContent value="payroll" className="mt-4 space-y-4">
          {payrollRunsQuery.isLoading ? (
            <TableSkeleton rows={4} columns={7} />
          ) : (payrollRunsQuery.data?.items ?? []).length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="No payroll runs yet"
              description="Generate a monthly payroll run to prorate salaries, calculate commissions, recover advances, and export payslip PDFs."
            />
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Run #</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Employees</TableHead>
                    <TableHead className="text-right">Gross</TableHead>
                    <TableHead className="text-right">Net Payable</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(payrollRunsQuery.data?.items ?? []).map((run) => (
                    <TableRow key={run.id}>
                      <TableCell>
                        <button
                          type="button"
                          className="font-mono text-xs font-semibold text-primary hover:underline"
                          onClick={() => setSelectedRunId(run.id)}
                        >
                          {run.run_number}
                        </button>
                        <div className="text-xs text-muted-foreground">
                          {formatDateTime(run.created_at)}
                        </div>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {run.year}-{String(run.month).padStart(2, '0')}
                      </TableCell>
                      <TableCell>
                        <Badge variant={RUN_STATUS_VARIANT[run.status]}>{run.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{run.total_employees}</TableCell>
                      <TableCell className="text-right">
                        <MoneyDisplay paisa={run.total_gross_paisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right font-semibold">
                        <MoneyDisplay paisa={run.total_net_paisa} currency={currency} />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedRunId(run.id)}
                          >
                            Payslips
                          </Button>
                          {canPayroll && run.status === 'DRAFT' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => reviewRunMutation.mutate(run.id)}
                            >
                              Review
                            </Button>
                          )}
                          {canPayroll &&
                            (run.status === 'DRAFT' || run.status === 'REVIEWED') && (
                              <Button
                                size="sm"
                                onClick={() => approveRunMutation.mutate(run.id)}
                              >
                                <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                                Approve
                              </Button>
                            )}
                          {canPayroll && run.status === 'APPROVED' && (
                            <Button
                              size="sm"
                              onClick={() => {
                                setPayingRun(run);
                                setPayAccountId(accountsQuery.data?.accounts?.[0]?.id ?? '');
                              }}
                            >
                              Mark Paid
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {selectedRunQuery.data && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Payslips for {selectedRunQuery.data.run_number} ({selectedRunQuery.data.status})
                </CardTitle>
                <CardDescription>
                  Download PDF payslips or inspect proration, sales commissions, and advance recoveries.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead className="text-right">Payable Days</TableHead>
                      <TableHead className="text-right">Prorated Gross</TableHead>
                      <TableHead className="text-right">Commission</TableHead>
                      <TableHead className="text-right">Adv. Recovery</TableHead>
                      <TableHead className="text-right">Net Pay</TableHead>
                      <TableHead className="text-right">PDF</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(selectedRunQuery.data.payslips ?? []).map((slip) => (
                      <TableRow key={slip.id}>
                        <TableCell>
                          <div className="font-medium">{slip.employee.name}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {slip.payslip_number}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {slip.payable_days} / {slip.total_days_in_month}
                        </TableCell>
                        <TableCell className="text-right">
                          <MoneyDisplay paisa={slip.prorated_gross_paisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right text-emerald-700">
                          <MoneyDisplay paisa={slip.commission_paisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right text-amber-700">
                          <MoneyDisplay paisa={slip.advance_recovery_paisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right font-semibold">
                          <MoneyDisplay paisa={slip.net_pay_paisa} currency={currency} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleDownloadPayslipPdf(slip.id, slip.payslip_number)}
                          >
                            <FileDown className="mr-1 h-3.5 w-3.5" />
                            PDF
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* ADD EMPLOYEE DIALOG */}
      <Dialog open={empDialogOpen} onOpenChange={setEmpDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Add Employee Profile</DialogTitle>
            <DialogDescription>
              Create a staff profile with initial monthly salary structure and optional kiosk PIN.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>Full Name</Label>
                <Input value={empName} onChange={(e) => setEmpName(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label>Employee Code (optional)</Label>
                <Input
                  placeholder="Auto e.g. EMP-0001"
                  value={empCode}
                  onChange={(e) => setEmpCode(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>Designation</Label>
                <Input
                  placeholder="e.g. Sales Associate"
                  value={empDesignation}
                  onChange={(e) => setEmpDesignation(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Department</Label>
                <Input
                  placeholder="e.g. Retail Floor"
                  value={empDepartment}
                  onChange={(e) => setEmpDepartment(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-1.5">
                <Label>Branch</Label>
                <Select value={empBranchId} onValueChange={setEmpBranchId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Branch" />
                  </SelectTrigger>
                  <SelectContent>
                    {(branchesQuery.data ?? []).map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>Phone</Label>
                <Input value={empPhone} onChange={(e) => setEmpPhone(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label>Kiosk PIN (4-8 digits)</Label>
                <Input
                  type="password"
                  value={empKioskPin}
                  onChange={(e) => setEmpKioskPin(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="grid gap-1.5">
                <Label>Base Salary</Label>
                <Input
                  type="number"
                  value={empBaseSalary}
                  onChange={(e) => setEmpBaseSalary(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>House Rent</Label>
                <Input
                  type="number"
                  value={empHouseRent}
                  onChange={(e) => setEmpHouseRent(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Transport</Label>
                <Input
                  type="number"
                  value={empTransport}
                  onChange={(e) => setEmpTransport(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Medical</Label>
                <Input
                  type="number"
                  value={empMedical}
                  onChange={(e) => setEmpMedical(e.target.value)}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEmpDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createEmployeeMutation.mutate()}
              disabled={createEmployeeMutation.isPending || !empName || !empDesignation}
            >
              {createEmployeeMutation.isPending ? 'Saving...' : 'Create Employee'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MANUAL ATTENDANCE DIALOG */}
      <Dialog open={attDialogOpen} onOpenChange={setAttDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Manual Attendance</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label>Employee</Label>
              <Select value={attEmployeeId} onValueChange={setAttEmployeeId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {(employeesQuery.data?.items ?? []).map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name} ({e.employee_code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Date</Label>
                <Input
                  type="date"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Status</Label>
                <Select
                  value={attStatus}
                  onValueChange={(v) => setAttStatus(v as AttendanceStatus)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PRESENT">Present</SelectItem>
                    <SelectItem value="LATE">Late</SelectItem>
                    <SelectItem value="HALF_DAY">Half Day</SelectItem>
                    <SelectItem value="ABSENT">Absent</SelectItem>
                    <SelectItem value="PAID_LEAVE">Paid Leave</SelectItem>
                    <SelectItem value="UNPAID_LEAVE">Unpaid Leave</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>Overtime Minutes</Label>
              <Input
                type="number"
                value={attOvertimeMin}
                onChange={(e) => setAttOvertimeMin(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAttDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => recordAttendanceMutation.mutate()}
              disabled={recordAttendanceMutation.isPending || !attEmployeeId}
            >
              Save Attendance
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* LEAVE DIALOG */}
      <Dialog open={leaveDialogOpen} onOpenChange={setLeaveDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Leave Request</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label>Employee</Label>
              <Select value={leaveEmployeeId} onValueChange={setLeaveEmployeeId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {(employeesQuery.data?.items ?? []).map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Leave Type</Label>
                <Select value={leaveType} onValueChange={(v) => setLeaveType(v as LeaveType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASUAL">Casual</SelectItem>
                    <SelectItem value="SICK">Sick</SelectItem>
                    <SelectItem value="ANNUAL">Annual</SelectItem>
                    <SelectItem value="UNPAID">Unpaid</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={leaveIsPaid}
                    onChange={(e) => setLeaveIsPaid(e.target.checked)}
                  />
                  Paid Leave
                </label>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Start Date</Label>
                <Input
                  type="date"
                  value={leaveStart}
                  onChange={(e) => setLeaveStart(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>End Date</Label>
                <Input
                  type="date"
                  value={leaveEnd}
                  onChange={(e) => setLeaveEnd(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>Reason</Label>
              <Textarea
                rows={2}
                value={leaveReason}
                onChange={(e) => setLeaveReason(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLeaveDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createLeaveMutation.mutate()}
              disabled={createLeaveMutation.isPending || !leaveEmployeeId}
            >
              Submit Leave
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ADVANCE DIALOG */}
      <Dialog open={advDialogOpen} onOpenChange={setAdvDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue Salary Advance</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label>Employee</Label>
              <Select value={advEmployeeId} onValueChange={setAdvEmployeeId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {(employeesQuery.data?.items ?? []).map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Amount ({currency})</Label>
                <Input
                  type="number"
                  value={advAmount}
                  onChange={(e) => setAdvAmount(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Monthly Recovery Cap</Label>
                <Input
                  type="number"
                  value={advMonthlyRecovery}
                  onChange={(e) => setAdvMonthlyRecovery(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>Disburse From Account (optional)</Label>
              <Select value={advAccountId} onValueChange={setAdvAccountId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Do not post account outflow now</SelectItem>
                  {(accountsQuery.data?.accounts ?? []).map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.name} ({fromPaisa(acc.current_balance_paisa).toFixed(2)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Reason</Label>
              <Input value={advReason} onChange={(e) => setAdvReason(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdvDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createAdvanceMutation.mutate()}
              disabled={createAdvanceMutation.isPending || !advEmployeeId}
            >
              Issue Advance
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* COMMISSION RULE DIALOG */}
      <Dialog open={commDialogOpen} onOpenChange={setCommDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Commission Rule</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1.5">
              <Label>Rule Name</Label>
              <Input
                placeholder="e.g. Sales Revenue 2%"
                value={commName}
                onChange={(e) => setCommName(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Target Employee</Label>
              <Select value={commEmployeeId} onValueChange={setCommEmployeeId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Linked Sales Staff</SelectItem>
                  {(employeesQuery.data?.items ?? []).map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="grid gap-1.5">
                <Label>Basis</Label>
                <Select
                  value={commBasis}
                  onValueChange={(v) => setCommBasis(v as CommissionBasis)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SALES_REVENUE">Sales Revenue</SelectItem>
                    <SelectItem value="GROSS_PROFIT">Gross Profit</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>Rate (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={commRate}
                  onChange={(e) => setCommRate(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Min Threshold</Label>
                <Input
                  type="number"
                  value={commThreshold}
                  onChange={(e) => setCommThreshold(e.target.value)}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCommDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createCommissionMutation.mutate()}
              disabled={createCommissionMutation.isPending || !commName}
            >
              Create Rule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* GENERATE PAYROLL RUN DIALOG */}
      <Dialog open={runDialogOpen} onOpenChange={setRunDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Generate Monthly Payroll Run</DialogTitle>
            <DialogDescription>
              Computes attendance proration, sales/profit commissions, and advance recoveries.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Year</Label>
                <Input
                  type="number"
                  value={runYear}
                  onChange={(e) => setRunYear(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label>Month (1-12)</Label>
                <Input
                  type="number"
                  min={1}
                  max={12}
                  value={runMonth}
                  onChange={(e) => setRunMonth(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>Notes (optional)</Label>
              <Textarea
                rows={2}
                value={runNotes}
                onChange={(e) => setRunNotes(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRunDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setTab('payroll');
                createPayrollRunMutation.mutate();
              }}
              disabled={createPayrollRunMutation.isPending}
            >
              {createPayrollRunMutation.isPending ? 'Generating...' : 'Generate Draft'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* PAY PAYROLL RUN DIALOG */}
      <Dialog open={Boolean(payingRun)} onOpenChange={(o) => !o && setPayingRun(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark {payingRun?.run_number} as Paid</DialogTitle>
            <DialogDescription>
              Creates a Staff Payroll expense, deducts from the selected money account, and marks
              scheduled salary advances as recovered.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="rounded border bg-muted/40 p-3 text-sm">
              Total Net Payable:{' '}
              <span className="font-bold">
                <MoneyDisplay paisa={payingRun?.total_net_paisa ?? 0} currency={currency} />
              </span>
            </div>
            <div className="grid gap-1.5">
              <Label>Pay From Account</Label>
              <Select value={payAccountId} onValueChange={setPayAccountId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {(accountsQuery.data?.accounts ?? []).map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.name} ({fromPaisa(acc.current_balance_paisa).toFixed(2)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayingRun(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => payRunMutation.mutate()}
              disabled={payRunMutation.isPending || !payAccountId}
            >
              {payRunMutation.isPending ? 'Processing...' : 'Confirm & Pay'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
