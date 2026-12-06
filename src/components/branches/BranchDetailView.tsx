import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { TablePagination } from '@/components/common/TablePagination';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  ArrowLeft,
  Clock,
  FileText,
  MapPin,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { useReactToPrint } from 'react-to-print';
import { API_BASE_URL } from '@/config/api';
import { useAuth } from '@/contexts/AuthContext';
import { CompanyBranch, WorkSchedule } from '@/modules/multi-company/types/multiCompany.types';
import { toProperCase, formatBranchDisplayName } from '@/utils/branchUtils';
import { getBranchOperatingHoursDisplay } from '@/utils/scheduleZoneUtils';
import { LeaveStatusDecisionBy } from '@/components/leave/ApprovalHistoryTimeline';

type BranchEmployee = {
  department?: string;
  user_id: string;
  full_name: string;
  email: string;
  role: string;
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

interface BranchDetailViewProps {
  branch: CompanyBranch;
  workSchedules: WorkSchedule[];
  onBack: () => void;
  onEdit: (branch: CompanyBranch) => void;
  onDelete: (branch: CompanyBranch) => void;
  onOpenMap: (branch: CompanyBranch) => void;
  onOpenModes: (branch: CompanyBranch) => void;
}

export const BranchDetailView: React.FC<BranchDetailViewProps> = ({
  branch,
  workSchedules,
  onBack,
  onEdit,
  onDelete,
  onOpenMap,
  onOpenModes,
}) => {
  const { user } = useAuth();
  const [employees, setEmployees] = useState<BranchEmployee[]>([]);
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

  const handlePrint = useReactToPrint({});

  const fetchBranchEmployees = async () => {
    if (!branch?.code) return;
    setLoading(true);
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/branch-employees?branch=${encodeURIComponent(branch.code)}`
      );
      const data = await response.json();
      if (data.success) {
        const emps = data.employees || [];
        setEmployees(emps);
        setEmployeeCurrentPage(1);
        setSelectedEmployeeId(emps.length > 0 ? emps[0].user_id : '');
      }
    } catch (err) {
      console.error('Branch employee fetch error:', err);
      setEmployees([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchTemporaryStaff = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/work-assignments-all`);
      const data = await res.json();
      if (data.success) {
        const list = data.assignments || [];
        const missingBranches = Array.from(
          new Set(
            list
              .filter((a: any) => a.status === 'Active' && !a.today_status && a.primary_branch)
              .map((a: any) => a.primary_branch)
          )
        ) as string[];

        if (missingBranches.length > 0) {
          const statusMap: Record<string, string> = {};
          await Promise.all(
            missingBranches.map(async (br) => {
              try {
                const bRes = await fetch(
                  `${API_BASE_URL}/api/branch-employees?branch=${encodeURIComponent(br)}`
                );
                const bData = await bRes.json();
                if (bData.success && Array.isArray(bData.employees)) {
                  bData.employees.forEach((emp: any) => {
                    if (emp.user_id && emp.today_status) {
                      statusMap[emp.user_id] = emp.today_status;
                    }
                  });
                }
              } catch {
                // ignore
              }
            })
          );
          setTemporaryStaff(
            list.map((a: any) => ({
              ...a,
              today_status: a.today_status || statusMap[a.user_id] || 'Absent',
            }))
          );
        } else {
          setTemporaryStaff(list);
        }
      }
    } catch (e) {
      console.error('Failed to fetch temporary staff:', e);
    }
  };

  useEffect(() => {
    void fetchBranchEmployees();
    void fetchTemporaryStaff();
  }, [branch.code]);

  useEffect(() => {
    const handleRefresh = () => {
      void fetchBranchEmployees();
      void fetchTemporaryStaff();
    };
    window.addEventListener('app:refresh', handleRefresh);
    return () => window.removeEventListener('app:refresh', handleRefresh);
  }, [branch.code]);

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

  const isAdmin =
    user?.role === 'hr_admin' ||
    user?.role === 'managing_director' ||
    user?.role === 'super_admin';

  const displayName = formatBranchDisplayName(branch) || toProperCase(branch.name || branch.branch || branch.code);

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
              Back to branches
            </span>
          </Button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight truncate">
              {displayName}
            </h2>
            <Badge
              variant="outline"
              className="font-mono text-[10px] sm:text-xs bg-muted/30 border-border/60 px-3 py-1"
            >
              {branch.code}
            </Badge>
            {isAdmin && (
              <div className="flex flex-wrap items-center gap-1.5 ml-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenMap(branch)}
                  className="h-8 px-3 rounded-full text-xs font-bold hover:bg-[#942392]/10 hover:text-[#942392] hover:border-[#942392]/35 dark:hover:bg-[#942392]/20 dark:hover:text-purple-300 dark:hover:border-[#942392]/50 cursor-pointer"
                  title="Open map & edit coordinates"
                >
                  <MapPin className="w-3.5 h-3.5 mr-1 text-[#942392]" />
                  Map
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenModes(branch)}
                  className="h-8 px-3 rounded-full text-xs font-bold hover:bg-[#942392]/10 hover:text-[#942392] hover:border-[#942392]/35 dark:hover:bg-[#942392]/20 dark:hover:text-purple-300 dark:hover:border-[#942392]/50 cursor-pointer"
                  title="Multi-mode radius (Night shift, Emergency)"
                >
                  Modes
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onEdit(branch)}
                  className="h-8 px-3 rounded-full text-xs font-bold cursor-pointer"
                >
                  Edit Branch
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onDelete(branch)}
                  className="h-8 w-8 p-0 rounded-full text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/40 flex items-center justify-center shrink-0 cursor-pointer"
                  title={`Delete branch ${branch.code}`}
                  aria-label={`Delete branch ${branch.code}`}
                >
                  <Trash2 className="w-4 h-4 text-red-500" />
                </Button>
              </div>
            )}
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground font-medium mt-1">
            Branch staff overview, geofence configuration, and attendance analytics
          </p>
        </div>

        {(() => {
          const hoursDisplay = getBranchOperatingHoursDisplay(
            { ...branch, operating_zone: branch.operating_zone || 'ZONE_B' },
            workSchedules
          );
          return (
            <div className="flex-shrink-0 bg-card border-2 border-slate-200 dark:border-slate-700 rounded-xl p-3 shadow-md self-start">
              <p className="mb-2 flex items-center gap-2">
                <span className="text-[10px] print:text-[13px] font-bold text-foreground uppercase tracking-wider">
                  Operating Hours ({hoursDisplay.zoneLabel})
                </span>
                <Badge
                  variant="outline"
                  className="text-[8px] font-black uppercase px-1.5 py-0 border-[#942392]/30 text-[#942392]"
                >
                  {hoursDisplay.scheduleName}
                </Badge>
              </p>
              <div className="flex flex-wrap sm:flex-nowrap gap-4 sm:gap-6 text-[9px] print:text-[13px] text-foreground">
                <div className="space-y-1 border-l-2 border-[#942392] pl-2.5">
                  {hoursDisplay.openLines.map((line, idx) => (
                    <p key={idx} className="flex items-center gap-2">
                      <Clock className="w-3 h-3 text-[#942392]" /> {line}
                    </p>
                  ))}
                </div>
                {hoursDisplay.closedLines.length > 0 && (
                  <div className="space-y-1 border-l-2 border-rose-500 pl-2.5">
                    {hoursDisplay.closedLines.map((line, idx) => (
                      <p key={idx} className="flex items-center gap-2 text-rose-500/90">
                        <X className="w-3 h-3" /> {line}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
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
                  <div className="w-28 hidden sm:block"><Skeleton className={`h-3.5 ${idx % 2 === 0 ? 'w-28' : 'w-24'} rounded`} /></div>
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
                          {employee.role === 'operation_manager' || employee.role === 'finance_manager'
                            ? 'Operation Manager'
                            : employee.role === 'hr_admin'
                              ? 'HR Admin'
                              : employee.role
                                ? String(employee.role)
                                    .split('_')
                                    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                                    .join(' ')
                                : 'Employee'}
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
                      <td colSpan={5} className="py-12 text-center text-foreground italic font-medium">
                        No personnel found in this branch.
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
                        <span>Rate: {employee.attendance_rate || 0}%</span>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-12 text-center text-foreground italic font-medium p-6">
                  No personnel found.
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

      {/* Temporary Staff Sections */}
      {!loading && (
        <div className="mt-8 mb-4 space-y-8">
          {(() => {
            const branchTempStaff = temporaryStaff.filter(
              (a: any) => a.temp_branch === branch?.code
            );

            const onDutyStaff = branchTempStaff.filter((a: any) => {
              if (a.status !== 'Active') return false;
              const start = new Date(a.start_date);
              const end = new Date(a.end_date);
              start.setHours(0, 0, 0, 0);
              end.setHours(23, 59, 59, 999);
              const now = new Date();
              return now >= start && now <= end;
            });

            if (branchTempStaff.length === 0) return null;

            return (
              <>
                {onDutyStaff.length > 0 && (
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-wider text-foreground mb-4">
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
                                {branch?.code === 'HQ' && (
                                  <th className="text-left py-4 px-6 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                                    Department
                                  </th>
                                )}
                                <th className="text-left py-4 px-6 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                                  Assignment Period
                                </th>
                                <th className="text-left py-4 px-6 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                                  Today Status
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/50">
                              {onDutyStaff.map((assignment: any) => (
                                <tr
                                  key={`duty-${assignment.id}`}
                                  className="hover:bg-purple-500/5 transition-colors"
                                >
                                  <td className="py-4 px-6">
                                    <div className="flex items-center gap-3">
                                      <div className="w-9 h-9 rounded-xl bg-purple-500/20 flex items-center justify-center text-[9px] font-black text-purple-700 dark:text-purple-300">
                                        {assignment.name
                                          .split(' ')
                                          .map((n: string) => n[0])
                                          .join('')
                                          .slice(0, 2)
                                          .toUpperCase()}
                                      </div>
                                      <div className="min-w-0">
                                        <p className="font-bold text-foreground text-sm">
                                          {assignment.name}
                                        </p>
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
                                    {branch?.code === 'HQ'
                                      ? assignment.primary_branch
                                      : `${assignment.primary_branch}${assignment.department ? ` • ${assignment.department}` : ''}`}
                                  </td>
                                  {branch?.code === 'HQ' && (
                                    <td className="py-4 px-6 font-semibold text-foreground text-sm">
                                      {assignment.assigned_department ||
                                        assignment.department ||
                                        'All Departments'}
                                    </td>
                                  )}
                                  <td className="py-4 px-6 text-sm font-semibold text-foreground uppercase">
                                    {new Date(assignment.start_date)
                                      .toLocaleDateString('en-GB', {
                                        day: 'numeric',
                                        month: 'short',
                                        year: 'numeric',
                                      })
                                      .toUpperCase()}{' '}
                                    -{' '}
                                    {new Date(assignment.end_date)
                                      .toLocaleDateString('en-GB', {
                                        day: 'numeric',
                                        month: 'short',
                                        year: 'numeric',
                                      })
                                      .toUpperCase()}
                                  </td>
                                  <td className="py-4 px-6">
                                    {renderTodayStatusBadge(assignment.today_status || 'Absent')}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                )}

                <div>
                  <h3 className="text-sm font-black uppercase tracking-wider text-foreground mb-4">
                    History of Temporary Staff
                  </h3>
                  <Card className="border border-border dark:border-neutral-800 shadow-xs overflow-hidden bg-card rounded-[24px]">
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
                              {branch?.code === 'HQ' && (
                                <th className="text-left py-4 px-6 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                                  Department
                                </th>
                              )}
                              <th className="text-left py-4 px-6 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                                Assignment Period
                              </th>
                              <th className="text-left py-4 px-6 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">
                                Status
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/50">
                            {branchTempStaff.map((assignment: any) => (
                              <tr
                                key={`hist-${assignment.id}`}
                                className="hover:bg-purple-500/5 transition-colors"
                              >
                                <td className="py-4 px-6">
                                  <div className="flex items-center gap-3">
                                    <div className="w-9 h-9 rounded-xl bg-purple-500/20 flex items-center justify-center text-[9px] font-black text-purple-700 dark:text-purple-300">
                                      {assignment.name
                                        .split(' ')
                                        .map((n: string) => n[0])
                                        .join('')
                                        .slice(0, 2)
                                        .toUpperCase()}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="font-bold text-foreground text-sm">
                                        {assignment.name}
                                      </p>
                                      <p className="text-[8px] text-foreground truncate font-medium uppercase tracking-widest">
                                        {assignment.employee}
                                      </p>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-4 px-6 font-semibold text-foreground text-sm">
                                  {branch?.code === 'HQ'
                                    ? assignment.primary_branch
                                    : `${assignment.primary_branch}${assignment.department ? ` • ${assignment.department}` : ''}`}
                                </td>
                                {branch?.code === 'HQ' && (
                                  <td className="py-4 px-6 font-semibold text-foreground text-sm">
                                    {assignment.assigned_department ||
                                      assignment.department ||
                                      'All Departments'}
                                  </td>
                                )}
                                <td className="py-4 px-6 text-sm font-semibold text-foreground uppercase">
                                  {new Date(assignment.start_date)
                                    .toLocaleDateString('en-GB', {
                                      day: 'numeric',
                                      month: 'short',
                                      year: 'numeric',
                                    })
                                    .toUpperCase()}{' '}
                                  -{' '}
                                  {new Date(assignment.end_date)
                                    .toLocaleDateString('en-GB', {
                                      day: 'numeric',
                                      month: 'short',
                                      year: 'numeric',
                                    })
                                    .toUpperCase()}
                                </td>
                                <td className="py-4 px-6 text-xs font-semibold">
                                  {(() => {
                                    const start = new Date(assignment.start_date);
                                    const end = assignment.end_date
                                      ? new Date(assignment.end_date)
                                      : new Date('2099-12-31');
                                    start.setHours(0, 0, 0, 0);
                                    end.setHours(23, 59, 59, 999);
                                    const now = new Date();

                                    const isDuty =
                                      assignment.status === 'Active' && now >= start && now <= end;
                                    const isUpcoming =
                                      assignment.status === 'Active' && now < start;
                                    const isCompleted =
                                      assignment.status === 'Completed' ||
                                      (assignment.status === 'Active' && now > end);

                                    let statusText = assignment.status;
                                    let badgeClass =
                                      'bg-slate-50 text-slate-700 border-slate-300 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-700';

                                    if (isDuty) {
                                      statusText = 'ON DUTY';
                                      badgeClass =
                                        'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
                                    } else if (isUpcoming) {
                                      statusText = 'UPCOMING';
                                      badgeClass =
                                        'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
                                    } else if (isCompleted) {
                                      statusText = 'COMPLETED';
                                      badgeClass =
                                        'bg-slate-50 text-slate-700 border-slate-300 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-700';
                                    } else if (assignment.status === 'Cancelled') {
                                      statusText = 'CANCELLED';
                                      badgeClass =
                                        'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
                                    }

                                    return (
                                      <span
                                        className={`inline-flex items-center justify-center px-3 py-1 rounded-full text-[10px] uppercase tracking-wider font-bold border ${badgeClass}`}
                                      >
                                        {statusText}
                                      </span>
                                    );
                                  })()}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </>
            );
          })()}
        </div>
      )}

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
                    {selectedEmployee.role === 'finance_manager' ||
                    selectedEmployee.role === 'Finance Manager' ||
                    selectedEmployee.role === 'operation_manager'
                      ? 'Operation Manager'
                      : selectedEmployee.role === 'hr_admin'
                        ? 'HR Admin'
                        : selectedEmployee.role.replace(/_/g, ' ')}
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
                      <span className="font-black text-foreground">{displayName}</span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-slate-900 dark:text-slate-100 uppercase tracking-widest">
                        Department
                      </span>
                      <span className="font-black text-foreground">
                        {selectedEmployee.department || 'Not Assigned'}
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
                    id={`branch-leave-form-${req.leave_id}`}
                    className="rounded-[24px] border border-border/50 p-5 sm:p-6 space-y-5 bg-card shadow-sm"
                  >
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById(`branch-leave-form-${req.leave_id}`);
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
                        <p className="border-b pb-1 border-border/40">{branch.code}</p>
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
                            branch={branch.code}
                            department={selectedEmployee?.department}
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
