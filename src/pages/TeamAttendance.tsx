import { useRole } from "@/contexts/RoleContext";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import { useState, useEffect, useRef } from "react";
import { TableScrollTopButton } from "@/components/shared/TableScrollTopButton";
import { createPortal } from "react-dom";
import { API_BASE_URL } from "@/config/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Users, Clock, AlertCircle, Building2, CalendarDays, Search, MapPin, X, ChevronLeft, ChevronRight } from 'lucide-react';

import PageActions from "@/components/layout/PageActions";
import { ExportDropdown } from "@/components/shared/ExportDropdown";
import { exportToCSV } from "@/utils/export";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { CustomDatePicker } from "@/components/ui/custom-date-picker";
import { Calendar as CalendarWidget } from "@/components/ui/calendar";
import { calculateTotalRestMinutes, calculateTotalWorkingHoursFormatted } from "@/utils/workingHoursCalculator";

const teamAttendanceCache = new Map<
  string,
  { employees: any[]; attendanceData: any[]; workAssignments: any[] }
>();

export default function TeamAttendance() {
  const { role, userId, userBranch, userDepartment, scopeType, loading: roleLoading } = useRole();
  const { activeCompany, loading: companyLoading } = useCompany();
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [dateViewMode, setDateViewMode] = useState("DAY");
  const cacheKey = `${activeCompany?.id || 1}:${userId || ""}:${role || ""}:${scopeType || ""}:${userBranch || ""}:${userDepartment || ""}:${selectedDate}:${dateViewMode}`;
  const cachedInitial = teamAttendanceCache.get(cacheKey);
  const hasLoadedRef = useRef<boolean>(Boolean(cachedInitial));
  const [loading, setLoading] = useState<boolean>(() => !cachedInitial);
  const [employees, setEmployees] = useState<any[]>(() => cachedInitial?.employees || []);
  const [attendanceData, setAttendanceData] = useState<any[]>(() => cachedInitial?.attendanceData || []);
  const [workAssignments, setWorkAssignments] = useState<any[]>(() => cachedInitial?.workAssignments || []);
  const workAssignmentsRef = useRef<any[]>(cachedInitial?.workAssignments || []);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All Status");

  const getTempBranchForDate = (userId: string, dateStr?: string | null) => {
    const list = workAssignmentsRef.current.length > 0 ? workAssignmentsRef.current : workAssignments;
    if (!userId || !dateStr || list.length === 0) return null;
    try {
      const targetTime = new Date(dateStr).setHours(0, 0, 0, 0);
      const match = list.find((a: any) => {
        if (a.user_id !== userId) return false;
        if (a.status === 'Cancelled') return false;
        const start = new Date(a.start_date).setHours(0, 0, 0, 0);
        const end = a.end_date 
          ? new Date(a.end_date).setHours(23, 59, 59, 999) 
          : new Date('2099-12-31').getTime();
        return targetTime >= start && targetTime <= end;
      });
      return match ? (match.temp_branch || match.location) : null;
    } catch {
      return null;
    }
  };

  const [entriesPerPage, setEntriesPerPage] = useState(25);
  const [currentPage, setCurrentPage] = useState(1);
  const tableRef = useRef<HTMLTableElement>(null);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, selectedDate, dateViewMode, entriesPerPage]);

  
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [apiBranches, setApiBranches] = useState<any[]>([]);

  const fetchApiBranches = () => {
    fetch(`${API_BASE_URL}/api/branches`)
      .then(res => res.json())
      .then(data => {
        if (data && data.success && data.branches) {
          setApiBranches(data.branches);
        }
      })
      .catch(console.error);
  };

  useEffect(() => {
    fetchApiBranches();
    window.addEventListener('app:refresh', fetchApiBranches);
    window.addEventListener('rayhar_branches_updated', fetchApiBranches);
    return () => {
      window.removeEventListener('app:refresh', fetchApiBranches);
      window.removeEventListener('rayhar_branches_updated', fetchApiBranches);
    };
  }, []);

  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371e3;
    const p1 = lat1 * Math.PI/180;
    const p2 = lat2 * Math.PI/180;
    const dp = (lat2-lat1) * Math.PI/180;
    const dl = (lon2-lon1) * Math.PI/180;
    const a = Math.sin(dp/2) * Math.sin(dp/2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl/2) * Math.sin(dl/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  };

  const openHistory = async (userId: string) => {
    setHistoryFor(userId);
    setHistoryLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/employee-location-history?userId=${encodeURIComponent(userId)}&days=14`);
      const j = await res.json();
      
      const now = new Date();
      const attRes = await fetch(`${API_BASE_URL}/api/attendance/history?userId=${encodeURIComponent(userId)}&month=all&year=${now.getFullYear()}`);
      const attJ = await attRes.json();
      const attendanceLogs = attJ.success && attJ.history ? attJ.history : [];

      if (j && j.success) {
        const sorted = (Array.isArray(j.history) ? j.history : []).slice().sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        
        sorted.forEach((loc: any) => {
          const locTime = new Date(loc.timestamp).getTime();
          const matchingAtt = attendanceLogs.find((a: any) => {
            if (!a.clock_in) return false;
            const ciTime = new Date(a.clock_in).getTime();
            if (Math.abs(locTime - ciTime) < 120000) return true;
            if (a.clock_out) {
              const coTime = new Date(a.clock_out).getTime();
              if (Math.abs(locTime - coTime) < 120000) return true;
            }
            return false;
          });
          
          if (matchingAtt) {
            const ciTime = new Date(matchingAtt.clock_in).getTime();
            const coTime = matchingAtt.clock_out ? new Date(matchingAtt.clock_out).getTime() : 0;
            if (Math.abs(locTime - ciTime) < 120000) loc.attendance_status = "Clock In";
            else if (coTime && Math.abs(locTime - coTime) < 120000) loc.attendance_status = "Clock Out";
          }
        });
        
        setHistory(sorted);
      } else {
        setHistory([]);
      }
    } catch (e) {
      setHistory([]);
    }
    setHistoryLoading(false);
  };

  const closeHistory = () => {
    setHistoryFor(null);
    setHistory([]);
  };

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && historyFor) {
        closeHistory();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [historyFor]);

  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setPortalTarget(document.getElementById("page-header-actions"));
  }, []);

  useEffect(() => {
    if (roleLoading || companyLoading) return;
    const controller = new AbortController();
    const cached = teamAttendanceCache.get(cacheKey);
    if (cached) {
      workAssignmentsRef.current = cached.workAssignments;
      setWorkAssignments(cached.workAssignments);
      setEmployees(cached.employees);
      setAttendanceData(cached.attendanceData);
      setLoading(false);
      hasLoadedRef.current = true;
    }

    const fetchData = async () => {
      if (!hasLoadedRef.current && !cached) {
        setLoading(true);
      }
      try {
        // Fetch employees for this manager
        const empParams = new URLSearchParams({
          userId: userId || "",
          role: role || "",
          branch: userBranch || "",
          department: userDepartment || "",
          scope_type: scopeType || "",
          company_id: String(activeCompany?.id || 1),
          date: selectedDate,
          status: "Active",
        });
        const [empRes, workAssignRes] = await Promise.all([
          fetch(`${API_BASE_URL}/api/employees?${empParams}`, { signal: controller.signal }),
          fetch(`${API_BASE_URL}/api/work-assignments-all`, { signal: controller.signal })
        ]);
        const empData = await empRes.json();
        const workAssignData = await workAssignRes.json();
        if (controller.signal.aborted) return;
        
        const assignmentsList = (workAssignData.success && Array.isArray(workAssignData.assignments))
          ? workAssignData.assignments
          : [];
        workAssignmentsRef.current = assignmentsList;
        setWorkAssignments(assignmentsList);
        
        let teamEmployees = empData.success ? empData.employees.map((e: any) => ({
          ...e,
          temp_branch: getTempBranchForDate(e.user_id, selectedDate),
          temporary_branch: null
        })) : [];
        if (scopeType === 'Department Data Only' || (!scopeType && role === 'head_of_department')) {
          const normTargetDept = (userDepartment || '').toLowerCase().replace(/\bdepartment\b/g, '').trim();
          teamEmployees = teamEmployees.filter((e: any) =>
            normTargetDept &&
            (e.department || '').toLowerCase().replace(/\bdepartment\b/g, '').trim() === normTargetDept
          );
        } else if (scopeType === 'Branch Data Only' || (!scopeType && role === 'branch_leader')) {
          const normTargetBranch = (userBranch || '').toLowerCase().trim();
          teamEmployees = teamEmployees.filter((e: any) =>
            normTargetBranch && (e.branch || '').toLowerCase().trim() === normTargetBranch
          );
        }
        setEmployees(teamEmployees);

        const targetDate = new Date(selectedDate);
        let filteredAttendance: any[] = [];

        if (dateViewMode === 'DAY') {
          // Fetch today's scoped attendance
          const attParams = new URLSearchParams({
            date: selectedDate,
            userId: userId || "",
            role: role || "",
            branch: userBranch || "",
            department: userDepartment || "",
            scope_type: scopeType || "",
            company_id: String(activeCompany?.id || 1),
          });
          const attRes = await fetch(`${API_BASE_URL}/api/reports/daily-attendance?${attParams}`, { signal: controller.signal });
          const attData = await attRes.json();
          if (controller.signal.aborted) return;
          const globalAttendance = attData.success ? (attData.report || attData.data || []) : [];

          // Map attendance to our team employees
          const teamIds = new Set(teamEmployees.map((e: any) => e.user_id));
          filteredAttendance = globalAttendance.filter((a: any) => teamIds.has(a.user_id));
          setAttendanceData(filteredAttendance);
        } else {
          // Fetch monthly attendance
          const month = targetDate.getMonth() + 1;
          const year = targetDate.getFullYear();
          const attParams = new URLSearchParams({
            month: String(month),
            year: String(year),
            userId: userId || "",
            role: role || "",
            branch: userBranch || "",
            department: userDepartment || "",
            scope_type: scopeType || "",
            company_id: String(activeCompany?.id || 1),
          });
          const attRes = await fetch(`${API_BASE_URL}/api/reports/monthly-attendance?${attParams}`, { signal: controller.signal });
          const attData = await attRes.json();
          if (controller.signal.aborted) return;
          const monthlyAttendance = attData.success ? (attData.report || attData.data || []) : [];
          
          const teamIds = new Set(teamEmployees.map((e: any) => e.user_id));
          filteredAttendance = monthlyAttendance.filter((a: any) => teamIds.has(a.user_id));
          setAttendanceData(filteredAttendance);
        }

        teamAttendanceCache.set(cacheKey, {
          employees: teamEmployees,
          attendanceData: filteredAttendance,
          workAssignments: assignmentsList,
        });
        hasLoadedRef.current = true;

      } catch (error: any) {
        if (error?.name !== "AbortError") {
          console.error("Error fetching team attendance:", error);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchData();
    return () => controller.abort();
  }, [cacheKey, role, userId, userBranch, userDepartment, scopeType, roleLoading, companyLoading, activeCompany?.id, selectedDate, dateViewMode]);

  // Calculate metrics (will compute after merging attendance into employee list)
  const totalTeam = employees.length;

  // Merge employee info with their attendance
  let mergedList: any[] = [];
  
  if (dateViewMode === 'DAY') {
    mergedList = employees.map(emp => {
      const userAtts = attendanceData.filter(a => a.user_id === emp.user_id);
      userAtts.sort((a, b) => new Date(a.clock_in || 0).getTime() - new Date(b.clock_in || 0).getTime());
      const att = userAtts.length > 0 ? userAtts[0] : null;
      const latestWithOut = userAtts.slice().reverse().find(a => a.clock_out);
      const effectiveClockOut = latestWithOut?.clock_out || att?.clock_out;
      const effectiveTimeOut = latestWithOut?.time_out || att?.time_out || "--";

      let workingHours = "--";
      let restTime = "--";
      if (att && att.clock_in) {
        const daySessions = userAtts.map(a => ({ clock_in: a.clock_in, clock_out: a.clock_out, time_in: a.time_in, time_out: a.time_out }));
        workingHours = calculateTotalWorkingHoursFormatted({ sessions: daySessions });
        restTime = calculateTotalRestMinutes({ sessions: daySessions });
      }
      
      let isAttLate = false;
      if (att && att.clock_in) {
        if (att.is_late || att.status === "Present (Late)" || (att.late_minutes && att.late_minutes > 0)) {
          isAttLate = true;
        }
      }
      const punctualityStatus = (att && att.clock_in) ? (isAttLate ? "Present (Late)" : "Present (On Time)") : null;

      let statusLabel = "Absent";
      let lateLabel = "--";

      if (att) {
        if (att.status === "Missing Clock-Out") {
          statusLabel = "Missing Clock-Out";
        } else if (att.status === "Present (On Time)" || att.status === "Present (Late)" || att.status === "Present") {
          statusLabel = att.clock_out ? "Clocked Out" : (punctualityStatus || "Present (On Time)");
        } else if (att.status === "Approved Leave") {
          statusLabel = "Approved Leave";
        } else {
          statusLabel = att.status || "Absent";
          if (statusLabel === "Missing Clock-Out" && att.clock_out) {
            statusLabel = "Clocked Out";
          }
        }

        if (att.is_late && att.late_minutes != null && att.late_minutes > 0) {
          const hrs = Math.floor(att.late_minutes / 60);
          const mins = att.late_minutes % 60;
          lateLabel = hrs > 0
            ? `${hrs}h ${String(mins).padStart(2, '0')}m`
            : `${mins} mins`;
        } else if (att && att.clock_in) {
          lateLabel = "00:00";
        }
      }

      return {
        ...emp,
        temp_branch: getTempBranchForDate(emp.user_id, selectedDate),
        temporary_branch: null,
        time_in: att?.time_in || "--",
        time_out: effectiveTimeOut,
        status: statusLabel,
        leave_type: att?.leave_type || null,
        punctualityStatus,
        late: lateLabel,
        workingHours,
        restTime,
        date: selectedDate,
        clock_in_location: att?.clock_in_location || att?.location || null,
        latitude: att?.latitude ?? att?.clock_in_latitude ?? att?.lat ?? null,
        longitude: att?.longitude ?? att?.clock_in_longitude ?? att?.lng ?? null,
        distance_meters: att?.distance_meters ?? att?.distance ?? null
      };
    });
  } else {
    // MONTH view
    mergedList = attendanceData.map(att => {
      const emp = employees.find(e => e.user_id === att.user_id) || {};
      
      let workingHours = "--";
      let restTime = "--";
      if (att && att.clock_in) {
        workingHours = calculateTotalWorkingHoursFormatted(att);
        restTime = calculateTotalRestMinutes(att);
      }

      let isAttLate = att.is_late || att.status === "Present (Late)" || (att.late_minutes && att.late_minutes > 0);
      let punctualityStatus = att.clock_in ? (isAttLate ? "Present (Late)" : "Present (On Time)") : null;

      let statusLabel = att.status || "Present";
      if (statusLabel.includes('Present')) {
        statusLabel = att.clock_out ? "Clocked Out" : (punctualityStatus || "Present (On Time)");
      } else if (statusLabel.includes('Leave')) {
        statusLabel = 'Approved Leave';
      } else if (statusLabel === "Missing Clock-Out" && att.clock_out) {
        statusLabel = "Clocked Out";
      }

      let lateLabel = "--";
      if (att.is_late) {
        lateLabel = "Late"; 
      } else if (att.clock_in) {
        lateLabel = "00:00";
      }

      return {
        ...emp,
        user_id: att.user_id,
        full_name: att.full_name || emp.full_name,
        department: emp.department || att.department,
        temp_branch: getTempBranchForDate(att.user_id, att.date),
        temporary_branch: null,
        time_in: att.time_in || "--",
        time_out: att.time_out || "--",
        status: statusLabel,
        leave_type: att.leave_type || null,
        punctualityStatus,
        late: lateLabel,
        workingHours,
        restTime,
        date: att.date,
        clock_in_location: att.clock_in_location || att.location || null,
        latitude: att.latitude ?? att.clock_in_latitude ?? att.lat ?? null,
        longitude: att.longitude ?? att.clock_in_longitude ?? att.lng ?? null,
        distance_meters: att.distance_meters ?? att.distance ?? null
      };
    });
  }

  // Metrics computed from merged list to reflect displayed statuses
  const presentCount = mergedList.filter(e => e.status.includes('Present') || e.status === 'Clocked Out' || e.status === 'Missing Clock-Out' || e.status === 'Outstation').length;
  const lateCount = mergedList.filter(e => e.status === 'Present (Late)' || ((e.status.includes('Present') || e.status === 'Clocked Out' || e.status === 'Missing Clock-Out' || e.status === 'Outstation') && e.late !== '00:00' && e.late !== '--' && e.late !== '0 Min' && e.late !== '0 mins')).length;
  const absentCount = mergedList.filter(e => e.status === 'Absent' || e.status === 'Absent (Rejected)' || e.status === 'Absent (Expired)').length;

  let filteredList = mergedList.filter(e => 
    e.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    e.user_id?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (statusFilter === "Present (On Time)" || statusFilter === "ON TIME") {
    filteredList = filteredList.filter(e => (e.status === "Present" || e.status === "Present (On Time)") && (e.late === "00:00" || e.late === "--" || e.late === "0 Min" || e.late === "0 mins"));
  } else if (statusFilter === "Present (Late)" || statusFilter === "LATE") {
    filteredList = filteredList.filter(e => e.status === "Present (Late)" || (e.status === "Present" && e.late !== "00:00" && e.late !== "--"));
  } else if (statusFilter === "Approved Leave") {
    filteredList = filteredList.filter(e => e.status === "Approved Leave" || e.status === "Leave");
  } else if (statusFilter === "Company Leave") {
    filteredList = filteredList.filter(e => e.status === "Company Leave" || e.status === "Holiday" || e.status === "Leave (Company Holiday)");
  } else if (statusFilter === "Outstation") {
    filteredList = filteredList.filter(e => e.status === "Outstation");
  } else if (statusFilter === "Weekend") {
    filteredList = filteredList.filter(e => e.status === "Weekend" || e.status === "Rest Day");
  } else if (statusFilter === "Clocked Out") {
    filteredList = filteredList.filter(e => e.status === "Clocked Out");
  } else if (statusFilter === "Temporary Branch") {
    filteredList = filteredList.filter(e => !!getTempBranchForDate(e.user_id, e.date || selectedDate));
  } else if (statusFilter === "Absent" || statusFilter === "ABSENT") {
    filteredList = filteredList.filter(e => e.status === "Absent");
  }

  // Pagination logic
  const totalPages = Math.ceil(filteredList.length / entriesPerPage);
  const startIndex = (currentPage - 1) * entriesPerPage;
  const paginatedList = filteredList.slice(startIndex, startIndex + entriesPerPage);


  return (
    <div className="min-h-screen bg-background space-y-6 animate-in fade-in duration-500 pb-8">
      
      
      

      <div className="w-full py-0">
        {/* Metrics */}
        
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-6">
          <Card className="border border-gray-200 dark:border-slate-800/80 shadow-sm border-l-4 border-l-[#942392]">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                <Users className="w-6 h-6 text-primary" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Team Size</p>
                <h3 className="text-3xl font-bold mt-1">{totalTeam}</h3>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border border-gray-200 dark:border-slate-800/80 shadow-sm border-l-4 border-l-green-500">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-green-500/10 flex items-center justify-center">
                <Clock className="w-6 h-6 text-green-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">{dateViewMode === 'MONTH' ? 'Monthly Present' : 'Present Today'}</p>
                <h3 className="text-3xl font-bold mt-1 text-green-600 dark:text-green-400">{presentCount}</h3>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-gray-200 dark:border-slate-800/80 shadow-sm border-l-4 border-l-amber-500">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-amber-500/10 flex items-center justify-center">
                <Clock className="w-6 h-6 text-amber-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">{dateViewMode === 'MONTH' ? 'Total Late Arrivals' : 'Late Today'}</p>
                <h3 className="text-3xl font-bold mt-1 text-amber-600 dark:text-amber-400">{lateCount}</h3>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-gray-200 dark:border-slate-800/80 shadow-sm border-l-4 border-l-red-500">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-red-500/10 flex items-center justify-center">
                <AlertCircle className="w-6 h-6 text-red-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Absent</p>
                <h3 className="text-3xl font-bold mt-1 text-red-600 dark:text-red-400">{absentCount}</h3>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Table */}
        <Card className="border-border shadow-sm">
          <CardHeader className="flex flex-col gap-4 bg-card">
            {/* Row 1: Title and Export Button */}
            <div className="flex items-center justify-between">
              <CardTitle className="whitespace-nowrap text-slate-800 dark:text-slate-100">
                {dateViewMode === 'DAY' ? "Today's Attendance Log" : "Monthly Attendance Log"}
              </CardTitle>
              
              <ExportDropdown 
                onExportCSV={() => exportToCSV(filteredList, 'Team_Attendance')} 
                onExportPDF={() => window.print()} 
              />
            </div>

            {/* Row 2: DAY/MONTH toggle and Filters */}
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              {/* Left side: DAY / MONTH Toggle */}
              <div className="flex items-center bg-slate-100 dark:bg-slate-900/50 rounded-lg p-1 border border-slate-300 dark:border-slate-700 w-[calc(50%-0.25rem)] sm:w-auto shrink-0">
                <button 
                  onClick={() => setDateViewMode('DAY')}
                  className={`flex-1 sm:flex-none h-7 px-3 sm:px-4 text-[11px] font-bold tracking-widest rounded-md transition-all ${dateViewMode === 'DAY' ? 'bg-[#942392] text-white shadow-sm' : 'text-foreground hover:text-slate-700 hover:bg-slate-200/50'}`}
                >
                  DAY
                </button>
                <button 
                  onClick={() => setDateViewMode('MONTH')}
                  className={`flex-1 sm:flex-none h-7 px-3 sm:px-4 text-[11px] font-bold tracking-widest rounded-md transition-all ${dateViewMode === 'MONTH' ? 'bg-[#942392] text-white shadow-sm' : 'text-foreground hover:text-slate-700 hover:bg-slate-200/50'}`}
                >
                  MONTH
                </button>
              </div>

              {/* Right side: Filters */}
              <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-none sm:ml-auto justify-end">
                {/* Date Filter */}
                <div className="relative w-full sm:w-auto shrink-0">
                  {dateViewMode === "DAY" ? (
                    <CustomDatePicker
                      value={selectedDate}
                      onChange={setSelectedDate}
                      className="w-full sm:w-auto sm:min-w-[140px]"
                    />
                  ) : (
                    <MonthPicker
                      monthYear={`${new Date(selectedDate).getFullYear()}-${String(new Date(selectedDate).getMonth() + 1).padStart(2, '0')}`}
                      onSelectMonthYear={(val) => {
                        setSelectedDate(`${val}-01`);
                      }}
                      className="w-full sm:w-auto sm:min-w-[140px]"
                    />
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                {/* Status Dropdown */}
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-[34px] text-[11px] font-black rounded-md border border-border w-[calc(50%-0.25rem)] sm:w-[160px] shrink-0 bg-card uppercase tracking-widest hover:border-[#942392]">
                    <SelectValue placeholder="All Status">{statusFilter || "All Status"}</SelectValue>
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border z-50">
                    <SelectItem value="All Status">All Status</SelectItem>
                    <SelectItem value="Present (On Time)">Present (On Time)</SelectItem>
                    <SelectItem value="Present (Late)">Present (Late)</SelectItem>
                    <SelectItem value="Approved Leave">Approved Leave</SelectItem>
                    <SelectItem value="Company Leave">Company Leave</SelectItem>
                    <SelectItem value="Outstation">Outstation</SelectItem>
                    <SelectItem value="Weekend">Weekend</SelectItem>
                    <SelectItem value="Clocked Out">Clocked Out</SelectItem>
                    <SelectItem value="Temporary Branch">Temporary Branch</SelectItem>
                    <SelectItem value="Absent">Absent</SelectItem>
                  </SelectContent>
                </Select>

                {/* Search */}
                <div className="relative flex items-center w-[calc(50%-0.25rem)] sm:w-[200px] shrink-0">
                  <Search className="w-4 h-4 absolute left-3 text-foreground pointer-events-none" />
                  <Input
                    placeholder="Search Employee..."
                    className="pl-9 pr-8 h-[34px] w-full text-xs bg-card"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  {searchQuery && (
                    <button 
                      onClick={() => setSearchQuery('')} 
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="rounded-md border">
              <Table ref={tableRef}>
                <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Employee ID</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Branch</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Clock In</TableHead>
                      <TableHead>Clock Out</TableHead>
                      <TableHead>Working Hours</TableHead>
                      <TableHead>Rest Time</TableHead>
                      <TableHead>Coordinate (Latitude&Longitude)</TableHead>
                      <TableHead>Distance</TableHead>
                      <TableHead>Location Status</TableHead>
                    </TableRow>
                  </TableHeader>
                <TableBody>
                  {loading && employees.length === 0 ? (
                    Array.from({ length: 6 }).map((_, idx) => (
                      <TableRow key={`skeleton-${idx}`}>
                        <TableCell><Skeleton className="h-4 w-20 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-16 rounded" /></TableCell>
                        <TableCell><Skeleton className={`h-4 ${idx % 2 === 0 ? "w-36" : "w-28"} rounded`} /></TableCell>
                        <TableCell><Skeleton className="h-4 w-16 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-14 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-14 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-14 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-14 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-28 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-14 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                      </TableRow>
                    ))
                  ) : paginatedList.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={12} className="text-center py-8 text-foreground">
                        No team members found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedList.map((emp, idx) => (
                      <TableRow key={dateViewMode === 'MONTH' ? `${emp.user_id}-${emp.date}-${idx}` : emp.user_id}>
                          <TableCell className="text-muted-foreground whitespace-nowrap">
                            {emp.date ? new Date(emp.date).toLocaleDateString('en-GB') : new Date(selectedDate).toLocaleDateString('en-GB')}
                          </TableCell>
                          <TableCell className="font-medium">{emp.user_id}</TableCell>
                          <TableCell>
                            <span className="font-medium text-xs">{emp.full_name}</span>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col">
                              <span className="font-medium text-xs">{emp.permanent_branch || emp.branch || "-"}</span>
                              {(() => {
                                const activeTemp = getTempBranchForDate(emp.user_id, emp.date || selectedDate);
                                if (!activeTemp) return null;
                                return (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/70 px-1.5 py-0.5 rounded border border-amber-300 dark:border-amber-700 w-fit shadow-xs mt-0.5">
                                    <MapPin className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" /> TEMP ASSIGNMENT : {activeTemp}
                                  </span>
                                );
                              })()}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-1 items-start">
                              <span className={`uppercase whitespace-nowrap px-2 py-0.5 text-[10px] font-semibold rounded-full ${
                                emp.status === 'Present' || emp.status === 'Present (On Time)' ? 'bg-green-100 text-green-700' :
                                emp.status === 'Present (Late)' ? 'bg-yellow-50 text-yellow-700 border border-yellow-300/70' :
                                emp.status === 'Clocked Out' ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300' :
                                emp.status === 'Missing Clock-Out' ? 'bg-orange-100 text-orange-700' :
                                emp.status === 'Outstation' ? 'bg-blue-100 text-blue-700' :
                                emp.status === 'Approved Leave' || emp.status === 'Company Leave' ? 'bg-blue-100 text-blue-700' :
                                'bg-red-100 text-red-700'
                              }`}>
                                {emp.status === 'Present (Late)'
                                  ? 'LATE'
                                  : emp.status === 'Approved Leave' && String(emp.leave_type || '').toLowerCase().includes('maternity')
                                  ? 'ON LEAVE'
                                  : emp.status}
                              </span>
                              {emp.status === 'Approved Leave' && String(emp.leave_type || '').toLowerCase().includes('maternity') && (
                                <span className="uppercase whitespace-nowrap px-2 py-0.5 text-[9px] font-bold rounded-full bg-fuchsia-100 text-fuchsia-700 border border-fuchsia-200 dark:bg-fuchsia-950/50 dark:text-fuchsia-300 dark:border-fuchsia-800">
                                  Maternity Leave
                                </span>
                              )}
                              {emp.status === 'Missing Clock-Out' && emp.punctualityStatus && (
                                <span className={`uppercase whitespace-nowrap px-2 py-0.5 text-[10px] font-semibold rounded-full ${
                                  emp.punctualityStatus === 'Present (Late)' ? 'bg-yellow-50 text-yellow-700 border border-yellow-300/70' : 'bg-green-100 text-green-700'
                                }`}>
                                  {emp.punctualityStatus === 'Present (Late)' ? 'LATE' : emp.punctualityStatus}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>{emp.time_in || "-"}</TableCell>
                          <TableCell>{emp.time_out || "-"}</TableCell>
                          <TableCell className="font-medium text-gray-700">{emp.workingHours}</TableCell>
                          <TableCell className="font-medium whitespace-nowrap text-blue-600 dark:text-blue-400">{emp.restTime || "--"}</TableCell>
                  <TableCell className="font-mono text-sm">
                    {emp.latitude && emp.longitude && !isNaN(Number(emp.latitude)) && Number(emp.latitude) !== 0 
                      ? `${Number(emp.latitude).toFixed(6)}, ${Number(emp.longitude).toFixed(6)}` 
                      : (emp.clock_in_location || "N/A")}
                  </TableCell>
                  <TableCell className="font-medium text-sm">
                    {emp.distance_meters != null && !isNaN(Number(emp.distance_meters)) 
                      ? `${Math.round(Number(emp.distance_meters))} m` 
                      : "N/A"}
                  </TableCell>
                          <TableCell>
                            <Button onClick={() => openHistory(emp.user_id)} variant="outline" size="sm">History</Button>
                          </TableCell>
                        </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
              </div>
              {filteredList.length > 0 && (
                <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-gray-100 dark:border-slate-800 gap-4 bg-slate-50/50 dark:bg-slate-900/50">
                  <div className="flex items-center gap-4 text-[10px] font-bold text-foreground uppercase tracking-widest">
                    <span>TOTAL SHOWING {startIndex + 1} TO {Math.min(startIndex + entriesPerPage, filteredList.length)} OF {filteredList.length} ENTRIES</span>
                    <div className="flex items-center gap-2">
                      <span>Show</span>
                      <Select 
                        value={entriesPerPage.toString()} 
                        onValueChange={(val) => { setEntriesPerPage(Number(val)); setCurrentPage(1); }}
                      >
                        <SelectTrigger className="h-7 text-[10px] font-bold rounded border-border w-[60px]">
                          <SelectValue placeholder={entriesPerPage.toString()}>{entriesPerPage}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="10">10</SelectItem>
                          <SelectItem value="25">25</SelectItem>
                          <SelectItem value="50">50</SelectItem>
                          <SelectItem value="100">100</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-[10px] font-bold rounded"
                      onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                      disabled={currentPage === 1}
                    >
                      {"<"}
                    </Button>
                    <div className="flex items-center gap-1 overflow-x-auto max-w-[150px] sm:max-w-none scrollbar-hide">
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => (
                        <Button
                          key={pageNum}
                          variant={currentPage === pageNum ? "default" : "outline"}
                          size="sm"
                          onClick={() => setCurrentPage(pageNum)}
                          className={`h-7 w-7 p-0 text-[10px] font-bold rounded ${currentPage === pageNum ? 'bg-[#942392] text-white hover:bg-[#680082]' : 'text-foreground'}`}
                        >
                          {pageNum}
                        </Button>
                      ))}
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-[10px] font-bold rounded"
                      onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                      disabled={currentPage === totalPages || totalPages === 0}
                    >
                      {">"}
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

      </div>

      {historyFor && createPortal(
        <div className="fixed inset-0 z-[9999] backdrop-blur-sm flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) closeHistory(); }}>
          <div className="w-full max-w-5xl bg-card rounded-lg p-6 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold uppercase">Location History - {employees.find(e => e.user_id === historyFor)?.full_name || historyFor}</h3>
              <Button onClick={closeHistory} variant="ghost" size="sm">Close</Button>
            </div>
            <div className="flex-1 border border-border rounded-lg flex flex-col overflow-hidden relative"><div className="flex-1 overflow-auto" id="team-location-history-scroll">
              <Table>
                <TableHeader className="sticky top-0 bg-card z-10 shadow-sm border-b">
                  <TableRow>
                    <TableHead>Date & Time</TableHead>
                    <TableHead>Coordinate (Latitude&Longitude)</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Distance from Branch</TableHead>
                    <TableHead>Location Status</TableHead>
                    <TableHead>Attendance Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historyLoading ? (
                    Array.from({ length: 4 }).map((_, idx) => (
                      <TableRow key={idx}>
                        <TableCell><Skeleton className="h-4 w-32 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-3.5 w-28 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-3.5 w-16 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-24 rounded-full" /></TableCell>
                      </TableRow>
                    ))
                  ) : history.length === 0 ? (
                    <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground">No history found</TableCell></TableRow>
                  ) : (
                    history.map((h, i) => {
                      const emp = employees.find(e => e.user_id === historyFor);
                      const branchName = h.branch || emp?.branch || "HQ";
                      
                      // Use server-computed distance (already computed via Haversine in backend)
                      const distance: number | null = h.distance != null ? Number(h.distance) : null;
                      const isNoGPS = !h.lat || !h.lng || (Number(h.lat) === 0 && Number(h.lng) === 0);
                      const locationStatus: string = h.location_status || "ON-SITE";

                      return (
                        <TableRow key={i}>
                          <TableCell>{new Date(h.timestamp).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</TableCell>
                          <TableCell>{isNoGPS ? "N/A" : `${Number(h.lat).toFixed(7)}, ${Number(h.lng).toFixed(7)}`}</TableCell>
                          <TableCell>{branchName}</TableCell>
                          <TableCell>{isNoGPS ? "-" : (distance !== null ? `${Math.round(distance)} m` : "N/A")}</TableCell>
                          <TableCell>
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest border ${locationStatus === 'OFF-SITE' ? 'border-red-200 dark:border-red-800/30 bg-red-50 dark:bg-red-900/10 text-red-700 dark:text-red-400' : locationStatus === 'NO GPS' ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/10 text-slate-500' : 'border-green-200 dark:border-green-800/30 bg-green-50 dark:bg-green-900/10 text-green-700 dark:text-green-400'}`}>
                              <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${locationStatus === 'OFF-SITE' ? 'bg-red-500' : locationStatus === 'NO GPS' ? 'bg-slate-400' : 'bg-green-500'}`}></span>
                              {locationStatus}
                            </span>
                          </TableCell>
                          <TableCell>
                            {h.attendance_status ? (
                              <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-black border uppercase tracking-widest ${
                                h.attendance_status === 'Clock In' 
                                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 border-blue-200 dark:border-blue-500/30'
                                  : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30'
                              }`}>
                                <div className={`w-1.5 h-1.5 rounded-full ${h.attendance_status === 'Clock In' ? 'bg-blue-500' : 'bg-indigo-500'}`} />
                                {h.attendance_status}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
              </div>
              <button 
                onClick={() => {
                  const el = document.getElementById('team-location-history-scroll');
                  if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="absolute bottom-6 right-6 z-50 p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full shadow-lg hover:bg-slate-50 dark:hover:bg-slate-700 hover:scale-105 transition-all text-slate-600 dark:text-slate-300"
                title="Scroll to Top"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 19V5M5 12l7-7 7 7"/>
                </svg>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* Floating Scroll-to-Top Button for 50+ entries */}
      <TableScrollTopButton entriesPerPage={entriesPerPage} tableRef={tableRef} />
    </div>
  );
}



