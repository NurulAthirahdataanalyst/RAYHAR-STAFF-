import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { TablePagination } from '@/components/common/TablePagination';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertCircle,
  ArrowLeft,
  FileText,
  ShieldAlert,
  User,
  UserCog,
  Users,
} from 'lucide-react';
import { useReactToPrint } from 'react-to-print';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/config/api';
import { useAuth } from '@/contexts/AuthContext';
import { CompanyDepartment } from '@/modules/multi-company/types/multiCompany.types';
import { LeaveStatusDecisionBy } from '@/components/leave/ApprovalHistoryTimeline';

type DepartmentEmployee = {
  user_id: string;
  full_name: string;
  email: string;
  branch?: string;
  permanent_branch?: string;
  department?: string;
  role: string;
  role_name?: string;
  status: string;
  today_status: string;
  annual_leave_balance: number;
  pending_leaves: number;
  approved_leaves: number;
  rejected_leaves: number;
  total_leave_requests: number;
  mc_leaves: number;
  days_present: number;
  attendance_rate: number | null;
};

function renderTodayStatusBadge(status: string) {
  const baseClasses =
    'inline-flex items-center justify-center px-2.5 py-0.5 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap';

  if (status === 'Present (On Time)' || status === 'Present') {
    return (
      <span
        className={`${baseClasses} bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30`}
      >
        {status}
      </span>
    );
  }
  if (status === 'Present (Late)') {
    return (
      <span
        className={`${baseClasses} bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30`}
      >
        {status}
      </span>
    );
  }
  if (status === 'Outstation') {
    return (
      <span
        className={`${baseClasses} bg-pink-50 dark:bg-pink-500/10 text-pink-700 dark:text-pink-300 border-pink-200 dark:border-pink-500/30`}
      >
        {status}
      </span>
    );
  }
  if (status === 'On Leave') {
    return (
      <span
        className={`${baseClasses} bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30`}
      >
        {status}
      </span>
    );
  }
  if (status === 'Company Leave') {
    return (
      <span
        className={`${baseClasses} bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-500/30`}
      >
        {status}
      </span>
    );
  }
  return (
    <span
      className={`${baseClasses} bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30`}
    >
      {status || 'Absent'}
    </span>
  );
}

const normalizeDept = (name?: string | null) =>
  String(name || '')
    .toLowerCase()
    .replace(/\bdepartment\b/g, '')
    .trim();

const isHeadOfDepartment = (emp: Partial<DepartmentEmployee> | null | undefined): boolean => {
  if (!emp) return false;
  const r = String(emp.role || '').toLowerCase().trim();
  const rn = String(emp.role_name || '').toLowerCase().trim();
  const cleaned = r.replace(/[\s_-]+/g, '');
  const cleanedRn = rn.replace(/[\s_-]+/g, '');
  return (
    cleaned === 'headofdepartment' ||
    cleaned === 'hod' ||
    cleanedRn === 'headofdepartment' ||
    cleanedRn === 'hod' ||
    r === 'head_of_department' ||
    rn === 'head of department'
  );
};

const formatRoleDisplay = (role?: string, roleName?: string) => {
  if (role === 'operation_manager' || role === 'finance_manager') return 'Operation Manager';
  if (role === 'hr_admin') return 'HR Admin';
  if (roleName && roleName.trim()) return roleName;
  if (!role) return 'Employee';
  return String(role)
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
};

interface DepartmentDetailViewProps {
  department: CompanyDepartment;
  companyId: number;
  onBack: () => void;
  onRefreshDepartments?: () => void;
}

export const DepartmentDetailView: React.FC<DepartmentDetailViewProps> = ({
  department,
  companyId,
  onBack,
  onRefreshDepartments,
}) => {
  const { user } = useAuth();
  const [employees, setEmployees] = useState<DepartmentEmployee[]>([]);
  const [loading, setLoading] = useState(false);
  const [employeeCurrentPage, setEmployeeCurrentPage] = useState(1);
  const [employeePageSize, setEmployeePageSize] = useState(10);
  const personnelTableRef = useRef<HTMLTableElement>(null);

  const [temporaryStaff, setTemporaryStaff] = useState<any[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [isStatsOpen, setIsStatsOpen] = useState(false);
  const [viewLeaveStatus, setViewLeaveStatus] = useState<'Approved' | 'Pending' | 'Rejected' | null>(null);
  const [employeeLeaves, setEmployeeLeaves] = useState<any[]>([]);
  const [loadingLeaves, setLoadingLeaves] = useState(false);

  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [selectedNewHod, setSelectedNewHod] = useState('');
  const [isTransferring, setIsTransferring] = useState(false);

  const handlePrint = useReactToPrint({});

  const matchesDepartment = (empDept?: string | null) => {
    if (!empDept || !department?.name) return false;
    const normEmp = normalizeDept(empDept);
    const normTarget = normalizeDept(department.name);
    return (
      normEmp === normTarget ||
      empDept.trim().toLowerCase() === department.name.trim().toLowerCase()
    );
  };

  const fetchDepartmentEmployees = async () => {
    if (!department?.name) return;
    setLoading(true);
    try {
      const [empRes, assignRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/employees?company_id=${companyId}&status=Active`),
        fetch(`${API_BASE_URL}/api/work-assignments-all`).catch(() => null),
      ]);
      const empData = await empRes.json();

      if (empData?.success) {
        const list = (empData.employees || []).filter((e: DepartmentEmployee) =>
          matchesDepartment(e.department)
        );
        setEmployees(list);
        setEmployeeCurrentPage(1);
        setSelectedEmployeeId(list.length > 0 ? list[0].user_id : '');
      } else {
        setEmployees([]);
      }

      if (assignRes && assignRes.ok) {
        const assignData = await assignRes.json();
        if (assignData?.success && Array.isArray(assignData.assignments)) {
          setTemporaryStaff(assignData.assignments);
        }
      }
    } catch (err) {
      console.error('Department employee fetch error:', err);
      setEmployees([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchDepartmentEmployees();
  }, [department.name, companyId]);

  useEffect(() => {
    const handleRefresh = () => {
      void fetchDepartmentEmployees();
    };
    window.addEventListener('app:refresh', handleRefresh);
    return () => window.removeEventListener('app:refresh', handleRefresh);
  }, [department.name, companyId]);

  useEffect(() => {
    const fetchLeaves = async () => {
      if (!viewLeaveStatus || !selectedEmployeeId) {
        setEmployeeLeaves([]);
        return;
      }
      setLoadingLeaves(true);
      try {
        const response = await fetch(
          `${API_BASE_URL}/api/leave-requests?userId=${encodeURIComponent(selectedEmployeeId)}`
        );
        const data = await response.json();
        setEmployeeLeaves(data.success ? data.leaveRequests || [] : []);
      } catch (err) {
        console.error('Error fetching leaves:', err);
        setEmployeeLeaves([]);
      } finally {
        setLoadingLeaves(false);
      }
    };
    void fetchLeaves();
  }, [viewLeaveStatus, selectedEmployeeId]);

  const paginatedEmployees = useMemo(() => {
    const start = (employeeCurrentPage - 1) * employeePageSize;
    return employees.slice(start, start + employeePageSize);
  }, [employees, employeeCurrentPage, employeePageSize]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.user_id === selectedEmployeeId),
    [employees, selectedEmployeeId]
  );

  const currentHod = useMemo(
    () =>
      employees.find(
        (e) => isHeadOfDepartment(e) && String(e.status || '').toLowerCase() === 'active'
      ),
    [employees]
  );

  const candidateHods = useMemo(
    () => employees.filter((e) => !isHeadOfDepartment(e)),
    [employees]
  );

  const isAdmin =
    user?.role === 'hr_admin' ||
    user?.role === 'managing_director' ||
    user?.role === 'super_admin';

  const handleHodTransfer = async () => {
    if (!selectedNewHod) {
      toast.error('Please select a new HOD');
      return;
    }
    setIsTransferring(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/departments/hod-transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          departmentName: department.name,
          newHodUserId: selectedNewHod,
          changedByUserId: user?.user_id,
          branch: currentHod?.permanent_branch || currentHod?.branch || 'HQ',
        }),
      });
      const data = await response.json();
      if (data.success) {
        toast.success('HOD updated successfully');
        setTransferModalOpen(false);
        setSelectedNewHod('');
        await fetchDepartmentEmployees();
        onRefreshDepartments?.();
      } else {
        toast.error(data.error || 'Failed to update HOD');
      }
    } catch (error) {
      console.error('HOD Transfer Error:', error);
      toast.error('An error occurred during transfer');
    } finally {
      setIsTransferring(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 lg:gap-6">
        <div className="min-w-0 flex-1">
          <Button
            type="button"
            variant="ghost"
            className="mb-1 gap-2 px-0 text-foreground hover:bg-transparent hover:text-[#942392] transition-colors touch-target no-global-hover cursor-pointer"
            onClick={onBack}
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="text-[10px] print:text-[13px] font-black uppercase tracking-widest">
              Back to departments
            </span>
          </Button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight truncate">
              {department.name}
            </h2>
            {department.code && (
              <Badge
                variant="outline"
                className="font-mono text-[10px] sm:text-xs bg-muted/30 border-border/60 px-3 py-1"
              >
                {department.code}
              </Badge>
            )}
            <Badge
              variant="outline"
              className="text-[10px] sm:text-xs font-extrabold uppercase tracking-wider border-[#942392]/30 bg-[#942392]/10 text-[#942392] dark:text-[#f885d5] px-3 py-1"
            >
              {employees.length} {employees.length === 1 ? 'Staff' : 'Staff'}
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground font-medium mt-1">
            Department staff overview, head of department, and attendance analytics
          </p>
        </div>

        {/* Head of Department Summary Card */}
        <div className="flex-shrink-0 bg-card border-2 border-slate-200 dark:border-slate-700 rounded-xl p-3 shadow-md self-start min-w-[240px]">
          <div className="flex items-center justify-between gap-3 mb-1.5">
            <span className="text-[10px] print:text-[13px] font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
              <UserCog className="w-3.5 h-3.5 text-[#942392]" />
              Head of Department
            </span>
            {isAdmin && candidateHods.length > 0 && (
              <Dialog open={transferModalOpen} onOpenChange={setTransferModalOpen}>
                <DialogTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-2.5 rounded-full text-[10px] font-black uppercase tracking-wider border-[#942392]/30 text-[#942392] hover:bg-[#942392]/10 cursor-pointer"
                  >
                    {currentHod ? 'Transfer' : 'Assign'}
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-[425px] rounded-[25px] p-6 border-border/50">
                  <DialogHeader>
                    <DialogTitle className="text-xl font-black flex items-center gap-2">
                      <ShieldAlert className="w-5 h-5 text-amber-500" />
                      HOD Transfer Validation
                    </DialogTitle>
                    <DialogDescription className="text-sm pt-3">
                      Assigning a new Head of Department will automatically update{' '}
                      {currentHod?.full_name || 'the current HOD'} to a standard employee role.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="py-5 space-y-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-foreground">
                      Select New HOD
                    </label>
                    <Select value={selectedNewHod} onValueChange={setSelectedNewHod}>
                      <SelectTrigger className="w-full h-11 rounded-xl">
                        <SelectValue placeholder="Choose a staff member" />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl">
                        {candidateHods.map((emp) => (
                          <SelectItem key={emp.user_id} value={emp.user_id} className="rounded-lg">
                            {emp.full_name} ({emp.user_id})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <DialogFooter>
                    <Button
                      variant="outline"
                      onClick={() => setTransferModalOpen(false)}
                      className="rounded-xl border-border/50"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={handleHodTransfer}
                      disabled={isTransferring || !selectedNewHod}
                      className="rounded-xl bg-[#942392] hover:bg-[#800A7A] text-white"
                    >
                      {isTransferring ? 'Processing...' : 'Confirm'}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}
          </div>
          {currentHod ? (
            <div className="border-l-2 border-[#942392] pl-2.5">
              <p className="text-xs font-black text-foreground">{currentHod.full_name}</p>
              <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
                {currentHod.user_id}
              </p>
            </div>
          ) : (
            <div className="border-l-2 border-amber-500 pl-2.5 flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="text-xs font-bold">No HOD Assigned</span>
            </div>
          )}
        </div>
      </div>

      {loading ? (
        <Card className="border border-border dark:border-neutral-800 shadow-xs overflow-hidden bg-card/60 backdrop-blur-md rounded-[24px]">
          <CardContent className="p-0">
            <div className="divide-y divide-border/50">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="p-5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 w-56 sm:w-64 shrink-0">
                    <Skeleton className="w-10 h-10 rounded-xl shrink-0" />
                    <div className="space-y-1.5">
                      <Skeleton className={`h-4 ${idx % 2 === 0 ? 'w-44' : 'w-36'} rounded`} />
                      <Skeleton className="h-2.5 w-28 rounded" />
                    </div>
                  </div>
                  <div className="w-28 hidden sm:block">
                    <Skeleton className={`h-3.5 ${idx % 2 === 0 ? 'w-28' : 'w-24'} rounded`} />
                  </div>
                  <Skeleton className="h-4 w-20 rounded hidden md:block" />
                  <Skeleton className="h-6 w-24 rounded-full" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border border-border dark:border-neutral-800 shadow-xs overflow-hidden bg-card/60 backdrop-blur-md rounded-[24px]">
          <CardContent className="p-0">
            <div className="hidden md:block overflow-x-auto">
              <table ref={personnelTableRef} className="w-full text-sm scroll-mt-20">
                <thead>
                  <tr className="bg-muted/30 text-foreground border-b border-border">
                    <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                      Personnel
                    </th>
                    <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                      Position
                    </th>
                    <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                      Branch
                    </th>
                    <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                      Leave Balance
                    </th>
                    <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                      Attendance
                    </th>
                    <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                      Today
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {employees.length > 0 ? (
                    paginatedEmployees.map((employee) => (
                      <tr
                        key={employee.user_id}
                        className={`cursor-pointer transition-colors group hover:bg-[#942392]/5 ${
                          selectedEmployee?.user_id === employee.user_id ? 'bg-[#942392]/10' : ''
                        }`}
                        onClick={() => {
                          setSelectedEmployeeId(employee.user_id);
                          setIsStatsOpen(true);
                        }}
                      >
                        <td className="py-4 px-6">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl bg-[#942392]/10 flex items-center justify-center text-[9px] print:text-[13px] font-black text-[#942392] group-hover:scale-110 transition-transform">
                              {employee.full_name
                                .split(' ')
                                .map((n) => n[0])
                                .join('')
                                .slice(0, 2)
                                .toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-foreground group-hover:text-[#942392] transition-colors">
                                {employee.full_name}
                              </p>
                              <p className="text-[8px] print:text-[13px] text-foreground truncate font-medium uppercase tracking-widest">
                                {employee.user_id}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-4 px-6 font-bold text-foreground text-xs capitalize">
                          {formatRoleDisplay(employee.role, employee.role_name)}
                        </td>
                        <td className="py-4 px-6 font-bold text-foreground text-xs uppercase">
                          {employee.branch || '—'}
                        </td>
                        <td className="py-4 px-6 font-bold text-foreground text-xs uppercase">
                          {Number(employee.annual_leave_balance || 0).toFixed(1)} DAYS
                        </td>
                        <td className="py-4 px-6 font-bold text-foreground text-xs">
                          {employee.attendance_rate || 0}%
                        </td>
                        <td className="py-4 px-6">
                          {renderTodayStatusBadge(employee.today_status)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-foreground italic font-medium">
                        No personnel found in this department.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-border/50">
              {employees.length > 0 ? (
                paginatedEmployees.map((employee) => (
                  <div
                    key={employee.user_id}
                    className="p-4 active:bg-[#942392]/5 transition-colors flex items-center gap-4 cursor-pointer"
                    onClick={() => {
                      setSelectedEmployeeId(employee.user_id);
                      setIsStatsOpen(true);
                    }}
                  >
                    <div className="w-12 h-12 rounded-2xl bg-[#942392]/10 flex items-center justify-center text-sm font-black text-[#942392] shrink-0">
                      {employee.full_name
                        .split(' ')
                        .map((n) => n[0])
                        .join('')
                        .slice(0, 2)
                        .toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <p className="font-black text-sm text-foreground truncate">
                          {employee.full_name}
                        </p>
                        {renderTodayStatusBadge(employee.today_status)}
                      </div>
                      <div className="flex items-center gap-2 text-[10px] print:text-[13px] font-bold text-foreground uppercase tracking-wider">
                        <span>ID: {employee.user_id}</span>
                        <span className="opacity-30">•</span>
                        <span>{employee.branch || '—'}</span>
                        <span className="opacity-30">•</span>
                        <span>Rate: {employee.attendance_rate || 0}%</span>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-12 text-center text-foreground italic font-medium p-6">
                  No personnel found in this department.
                </div>
              )}
            </div>

            <TablePagination
              currentPage={employeeCurrentPage}
              totalItems={employees.length}
              pageSize={employeePageSize}
              onPageChange={setEmployeeCurrentPage}
              onPageSizeChange={setEmployeePageSize}
              tableRef={personnelTableRef}
            />
          </CardContent>
        </Card>
      )}

      {/* Temporary Staff On Duty in Department */}
      {!loading && (() => {
        const deptTempStaff = temporaryStaff.filter((a: any) =>
          matchesDepartment(a.assigned_department || a.department)
        );
        if (deptTempStaff.length === 0) return null;

        const now = new Date();
        const activeTemp = deptTempStaff.filter((a: any) => {
          if (a.status !== 'Active') return false;
          const start = new Date(a.start_date);
          const end = a.end_date ? new Date(a.end_date) : new Date('2099-12-31');
          start.setHours(0, 0, 0, 0);
          end.setHours(23, 59, 59, 999);
          return now >= start && now <= end;
        });

        if (activeTemp.length === 0) return null;

        return (
          <div className="mt-6 space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wider text-foreground">
              Temporary Staff On Duty
            </h3>
            <Card className="border border-border dark:border-neutral-800 shadow-xs overflow-hidden bg-card/60 backdrop-blur-md rounded-[24px]">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-purple-500/10 text-purple-900 dark:text-purple-100 border-b border-purple-500/20">
                        <th className="text-left py-4 px-6 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                          Personnel
                        </th>
                        <th className="text-left py-4 px-6 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                          Permanent Branch
                        </th>
                        <th className="text-left py-4 px-6 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                          Assignment Period
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {activeTemp.map((assignment: any) => (
                        <tr key={assignment.id} className="hover:bg-purple-500/5 transition-colors">
                          <td className="py-4 px-6">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-xl bg-purple-500/20 flex items-center justify-center text-[9px] font-black text-purple-700 dark:text-purple-300">
                                {String(assignment.name || '??')
                                  .split(' ')
                                  .map((n: string) => n[0])
                                  .join('')
                                  .slice(0, 2)
                                  .toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-foreground text-sm">{assignment.name}</p>
                                <p className="text-[8px] text-foreground truncate font-medium uppercase tracking-widest flex items-center gap-1">
                                  <span className="px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300">
                                    TEMP
                                  </span>
                                  {assignment.employee}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-4 px-6 font-semibold text-foreground text-sm">
                            {assignment.primary_branch || 'HQ'}
                          </td>
                          <td className="py-4 px-6 text-sm font-semibold text-foreground uppercase">
                            {new Date(assignment.start_date)
                              .toLocaleDateString('en-GB', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              })
                              .toUpperCase()}{' '}
                            -{' '}
                            {assignment.end_date
                              ? new Date(assignment.end_date)
                                  .toLocaleDateString('en-GB', {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                  })
                                  .toUpperCase()
                              : 'ONGOING'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        );
      })()}

      {/* STAFF PROFILE DIALOG */}
      <Dialog open={isStatsOpen} onOpenChange={setIsStatsOpen}>
        <DialogContent className="max-w-2xl w-full overflow-hidden max-h-[90vh] p-0 gap-0 flex flex-col [&>button]:text-white [&>button]:hover:text-white/80">
          <div className="p-6 bg-gradient-to-r from-[#942392] to-purple-500 text-white flex justify-between items-start shrink-0 border-b border-white/20">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-white/20 rounded-xl">
                <User className="w-6 h-6 text-white" />
              </div>
              <div>
                <DialogTitle className="text-lg font-black uppercase tracking-tight m-0 text-white">
                  STAFF PROFILE
                </DialogTitle>
                <DialogDescription className="text-xs font-bold uppercase tracking-wider text-white/80 m-0 mt-1">
                  VIEW AND ANALYZE STAFF METRICS
                </DialogDescription>
              </div>
            </div>
          </div>
          <div className="p-6 overflow-y-auto space-y-4 flex-1">
            {selectedEmployee ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-card p-6 rounded-[24px] border border-border/50 flex flex-col items-center text-center shadow-sm">
                  <div className="w-24 h-24 rounded-2xl bg-[#942392] flex items-center justify-center text-white text-2xl font-black shadow-xl mb-4">
                    {selectedEmployee.full_name.charAt(0)}
                  </div>
                  <h2 className="text-xl font-black text-foreground leading-tight">
                    {selectedEmployee.full_name}
                  </h2>
                  <p className="text-sm font-bold text-[#942392] mt-1">{selectedEmployee.email}</p>
                  <Badge
                    variant="secondary"
                    className="mt-4 text-[8px] uppercase font-black px-3 py-1 bg-[#942392]/10 text-[#942392] border-none"
                  >
                    {formatRoleDisplay(selectedEmployee.role, selectedEmployee.role_name)}
                  </Badge>

                  <div className="mt-6 pt-6 border-t border-border/50 w-full space-y-3">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-slate-900 dark:text-slate-100 uppercase tracking-widest">
                        User ID
                      </span>
                      <span className="font-black text-foreground">{selectedEmployee.user_id}</span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-slate-900 dark:text-slate-100 uppercase tracking-widest">
                        Branch
                      </span>
                      <span className="font-black text-foreground">
                        {selectedEmployee.branch || '—'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-slate-900 dark:text-slate-100 uppercase tracking-widest">
                        Department
                      </span>
                      <span className="font-black text-foreground">
                        {selectedEmployee.department || department.name}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-slate-900 dark:text-slate-100 uppercase tracking-widest">
                        Status
                      </span>
                      <Badge
                        className={`text-white font-black text-[9px] h-5 ${
                          selectedEmployee.status === 'Active' ? 'bg-emerald-500' : 'bg-rose-500'
                        }`}
                      >
                        {selectedEmployee.status || 'Active'}
                      </Badge>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-[16px] border border-border/50 p-4 bg-card/50">
                      <p className="text-2xl font-black text-foreground">
                        {Number(selectedEmployee.annual_leave_balance || 0).toFixed(1)}
                      </p>
                      <p className="text-[10px] font-black uppercase tracking-wider text-foreground">
                        Leave Balance
                      </p>
                    </div>
                    <div className="rounded-[16px] border border-border/50 p-4 bg-card/50">
                      <p className="text-2xl font-black text-foreground">
                        {selectedEmployee.attendance_rate || 0}%
                      </p>
                      <p className="text-[10px] font-black uppercase tracking-wider text-foreground">
                        Attendance
                      </p>
                    </div>
                    <div className="rounded-[16px] border border-border/50 p-4 bg-card/50">
                      <p className="text-2xl font-black text-foreground">
                        {selectedEmployee.pending_leaves}
                      </p>
                      <p className="text-[10px] font-black uppercase tracking-wider text-foreground">
                        Pending
                      </p>
                    </div>
                    <div className="rounded-[16px] border border-border/50 p-4 bg-card/50">
                      <p className="text-2xl font-black text-foreground">
                        {selectedEmployee.mc_leaves || 0}
                      </p>
                      <p className="text-[10px] font-black uppercase tracking-wider text-foreground">
                        Total MC
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 mt-4">
                    <p className="text-xs font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest px-1">
                      Quick Links
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      <button
                        type="button"
                        className="flex items-center justify-between w-full rounded-[14px] bg-emerald-500/10 px-4 py-3 hover:bg-emerald-500/20 transition-all border border-emerald-500/20 group cursor-pointer"
                        onClick={() => setViewLeaveStatus('Approved')}
                      >
                        <span className="text-xs font-black text-emerald-700 dark:text-emerald-300">
                          Approved Leaves
                        </span>
                        <Badge className="bg-[#228b22] text-white font-black h-5 text-[8px]">
                          {selectedEmployee.approved_leaves}
                        </Badge>
                      </button>
                      <button
                        type="button"
                        className="flex items-center justify-between w-full rounded-[14px] bg-amber-500/10 px-4 py-3 hover:bg-amber-500/20 transition-all border border-amber-500/20 group cursor-pointer"
                        onClick={() => setViewLeaveStatus('Pending')}
                      >
                        <span className="text-xs font-black text-amber-700 dark:text-amber-300">
                          Pending Approvals
                        </span>
                        <Badge className="bg-amber-500 text-white font-black h-5 text-[8px]">
                          {selectedEmployee.pending_leaves}
                        </Badge>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-20 text-foreground opacity-40">
                <Users className="w-16 h-16 mb-4" />
                <p className="text-xs font-black uppercase tracking-widest">Select staff to view</p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* LEAVE DETAILS DIALOG */}
      <Dialog
        open={!!viewLeaveStatus}
        onOpenChange={(open) => !open && setViewLeaveStatus(null)}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] border-none shadow-2xl rounded-[32px] p-0 overflow-hidden flex flex-col [&>button]:text-white [&>button]:hover:text-white/80">
          <div className="p-6 bg-gradient-to-r from-[#942392] to-purple-500 text-white">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-3 text-white text-xl font-black tracking-tight">
                <FileText className="h-6 w-6" />
                {viewLeaveStatus} Records
              </DialogTitle>
              <DialogDescription className="text-white/80 font-bold">
                Reviewing leave history for {selectedEmployee?.full_name}
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
            {loadingLeaves ? (
              <div className="space-y-3">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-xl border border-border/50 flex items-center justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <Skeleton className="h-4 w-36 rounded" />
                      <Skeleton className="h-3 w-44 rounded" />
                    </div>
                    <Skeleton className="h-7 w-20 rounded-lg" />
                  </div>
                ))}
              </div>
            ) : (
              (() => {
                const matching = employeeLeaves.filter((req) => {
                  const status = (req.status || '').toLowerCase().trim();
                  const viewStatus = (viewLeaveStatus || '').toLowerCase().trim();
                  if (viewStatus === 'pending') return status.includes('pending');
                  return status === viewStatus;
                });

                if (matching.length === 0) {
                  return (
                    <div className="py-16 text-center flex flex-col items-center gap-3 opacity-30">
                      <FileText className="w-12 h-12" />
                      <p className="text-sm font-black uppercase tracking-widest">
                        No matching records found
                      </p>
                    </div>
                  );
                }

                return matching.map((req) => (
                  <div
                    key={req.leave_id}
                    id={`dept-leave-form-${req.leave_id}`}
                    className="rounded-[24px] border border-border/50 p-5 sm:p-6 space-y-5 bg-card shadow-sm"
                  >
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById(`dept-leave-form-${req.leave_id}`);
                          if (!el) return;
                          const originalTitle = document.title;
                          document.title = `Leave_Form_${selectedEmployee?.full_name?.replace(/ /g, '_') || 'Staff'}_${req.start_date}`;
                          handlePrint(() => el);
                          setTimeout(() => {
                            document.title = originalTitle;
                          }, 500);
                        }}
                        className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest bg-[#942392] text-white px-3 py-2 rounded-xl hover:bg-[#5e0080] transition-colors shadow-md cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Save to PDF
                      </button>
                    </div>

                    <div className="text-center border-b-2 border-foreground/50 dark:border-purple-500/50 pb-4">
                      <h2 className="text-2xl font-black tracking-tighter text-foreground dark:text-purple-400">
                        RAYHAR GROUP
                      </h2>
                      <p className="text-[10px] font-black tracking-[0.2em] uppercase opacity-60 dark:text-purple-300">
                        Permohonan Cuti Kakitangan
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-4 text-xs font-bold">
                      <div className="space-y-1">
                        <span className="text-[9px] uppercase font-black text-slate-950 dark:text-slate-50">
                          Nama Penuh
                        </span>
                        <p className="border-b pb-1 border-border/40 truncate">
                          {selectedEmployee?.full_name}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[9px] uppercase font-black text-slate-950 dark:text-slate-50">
                          Cawangan
                        </span>
                        <p className="border-b pb-1 border-border/40">
                          {selectedEmployee?.branch || 'HQ'}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[9px] uppercase font-black text-slate-950 dark:text-slate-50">
                          Jenis Cuti
                        </span>
                        <p className="border-b pb-1 border-border/40">{req.leave_type}</p>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[9px] uppercase font-black text-slate-950 dark:text-slate-50">
                          Status
                        </span>
                        <p
                          className={`font-black uppercase ${
                            req.status === 'Rejected'
                              ? 'text-rose-600'
                              : req.status === 'Approved'
                                ? 'text-emerald-600'
                                : 'text-[#942392]'
                          }`}
                        >
                          {req.status}
                          <LeaveStatusDecisionBy
                            status={req.status}
                            approvalHistory={
                              Array.isArray(req.approval_history) ? req.approval_history : []
                            }
                            approverRole={req.approver_role}
                            branch={selectedEmployee?.branch || 'HQ'}
                            department={selectedEmployee?.department || department.name}
                          />
                        </p>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[9px] uppercase font-black text-slate-950 dark:text-slate-50">
                          Dari
                        </span>
                        <p className="border-b pb-1 border-border/40">{req.from || req.start_date}</p>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[9px] uppercase font-black text-slate-950 dark:text-slate-50">
                          Hingga
                        </span>
                        <p className="border-b pb-1 border-border/40">{req.to || req.end_date}</p>
                      </div>
                    </div>
                  </div>
                ));
              })()
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
