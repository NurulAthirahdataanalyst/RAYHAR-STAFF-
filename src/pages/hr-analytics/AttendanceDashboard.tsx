import { writePrintDocument } from '@/utils/security';

import { useRole } from "@/contexts/RoleContext";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { 
  Download, FileBarChart, Loader2, Users, TrendingUp, History, Calendar as CalendarIcon, Filter, CalendarDays, 
  Activity, Clock, AlertCircle, Sparkles, Plus, Check, CheckCircle2, Trash2, Building2, UserPlus, 
  Settings2, RefreshCw, BarChart2, PieChart, Info, ShieldAlert, MapPin, ChevronDown, FileText, FileSpreadsheet, Search, ChevronRight
} from "lucide-react";
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, 
  LineChart, Line, Legend, Cell, PieChart as RechartsPieChart, Pie
} from "recharts";
import { useLocation, useNavigate } from "react-router-dom";
import {
  calculateLateWorkingHour,
  calculateTotalWorkingHoursFormatted,
  calculateTotalRestMinutes,
  formatDurationHHMM,
  isFirstClockInOfDay
} from "@/utils/workingHoursCalculator";
import { multiCompanyApi } from "@/modules/multi-company/services/multiCompanyApi";
import { WorkSchedule } from "@/modules/multi-company/types/multiCompany.types";
import { resolveBranchSchedule } from "@/utils/scheduleZoneUtils";

// Convert any string to Proper Case (title case), e.g. "SEPANG" -> "Sepang"
function toProperCase(str: string): string {
  if (!str) return str;
  return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

import { useState, useEffect, useCallback, useMemo, useRef } from "react";

import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { API_BASE_URL } from "../../config/api";
import { subscribePresenceStream } from "@/utils/presenceStream";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import { useAuth } from "@/contexts/AuthContext";
import PageActions from "@/components/layout/PageActions";
import { ExportDropdown } from "@/components/shared/ExportDropdown";
import { AttendanceVerificationModal, getVerificationBadgeProps } from "@/components/attendance/AttendanceVerificationModal";
import { TablePagination } from "@/components/common/TablePagination";
import { Tooltip as UITooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const fallbackMonthlyData = [
  { month: "Jan", attendance: 94, leave_request: 18 },
  { month: "Feb", attendance: 96, leave_request: 12 },
  { month: "Mar", attendance: 93, leave_request: 22 },
  { month: "Apr", attendance: 95, leave_request: 15 },
];

const formatAttendanceTime = (dateStr: string | null | undefined) => {
  if (!dateStr) return "--:--";
  const d = new Date(dateStr);
  return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
};

const calculateWorkingHours = (clockIn: string | null | undefined, clockOut: string | null | undefined, scheduledStartTime: string = "08:30") => {
  if (!clockIn) return "--";
  return calculateTotalWorkingHoursFormatted({ clock_in: clockIn, clock_out: clockOut }, scheduledStartTime);
};

interface AttendanceRecord {
  user_id: string;
  full_name: string;
  branch: string;
  clock_in: string;
  clock_out: string | null;
  time_in: string;
  time_out: string | null;
  department?: string;
}

interface Branch {
  code: string;
  name: string;
}

interface Department {
  name: string;
  employee_count: number;
}

const parseThreshold = (thresholdStr: string) => {
  const match = thresholdStr.match(/(\d+):(\d+)(?:\s*(AM|PM))?/i);
  if (!match) return { hour: 9, minute: 0 };
  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  const ampm = match[3];
  if (ampm) {
    if (ampm.toUpperCase() === "PM" && hour < 12) hour += 12;
    if (ampm.toUpperCase() === "AM" && hour === 12) hour = 0;
  }
  return { hour, minute };
};

export default function AttendanceDashboard() {
  const { activeCompany } = useCompany();
  const { user } = useAuth();
  const { role, userBranch, userDepartment, scopeType, loading } = useRole();
  const isDepartmentScoped = scopeType === "Department Data Only" || (!scopeType && role === "head_of_department");
  const isBranchScoped = scopeType === "Branch Data Only" || (!scopeType && role === "branch_leader");
  const queryBranch = isBranchScoped ? (userBranch || "") : "";
  const queryDept = isDepartmentScoped ? (userDepartment || "") : "";
  const isSubsidiaryView = activeCompany?.company_type === "subsidiary" || Number(activeCompany?.id || 1) > 1;
  const normRole = String(role || "").toLowerCase().trim().replace(/\s+/g, "_");
  const canHrReview = ["hr_admin", "hr", "admin", "managing_director", "md", "superadmin"].some((r) =>
    r === "hr" || r === "admin" || r === "md" ? normRole === r : normRole.includes(r)
  );
  const [reviewAttendanceId, setReviewAttendanceId] = useState<number | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("presenceSidebarCollapsed") === "true";
    }
    return false;
  });

  useEffect(() => {
    if (location.hash) {
      const element = document.getElementById(location.hash.substring(1));
      if (element) {
        setTimeout(() => {
          element.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 100);
      }
    }
  }, [location.hash]);

  useEffect(() => {
    const handleSidebarChange = () => {
      setSidebarCollapsed(localStorage.getItem("presenceSidebarCollapsed") === "true");
    };
    window.addEventListener("presenceSidebarCollapsedChanged", handleSidebarChange);
    return () => {
      window.removeEventListener("presenceSidebarCollapsedChanged", handleSidebarChange);
    };
  }, []);

  const [activeTab, setActiveTab] = useState<"attendance" | "leave" | "generator" | "settings" | "leave_monitoring">("attendance");
  
  // Dynamic Lists from Database
  const [branches, setBranches] = useState<Branch[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [deptStats, setDeptStats] = useState<Department[]>([]);

  // ── LIVE SSE PRESENCE STATE ──────────────────────────────────────────
  const [liveStats, setLiveStats] = useState<{
    present: number; late: number; absent: number; onLeave: number; companyLeave: number; outstation?: number;
    weekend?: number; total: number; expectedWorking?: number; hasCompanyLeave?: boolean;
  }>({ present: 0, late: 0, absent: 0, onLeave: 0, companyLeave: 0, weekend: 0, total: 0, expectedWorking: 0, hasCompanyLeave: false });
  const [liveEmployees, setLiveEmployees] = useState<Array<{
    user_id: string; full_name: string; branch: string; department: string;
    clock_in: string | null; clock_out: string | null; status: string;
  }>>([]);
  const [liveLastUpdated, setLiveLastUpdated] = useState<string | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);

  const FULL_BRANCH_NAMES: Record<string, string> = {
    "RMP": "RMP - Rompin", "CNH": "CNH - Cheneh", "KMM": "KMM - Kemaman", "IPH": "IPH - Ipoh",
    "TGG": "TGG - Kuala Terengganu", "AOR": "AOR - Alor Setar", "DGN": "DGN - Dungun",
    "KBR": "KBR - Kota Bharu", "JTH": "JTH - Jertih", "KBG": "KBG - Kuala Berang",
    "MZM": "MZM - Muadzam Shah", "TWU": "TWU - Tawau", "BTM": "BTM - Bertam",
    "KKS": "KKS - Kuala Kangsar", "MJG": "MJG - Manjung", "MLK": "MLK - Melaka",
    "SNS": "SNS - Seremban", "JHB": "JHB - Johor Bahru", "BPT": "BPT - Batu Pahat",
    "BBB": "BBB - Bandar Baru Bangi", "SHA": "SHA - Shah Alam", "KUL": "KUL - Kuala Lumpur",
    "SEP": "SEP - Sepang",
    "HQ": "HQ"
  };

  const liveEsRef = useRef<EventSource | null>(null);
  const liveUpdatedForViewRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const prevViewKeyRef = useRef<string | null>(null);

  // Attendance & Punctuality State
  const hasLoadedRef = useRef(false);

  const companyCacheSuffix = `_${activeCompany?.id || 1}`;
  const [dailyAttendance, setDailyAttendance] = useState<AttendanceRecord[]>(() => {
    try {
      const cached = sessionStorage.getItem(`attendance_dashboard_daily${companyCacheSuffix}`);
      if (cached) {
        hasLoadedRef.current = true;
        return JSON.parse(cached);
      }
    } catch {}
    return [];
  });
  const [loadingDaily, setLoadingDaily] = useState(() => !hasLoadedRef.current);

  const [absentEmployees, setAbsentEmployees] = useState<any[]>(() => {
    try {
      const cached = sessionStorage.getItem(`attendance_dashboard_absent${companyCacheSuffix}`);
      if (cached) return JSON.parse(cached);
    } catch {}
    return [];
  });
  const [loadingAbsent, setLoadingAbsent] = useState(() => !hasLoadedRef.current);

  const [outstationRecords, setOutstationRecords] = useState<any[]>([]);
  const [activeTempUsers, setActiveTempUsers] = useState<Record<string, string>>({});
  const [activeAssignments, setActiveAssignments] = useState<any[]>([]);
  const [multiLocationUsers, setMultiLocationUsers] = useState<string[]>([]);

  const [attendanceStats, setAttendanceStats] = useState(() => {
    try {
      const cached = sessionStorage.getItem(`attendance_dashboard_stats${companyCacheSuffix}`);
      if (cached) return JSON.parse(cached);
    } catch {}
    return {
      presentToday: 0,
      lateArrivals: 0,
      absentToday: 0,
      attendanceRate: 0,
      restDayToday: 0,
    };
  });
  const [monthlyData, setMonthlyData] = useState<any[]>([]);
  const [branchComparison, setBranchComparison] = useState<any[]>([]);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [totalLeaveRequests, setTotalLeaveRequests] = useState(0);
  const [limit, setLimit] = useState("10");
  const [anomaliesLimit, setAnomaliesLimit] = useState("10");
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const todayYmd = useMemo(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0], []);
  const isSelectedDateFuture = Boolean(selectedDate && selectedDate > todayYmd);
  const [selectedMonth, setSelectedMonth] = useState((new Date().getMonth() + 1).toString());
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear().toString());
  const [selectedBranchFilter, setSelectedBranchFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [absentSearchTerm, setAbsentSearchTerm] = useState("");
  const [selectedDepartmentFilter, setSelectedDepartmentFilter] = useState("all");

  const [selectedStatusFilter, setSelectedStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("last7");
  const [currentPage, setCurrentPage] = useState(1);
  const [anomaliesCurrentPage, setAnomaliesCurrentPage] = useState(1);
  const [absentCurrentPage, setAbsentCurrentPage] = useState(1);
  const [absentLimit, setAbsentLimit] = useState("10");

  useEffect(() => {
    setCurrentPage(1);
  }, [limit, selectedBranchFilter, selectedDate]);

  useEffect(() => {
    setAnomaliesCurrentPage(1);
  }, [anomaliesLimit, selectedBranchFilter, selectedDate]);

  useEffect(() => {
    setAbsentCurrentPage(1);
  }, [absentLimit, selectedBranchFilter, selectedDate, absentSearchTerm]);

  const liveTimeRange = "today";
  const [liveRegion, setLiveRegion] = useState("all");

  // Leave Utilization State
  const [leaveUtilization, setLeaveUtilization] = useState<any>(null);
  const [loadingLeave, setLoadingLeave] = useState(false);
  const [hoveredSlice, setHoveredSlice] = useState<any>(null);

  // Settings config values (Dynamic fetch with static fallback)
  const [workStartTime, setWorkStartTime] = useState("08:30");
  const [lateThresholdTime, setLateThresholdTime] = useState("09:00 AM");
  const [workSchedules, setWorkSchedules] = useState<WorkSchedule[]>([]);

  const getScheduledStartTimeForRecord = useCallback((rec: any): string => {
    const branchCode = rec?.permanent_branch || rec?.branch || "HQ";
    const matched = resolveBranchSchedule({ code: branchCode, operating_zone: rec?.zone || rec?.operating_zone }, workSchedules);
    if (matched && Array.isArray(matched.days) && matched.days.length > 0) {
      let dayOfWeek = "Monday";
      const dateRef = rec?.date || selectedDate;
      if (dateRef) {
        const d = new Date(dateRef);
        if (!isNaN(d.getTime())) {
          dayOfWeek = d.toLocaleDateString("en-US", { weekday: "long" });
        }
      }
      const dayConf = matched.days.find((d: any) => d.day_of_week === dayOfWeek);
      if (dayConf && dayConf.start_time) {
        return String(dayConf.start_time).slice(0, 5);
      }
    }
    return workStartTime || "08:30";
  }, [workSchedules, selectedDate, workStartTime]);

  // Report Generator State
  const [generatorType, setGeneratorType] = useState<"stability" | "trends" | "leave" | "financial">("trends");
  const [generatorDept, setGeneratorDept] = useState("all");
  const [generatorBranch, setGeneratorBranch] = useState("all");
  const [generatorRange, setGeneratorRange] = useState("ytd");
  const [generatorFormat, setGeneratorFormat] = useState<"pdf" | "excel" | "csv">("pdf");
  const [isGenerating, setIsGenerating] = useState(false);

  const months = [
    { value: "1", label: "January" },
    { value: "2", label: "February" },
    { value: "3", label: "March" },
    { value: "4", label: "April" },
    { value: "5", label: "May" },
    { value: "6", label: "June" },
    { value: "7", label: "July" },
    { value: "8", label: "August" },
    { value: "9", label: "September" },
    { value: "10", label: "October" },
    { value: "11", label: "November" },
    { value: "12", label: "December" },
  ];

  const years = [
    { value: "2027", label: "2027" },
    { value: "2026", label: "2026" },
    { value: "2025", label: "2025" },
    { value: "2024", label: "2024" },
  ];

  // Load Initial Lists in parallel
  const fetchLists = useCallback(async () => {
    try {
      const [branchData, deptData, settingsData, sRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/branches`).then((r) => r.json()).catch(() => ({ success: false })),
        fetch(`${API_BASE_URL}/api/departments`).then((r) => r.json()).catch(() => ({ success: false })),
        fetch(`${API_BASE_URL}/api/settings`).then((r) => r.json()).catch(() => ({ success: false })),
        multiCompanyApi.getCompanyWorkSchedules(activeCompany?.id || 1).catch((schedErr) => {
          console.error("Error loading work schedules in AttendanceDashboard:", schedErr);
          return [];
        }),
      ]);

      if (branchData.success) setBranches(branchData.branches);
      if (deptData.success) {
        setDeptStats(deptData.departments);
        setDepartments(deptData.departments.map((d: any) => d.name));
      }
      if (settingsData.success && settingsData.settings?.lateThreshold) {
        setLateThresholdTime(settingsData.settings.lateThreshold);
      }
      setWorkSchedules(sRes || []);
    } catch (e) {
      console.error("Error loading system lists:", e);
    }
  }, [activeCompany?.id]);

  useEffect(() => {
    try {
      const cachedDaily = sessionStorage.getItem(`attendance_dashboard_daily${companyCacheSuffix}`);
      const cachedAbsent = sessionStorage.getItem(`attendance_dashboard_absent${companyCacheSuffix}`);
      const hasCached = Boolean(cachedDaily);
      setDailyAttendance(cachedDaily ? JSON.parse(cachedDaily) : []);
      setAbsentEmployees(cachedAbsent ? JSON.parse(cachedAbsent) : []);
      hasLoadedRef.current = hasCached;
      setLoadingDaily(!hasCached);
      setLoadingAbsent(!hasCached);
      liveUpdatedForViewRef.current = false;
      setLiveLastUpdated(null);
      setLiveStats({
        present: 0, late: 0, absent: 0, onLeave: 0, companyLeave: 0,
        weekend: 0, total: 0, expectedWorking: 0, hasCompanyLeave: false,
      });
    } catch {
      setDailyAttendance([]);
      setAbsentEmployees([]);
      hasLoadedRef.current = false;
      setLoadingDaily(true);
      setLoadingAbsent(true);
      liveUpdatedForViewRef.current = false;
      setLiveLastUpdated(null);
    }
  }, [companyCacheSuffix]);

  useEffect(() => {
    fetchLists();
    const handleSwitch = () => {
      fetchLists();
      void fetchDailyAttendance(true);
    };
    window.addEventListener('rayhar_company_switched', handleSwitch);
    return () => window.removeEventListener('rayhar_company_switched', handleSwitch);
  }, [fetchLists, activeCompany?.id]);

  // Fetch Attendance Data
  const fetchDailyAttendance = async (showSkeleton = false) => {
    const requestSeq = ++fetchSeqRef.current;
    if (showSkeleton) {
      setLoadingDaily(true);
      setLoadingAbsent(true);
    }
    try {
      const [resDaily, resStats, resAbsent, resOutstation, resLeave, resWorkAssign, resMultiLoc] = await Promise.all([
        fetch(`${API_BASE_URL}/api/reports/daily-attendance?date=${encodeURIComponent(selectedDate)}&role=${encodeURIComponent(role || "")}&branch=${encodeURIComponent(queryBranch)}&department=${encodeURIComponent(queryDept)}&company_id=${activeCompany?.id || 1}`),
        fetch(`${API_BASE_URL}/api/dashboard-stats?userId=ADMIN&role=${encodeURIComponent(role || "")}&branch=${encodeURIComponent(queryBranch || "All")}&department=${encodeURIComponent(queryDept || "All")}&date=${encodeURIComponent(selectedDate)}&company_id=${activeCompany?.id || 1}`),
        fetch(`${API_BASE_URL}/api/reports/absent-employees?date=${encodeURIComponent(selectedDate)}&role=${encodeURIComponent(role || "")}&branch=${encodeURIComponent(queryBranch)}&department=${encodeURIComponent(queryDept)}&company_id=${activeCompany?.id || 1}`),
        fetch(`${API_BASE_URL}/api/outstation?role=${encodeURIComponent(role || "")}&branch=${encodeURIComponent(queryBranch)}&department=${encodeURIComponent(queryDept)}&company_id=${activeCompany?.id || 1}`),
        fetch(`${API_BASE_URL}/api/reports/on-leave-employees?date=${encodeURIComponent(selectedDate)}&role=${encodeURIComponent(role || "")}&branch=${encodeURIComponent(queryBranch)}&department=${encodeURIComponent(queryDept)}&company_id=${activeCompany?.id || 1}`),
        fetch(`${API_BASE_URL}/api/work-assignments-all`),
        fetch(`${API_BASE_URL}/api/multi-location-users`)
      ]);
      const data = await resDaily.json();
      const statsData = await resStats.json();
      const absentData = await resAbsent.json();
      const outstationData = await resOutstation.json();
      const leaveData = await resLeave.json();
      const workAssignData = await resWorkAssign.json();
      const multiLocData = await resMultiLoc.json();

      if (requestSeq !== fetchSeqRef.current) return;

      if (multiLocData.success && Array.isArray(multiLocData.users)) {
        setMultiLocationUsers(multiLocData.users);
      }

      const tempMap: Record<string, any> = Object.create(null);
      const activeAssigns: any[] = [];
      if (workAssignData.success && Array.isArray(workAssignData.assignments)) {
        const selDate = new Date(selectedDate).getTime();
        workAssignData.assignments.forEach((a: any) => {
          if (a.status === 'Active') {
            const sd = new Date(a.start_date);
            const ed = new Date(a.end_date);
            const selDateObj = new Date(selectedDate);
            sd.setHours(0,0,0,0);
            ed.setHours(0,0,0,0);
            selDateObj.setHours(0,0,0,0);
            if (selDateObj >= sd && selDateObj <= ed) {
              const rawLoc = a.temp_branch || a.location;
              const normLoc = rawLoc ? rawLoc.split('-')[0].trim() : rawLoc;
              tempMap[a.user_id] = normLoc;
              activeAssigns.push({ ...a, location: normLoc, temp_branch_normalized: normLoc });
            }
          }
        });
      }
      setActiveTempUsers(tempMap);
      setActiveAssignments(activeAssigns);

      if (data.success && Array.isArray(data.report)) {
        const enrichedReport = data.report.map((r: any) => ({
          ...r,
          temp_branch: tempMap[r.user_id] || null
        }));
        setDailyAttendance(enrichedReport);
        try {
          sessionStorage.setItem(`attendance_dashboard_daily${companyCacheSuffix}`, JSON.stringify(enrichedReport));
        } catch {}
      }

      let combinedAbsentees: any[] = [];
      if (absentData.success && (absentData.report || absentData.data)) {
        combinedAbsentees = [...combinedAbsentees, ...(absentData.report || absentData.data)];
      }
      if (leaveData.success && (leaveData.report || leaveData.data)) {
        combinedAbsentees = [...combinedAbsentees, ...(leaveData.report || leaveData.data)];
      }
      const enrichedAbsentees = combinedAbsentees.map((e: any) => ({
        ...e,
        temp_branch: tempMap[e.user_id] || null
      }));
      setAbsentEmployees(enrichedAbsentees);
      try {
        sessionStorage.setItem(`attendance_dashboard_absent${companyCacheSuffix}`, JSON.stringify(enrichedAbsentees));
      } catch {}
      
      if (outstationData.success) {
        setOutstationRecords(outstationData.assignments.filter((a: any) => a.status !== "Cancelled"));
      }

      if (statsData.success && statsData.stats) {
        const s = statsData.stats;
        const total = s.totalEmployees || 0;
        const present = s.presentToday || 0;
        const late = s.lateArrivals || 0;
        const onLeave = s.onLeave || 0;
        const rate = (total - onLeave) > 0 ? Math.round((present / (total - onLeave)) * 100) : 0;

        const newStats = {
          presentToday: present,
          lateArrivals: late,
          absentToday: s.absentToday || 0,
          attendanceRate: rate,
          restDayToday: s.restDayToday || 0,
        };
        setAttendanceStats(newStats);
        try {
          sessionStorage.setItem(`attendance_dashboard_stats${companyCacheSuffix}`, JSON.stringify(newStats));
        } catch {}

        // Seed liveStats from dashboard-stats if SSE snapshot hasn't arrived for this view yet
        setLiveStats((prev) => {
          if (liveUpdatedForViewRef.current && prev.total > 0) return prev;
          const outstationCount = s.outstationToday ?? s.outstation ?? 0;
          const weekendCount = s.restDayToday || 0;
          const companyLeaveCount = s.companyLeave || 0;
          return {
            ...prev,
            present,
            late,
            absent: s.absentToday || 0,
            onLeave,
            companyLeave: companyLeaveCount,
            outstation: outstationCount,
            weekend: weekendCount,
            total,
            expectedWorking: Math.max(0, total - onLeave - companyLeaveCount - weekendCount - outstationCount),
            hasCompanyLeave: companyLeaveCount > 0,
          };
        });
      }
      hasLoadedRef.current = true;
    } catch (error) {
      if (requestSeq !== fetchSeqRef.current) return;
      console.error("Error fetching daily attendance & stats:", error);
    } finally {
      if (requestSeq === fetchSeqRef.current) {
        setLoadingDaily(false);
        setLoadingAbsent(false);
      }
    }
  };

  const fetchAnalytics = async () => {
    setLoadingAnalytics(true);
    try {
      const params = new URLSearchParams({ 
        month: selectedMonth.toString(), 
        year: selectedYear.toString(), 
        date: selectedDate,
        role: role || "",
        branch: queryBranch,
        department: queryDept
      });
      const response = await fetch(`${API_BASE_URL}/api/reports/analytics?${params}`);
      const data = await response.json();
      if (data.success) {
        setMonthlyData(data.monthlyData);
        setBranchComparison(data.branchComparison);
      }
    } catch (error) {
      console.error("Error fetching analytics:", error);
    } finally {
      setLoadingAnalytics(false);
    }
  };

  const fetchTotalLeaveRequests = async () => {
    try {
      const params = new URLSearchParams({
        role: role || "",
        branch: queryBranch,
        department: queryDept
      });
      const response = await fetch(`${API_BASE_URL}/api/reports/total-leave-requests?${params}`);
      const data = await response.json();
      if (data.success) setTotalLeaveRequests(data.totalLeaveRequests);
    } catch (error) {
      console.error("Error fetching total leave requests:", error);
    }
  };



  const fetchLeaveUtilization = async () => {
    setLoadingLeave(true);
    try {
      const params = new URLSearchParams({
        role: role || "",
        branch: queryBranch,
        department: queryDept
      });
      const response = await fetch(`${API_BASE_URL}/api/reports/leave-utilization?${params}`);
      const data = await response.json();
      if (data.success) setLeaveUtilization(data);
    } catch (e) {
      console.error("Error fetching leave utilization:", e);
    } finally {
      setLoadingLeave(false);
    }
  };

  useEffect(() => {
    if (isBranchScoped && userBranch) {
      setSelectedBranchFilter(userBranch);
    }
    if (isDepartmentScoped && userDepartment) {
      setSelectedDepartmentFilter(userDepartment);
    }
  }, [isBranchScoped, isDepartmentScoped, userBranch, userDepartment]);

  useEffect(() => {
    if (loading) return;
    if (activeTab === "attendance") {
      const viewKey = `${selectedDate}|${activeCompany?.id || 1}|${role || ""}|${queryBranch}|${queryDept}`;
      const viewChanged = prevViewKeyRef.current !== null && prevViewKeyRef.current !== viewKey;
      prevViewKeyRef.current = viewKey;
      if (viewChanged) {
        liveUpdatedForViewRef.current = false;
      }
      void fetchDailyAttendance(!hasLoadedRef.current || viewChanged);
      fetchAnalytics();
      fetchTotalLeaveRequests();

    } else if (activeTab === "leave") {
      fetchLeaveUtilization();
    }
  }, [activeTab, selectedMonth, selectedYear, selectedDate, role, userBranch, userDepartment, loading, activeCompany?.id]);

  // ── LIVE-STATS SSE CONNECTION ─────────────────────────────────────────
  useEffect(() => {
    if (loading) return;
    const url = `${API_BASE_URL}/api/presence/live-stats?date=${encodeURIComponent(selectedDate)}&role=${encodeURIComponent(role || "")}&branch=${encodeURIComponent(queryBranch)}&department=${encodeURIComponent(queryDept)}&scope_type=${encodeURIComponent(scopeType || "")}&company_id=${activeCompany?.id || 1}`;
    const es = new EventSource(url);
    liveEsRef.current = es;

    es.onopen = () => setLiveConnected(true);
    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'presence_update') {
          liveUpdatedForViewRef.current = true;
          setLiveStats(data.stats);
          setLiveEmployees(data.employees || []);
          setLiveLastUpdated(data.timestamp);
          setLiveConnected(true);
          setAttendanceStats((prev: any) => ({
            ...prev,
            presentToday: data.stats.present,
            lateArrivals: data.stats.late,
            absentToday: data.stats.absent,
          }));
        }
      } catch (err) {
        console.error('live-stats parse error:', err);
      }
    };
    es.onerror = () => setLiveConnected(false);

    return () => { es.close(); liveEsRef.current = null; };
  }, [selectedDate, role, userBranch, userDepartment, loading, activeCompany?.id]);

  // Handle shared SSE live stream refresh (table data)
  useEffect(() => {
    if (loading) return;
    const unsubscribeSse = subscribePresenceStream(() => {
      try {
        if (activeTab === "attendance") {
          void fetchDailyAttendance(false);
          fetchAnalytics();
        } else if (activeTab === "leave") {
          fetchLeaveUtilization();
        }
      } catch (err) {
        console.error("Error updating stream in reports:", err);
      }
    });

    return () => unsubscribeSse();
  }, [activeTab, selectedMonth, selectedYear, selectedDate, role, userBranch, userDepartment, loading, activeCompany?.id]);

  // Map of employees with approved leave on the selected date from /api/reports/on-leave-employees
  const onLeaveByUserId = useMemo(() => {
    const map = new Map<string, any>();
    absentEmployees.forEach((emp: any) => {
      if (
        emp?.user_id &&
        (emp.status === "On Leave" ||
          emp.status === "Approved Leave" ||
          (Boolean(emp.leave_type) && emp.leave_type !== "Company Holiday"))
      ) {
        map.set(emp.user_id, emp);
      }
    });
    return map;
  }, [absentEmployees]);

  // Normalize display status consistently across Admin Attendance, Absenteeism & On Leave, exports, and branch distribution
  const getEffectiveDisplayStatus = useCallback(
    (record: any): string => {
      const isOutstation = outstationRecords.some(
        (o: any) =>
          o.user_id === record.user_id &&
          o.start_date.slice(0, 10) <= selectedDate &&
          o.end_date.slice(0, 10) >= selectedDate
      );
      if (isOutstation) return "Outstation";

      const rawStatus = record?.status || "Absent";
      if (rawStatus === "Company Leave") return "Company Leave";
      if (
        rawStatus === "Approved Leave" ||
        rawStatus === "On Leave" ||
        (Boolean(record?.leave_type) && record.leave_type !== "Company Holiday") ||
        onLeaveByUserId.has(record?.user_id)
      ) {
        return "Approved Leave";
      }
      return rawStatus;
    },
    [outstationRecords, selectedDate, onLeaveByUserId]
  );

  // Export CSV Handler
  const handleExport = () => {
    if (dailyAttendance.length === 0) {
      toast.error("No data to export");
      return;
    }

    const getPunchConfirmationState = (r: any) => {
      const unconfirmed = new Set(["Pending Verification", "Rejected", "Expired"]);
      const overall = r.verification_status;
      const inVerif = r.clock_in_verification_status || overall;
      const outVerif = r.clock_out_verification_status || overall;
      const isClockInConfirmed = Boolean(r.clock_in) && !unconfirmed.has(inVerif) && overall !== "Rejected" && overall !== "Expired";
      const isClockOutConfirmed = isClockInConfirmed && Boolean(r.clock_out) && !unconfirmed.has(outVerif) && overall !== "Pending Verification";
      return { isClockInConfirmed, isClockOutConfirmed };
    };

    const headers = ["Employee Name", "Branch", "Time In", "Time Out", "Attendance Status", "Work Status"];
    const rows = dailyAttendance.map(r => {
      const { isClockInConfirmed, isClockOutConfirmed } = getPunchConfirmationState(r);
      const attStatus = getEffectiveDisplayStatus(r);
      
      let workStatus = isClockInConfirmed ? "Checked In" : "--";
      if (isClockOutConfirmed) {
         const workHrsStr = calculateWorkingHours(r.clock_in, r.clock_out, getScheduledStartTimeForRecord(r));
         const matchH = workHrsStr.match(/^(\d{2})\s*H\s*(\d{2})\s*M/);
         const totalWorkMins = matchH ? parseInt(matchH[1], 10) * 60 + parseInt(matchH[2], 10) : 0;
         workStatus = totalWorkMins >= 8 * 60 ? "Clocked Out" : "Clocked Out Early";
      } else if ((r as any).clock_out && !isClockOutConfirmed) {
         workStatus = "--";
      }

      return [
        r.full_name,
        (r as any).temp_branch || r.branch,
        isClockInConfirmed ? formatAttendanceTime(r.clock_in) : "--:--",
        isClockOutConfirmed ? formatAttendanceTime(r.clock_out) : "--:--",
        attStatus,
        workStatus
      ];
    });

    const csvContent = [
      headers.join(","),
      ...rows.map(row => row.join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    const dateStr = selectedDate;

    link.setAttribute("href", url);
    link.setAttribute("download", `Rayhar_Attendance_Report_${dateStr}.csv`);
    link.style.visibility = 'hidden';
    link.click();

    toast.success("CSV Report exported successfully!");
  };

  // Export PDF Handler
  const handleExportPDF = () => {
    if (dailyAttendance.length === 0) {
      toast.error("No data to export");
      return;
    }

    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      toast.error("Could not open print window. Please allow popups.");
      return;
    }

    const unconfirmedVerifs = new Set(["Pending Verification", "Rejected", "Expired"]);
    const rowsHtml = dailyAttendance.map(r => {
      const overallV = (r as any).verification_status;
      const inV = (r as any).clock_in_verification_status || overallV;
      const outV = (r as any).clock_out_verification_status || overallV;
      const isClockInConfirmed = Boolean(r.clock_in) && !unconfirmedVerifs.has(inV) && overallV !== "Rejected" && overallV !== "Expired";
      const isClockOutConfirmed = isClockInConfirmed && Boolean(r.clock_out) && !unconfirmedVerifs.has(outV) && overallV !== "Pending Verification";
      const timeIn = isClockInConfirmed ? formatAttendanceTime(r.clock_in) : "--:--";
      const timeOut = isClockOutConfirmed ? formatAttendanceTime(r.clock_out) : "--:--";
      
      const attStatus = getEffectiveDisplayStatus(r);
      
      let workStatus = isClockInConfirmed ? "Checked In" : "--";
      if (isClockOutConfirmed) {
         const workHrsStr = calculateWorkingHours(r.clock_in, r.clock_out, getScheduledStartTimeForRecord(r));
         const matchH = workHrsStr.match(/^(\d{2})\s*H\s*(\d{2})\s*M/);
         const totalWorkMins = matchH ? parseInt(matchH[1], 10) * 60 + parseInt(matchH[2], 10) : 0;
         workStatus = totalWorkMins >= 8 * 60 ? "Clocked Out" : "Clocked Out Early";
      } else if (r.clock_out && !isClockOutConfirmed) {
         workStatus = "--";
      }

      const badgeClass = attStatus.includes("On Time") 
        ? "badge-ontime" 
        : attStatus.includes("Late") 
        ? "badge-late" 
        : attStatus.includes("Company Leave")
        ? "badge-company"
        : attStatus.includes("Leave")
        ? "badge-leave"
        : (attStatus.includes("Weekend") || attStatus.includes("Rest Day"))
        ? "badge-weekend"
        : "badge-absent";

      const workBadgeClass = workStatus === "--" 
        ? "badge-none"
        : workStatus.includes('Early') 
        ? 'badge-late' 
        : 'badge-remote';

      const exportBranch = (r as any).temp_branch || r.branch;

      return `
        <tr>
          <td>${r.full_name}</td>
          <td>${exportBranch}</td>
          <td>${timeIn}</td>
          <td>${timeOut}</td>
          <td>
            <span class="badge ${badgeClass}">${attStatus}</span> 
            ${workStatus !== "--" ? `<span class="badge ${workBadgeClass}">${workStatus}</span>` : ""}
          </td>
        </tr>
      `;
    }).join("");

    const displayDate = selectedDate ? new Date(selectedDate).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) : new Date().toLocaleDateString();

    writePrintDocument(printWindow, `
      <html>
        <head>
          <title>Rayhar Daily Attendance Report - ${displayDate}</title>
          <style>
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #1e293b; padding: 40px; }
            h1 { color: #942392; margin-bottom: 5px; font-size: 24px; font-weight: 800; }
            h2 { color: #64748b; font-size: 13px; margin-top: 0; font-weight: 600; margin-bottom: 30px; text-transform: uppercase; letter-spacing: 1px; }
            .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 40px; padding: 20px; background: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0; }
            .meta-item { font-size: 13px; }
            .meta-item strong { color: #475569; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th { background: #942392; color: white; text-align: left; padding: 12px 16px; font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; }
            td { padding: 12px 16px; border-bottom: 1px solid #e2e8f0; font-size: 13px; }
            tr:nth-child(even) td { background: #f8fafc; }
            .badge { padding: 4px 8px; border-radius: 9999px; font-size: 10px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; white-space: nowrap; display: inline-block; }
            .badge-ontime { background: #d1fae5; color: #065f46; }
            .badge-late { background: #fef3c7; color: #92400e; }
            .badge-absent { background: #fee2e2; color: #991b1b; }
            .badge-company { background: #f3e8ff; color: #6b21a8; }
            .badge-leave { background: #e0f2fe; color: #075985; }
            .badge-weekend { background: #f1f5f9; color: #475569; }
            .badge-remote { background: #dbeafe; color: #1d4ed8; }
            .badge-none { display: none; }
            @media print {
              body { padding: 0; }
              button { display: none; }
            }
          </style>
        </head>
        <body>
          <div style="display: flex; justify-content: space-between; align-items: flex-start;">
            <div>
              <h1 style="margin: 0; font-size: 28px; letter-spacing: -0.5px;">RAYHAR GROUP</h1>
              <h2 style="margin: 2px 0 24px 0; font-size: 13px; font-weight: 700; color: #64748b;">Daily Attendance Report</h2>
            </div>
            <button onclick="window.print();" style="background: #942392; color: white; border: none; padding: 10px 20px; font-weight: 800; border-radius: 8px; cursor: pointer; font-size: 12px; transition: background 0.2s;">PRINT REPORT</button>
          </div>
          
          <div class="meta-grid">
            <div class="meta-item"><strong>Date:</strong> ${displayDate}</div>
            <div class="meta-item"><strong>Total Records:</strong> ${dailyAttendance.length}</div>
          </div>

          <table>
            <thead>
               <tr>
                 <th>Employee Name</th>
                 <th>Branch</th>
                 <th>Time In</th>
                 <th>Time Out</th>
                 <th>Status</th>
               </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </body>
      </html>
    `, { autoPrint: true });
  };

  // Generate Report action using real data
  const triggerGenerateReport = async () => {
    setIsGenerating(true);
    try {
      const params = new URLSearchParams({
        type: generatorType,
        month: selectedMonth,
        year: selectedYear,
        branch: generatorBranch,
        department: generatorDept
      });
      
      const response = await fetch(`${API_BASE_URL}/api/reports/generator?${params}`);
      const data = await response.json();
      
      if (data.success) {
        let reportName = `Rayhar_${generatorType.toUpperCase()}_Report_${selectedMonth}_${selectedYear}.csv`;
        let headers: string[] = [];
        let rows: any[] = [];
        
        if (generatorType === "trends" || generatorType === "stability") {
          headers = ["Employee ID", "Employee Name", "Permanent Branch", "Working Branch", "Date", "Clock In", "Clock Out", "Status", "Late Working Hour", "Working Hours", "Rest"];
          rows = data.data.map((r: any) => {
             const dateStr = r.date || (r.clock_in ? new Date(r.clock_in).toLocaleDateString() : "--");
             const timeIn = r.clock_in ? new Date(r.clock_in).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true }) : "--:--";
             const timeOut = r.clock_out ? new Date(r.clock_out).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true }) : "--:--";
             const scheduledStart = r.scheduled_start_time || workStartTime || "08:30";
             const isFirst = isFirstClockInOfDay(r, data.data);
             const lateWorkingHour = isFirst ? calculateLateWorkingHour(r.clock_in, scheduledStart) : "—";
             const totalHrs = calculateTotalWorkingHoursFormatted(r, scheduledStart);
             const restTime = calculateTotalRestMinutes(r);
             const permanentBranch = r.permanent_branch || r.branch;
             const workingBranch = r.temp_branch || r.branch;
             return [r.user_id, `"${r.full_name}"`, permanentBranch, workingBranch, dateStr, timeIn, timeOut, r.status || "--", lateWorkingHour, totalHrs, restTime];
          });
        } else {
          headers = ["Employee ID", "Employee Name", "Branch", "Leave Type", "Days", "Status"];
          rows = data.data.map((r: any) => [r.user_id, r.full_name, r.branch, r.leave_type, r.days, r.status]);
        }
        
        if (rows.length === 0) {
           toast.error("No data found for the selected filters.");
           setIsGenerating(false);
           return;
        }
        
        const csvContent = [
          headers.join(","),
          ...rows.map(row => row.join(","))
        ].join("\n");

        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const link = document.createElement("a");
        const url = URL.createObjectURL(blob);
        link.setAttribute("href", url);
        link.setAttribute("download", reportName);
        link.style.visibility = 'hidden';
        link.click();

        toast.success(`${generatorType.toUpperCase()} Analytical Report generated successfully!`);
      } else {
         toast.error("Failed to generate report");
      }
    } catch (e) {
      console.error(e);
      toast.error("Error generating report");
    } finally {
      setIsGenerating(false);
    }
  };



  // Region/Department helpers
  const branchRegions: Record<string, string> = {
    "HQ": "East Coast / East Malaysia",
    "KMM": "East Coast / East Malaysia",
    "CNH": "East Coast / East Malaysia",
    "KBG": "East Coast / East Malaysia",
    "TGG": "East Coast / East Malaysia",
    "DGN": "East Coast / East Malaysia",
    "JTH": "East Coast / East Malaysia",
    "KBR": "East Coast / East Malaysia",
    "RMP": "East Coast / East Malaysia",
    "MZM": "East Coast / East Malaysia",
    "TWU": "East Coast / East Malaysia",
    "AOR": "North Malaysia",
"BTM": "North Malaysia",
    "KKS": "North Malaysia",
    "SHA": "Central / West Coast",
    "BBB": "Central / West Coast",
    "KUL": "Central / West Coast",
    "IPH": "Central / West Coast",
    "MJG": "Central / West Coast",
    "MLK": "South Malaysia",
    "SNS": "South Malaysia",
    "JB": "South Malaysia",
    "BTP": "South Malaysia",
  };

  const liveBranchRanking = useMemo(() => {
    const listSource = (branchComparison && branchComparison.length > 0)
      ? [...branchComparison]
      : branches.map(b => ({ branch: b.name, totalEmployees: 0 }));

    activeAssignments.forEach((a: any) => {
       const loc = a.temp_branch_normalized || a.location;
       if (loc && !listSource.find((b:any) => b.branch === loc)) {
             if (role !== "branch_leader") {
                 listSource.push({ branch: loc, totalEmployees: 0 });
             }
         }
    });

    const allRecords = [...dailyAttendance, ...absentEmployees];

    return listSource
      .map(b => {
        const permanentStaffCount = b.totalEmployees || 0;
        
        // Use activeAssignments directly for 100% accurate movement tracking (regardless of if employee clocked in yet)
        const temporaryOut = activeAssignments.filter((a: any) => {
            const pb = a.primary_branch === 'HQ' ? 'HQ' : (a.primary_branch || '');
            const loc = a.temp_branch_normalized || a.location;
            return pb === b.branch && loc !== b.branch;
        }).length;
        
        const temporaryIn = activeAssignments.filter((a: any) => {
            const pb = a.primary_branch === 'HQ' ? 'HQ' : (a.primary_branch || '');
            const loc = a.temp_branch_normalized || a.location;
            return pb !== b.branch && loc === b.branch;
        }).length;
        
        const expectedWorkforce = Math.max(0, permanentStaffCount - temporaryOut) + temporaryIn;

        const validBranches = new Set(listSource.map(bs => bs.branch));

        // Deduplicate dailyAttendance by user_id so multiple clock-ins never inflate branch headcounts
        const uniqueDailyAttendanceMap = new Map<string, any>();
        dailyAttendance.forEach(emp => {
          if (!uniqueDailyAttendanceMap.has(emp.user_id)) {
            uniqueDailyAttendanceMap.set(emp.user_id, emp);
          }
        });
        const uniqueDailyAttendance = Array.from(uniqueDailyAttendanceMap.values());
        
        const activePermanent = uniqueDailyAttendance.filter(emp => {
          if (emp.branch !== b.branch) return false;
          // If they have a temp branch but it's not in our branch list (e.g. a department name), ignore it
          const hasValidTempBranch = emp.temp_branch && validBranches.has(emp.temp_branch);
          return !hasValidTempBranch || emp.temp_branch === b.branch;
        });
        
        const activeTemporary = uniqueDailyAttendance.filter(emp => {
          return emp.branch !== b.branch && emp.temp_branch === b.branch;
        });
        const isUnconfirmedOrRejected = (emp: any) =>
          ['Rejected', 'Expired', 'Pending Verification'].includes(String(emp.verification_status || '')) ||
          ['Absent (Rejected)', 'Absent (Expired)', 'Rejected', 'Expired', 'Pending Verification'].includes(String(emp.status || ''));

        const isEmpOnTime = (emp: any) =>
          !isUnconfirmedOrRejected(emp) && (
            emp.status === 'Present (On Time)' ||
            emp.status === 'Present' ||
            emp.status === 'Present (Override)' ||
            emp.status_clock_in === 'Present (On Time)' ||
            ((emp.status === 'Missing Clock-Out' || emp.missing_clock_out || Boolean(emp.clock_in)) && !emp.is_late && emp.status !== 'Present (Late)' && emp.status_clock_in !== 'Present (Late)')
          );

        const isEmpLate = (emp: any) =>
          !isUnconfirmedOrRejected(emp) && (
            emp.status === 'Present (Late)' ||
            emp.status_clock_in === 'Present (Late)' ||
            ((emp.status === 'Missing Clock-Out' || emp.missing_clock_out || Boolean(emp.clock_in)) && Boolean(emp.is_late))
          );

        const isEmpPresent = (emp: any) => isEmpOnTime(emp) || isEmpLate(emp);

        const presentOnTime = activePermanent.filter(isEmpOnTime).length;
        const presentLate = activePermanent.filter(isEmpLate).length;
        const onLeave = activePermanent.filter(emp => !isEmpPresent(emp) && getEffectiveDisplayStatus(emp) === 'Approved Leave').length;
        const companyLeave = activePermanent.filter(emp => !isEmpPresent(emp) && getEffectiveDisplayStatus(emp) === 'Company Leave').length;
        const outstation = activePermanent.filter(emp => emp.status === 'Outstation' || emp.status_clock_in === 'Outstation').length;
        
        const tempPresent = activeTemporary.filter(isEmpOnTime).length;
        const tempLate = activeTemporary.filter(isEmpLate).length;
        const tempOnLeave = activeTemporary.filter(emp => !isEmpPresent(emp) && getEffectiveDisplayStatus(emp) === 'Approved Leave').length;
        const tempCompanyLeave = activeTemporary.filter(emp => !isEmpPresent(emp) && getEffectiveDisplayStatus(emp) === 'Company Leave').length;
        const tempOutstation = activeTemporary.filter(emp => emp.status === 'Outstation' || emp.status_clock_in === 'Outstation').length;

        const isUpcoming = isSelectedDateFuture;
        const isWeekend = isUpcoming
          ? false
          : activePermanent.length > 0
          ? activePermanent.every(r => {
              const eff = getEffectiveDisplayStatus(r);
              return eff === "Weekend" || eff === "Rest Day" || (Boolean(r.is_rest_day) && eff !== "Approved Leave" && eff !== "Company Leave" && eff !== "Outstation");
            })
          : (function() {
              const parts = (selectedDate || '').split('-').map(Number);
              if (parts.length < 3) return false;
              const [y, m, d] = parts;
              const dateObj = new Date(y, m - 1, d);
              const dayOfWeek = dateObj.getDay();
              const isFirstWeek = d <= 7;
              const branchObj = branches.find(br => br.code === b.branch || br.name === b.branch);
              const zone = branchObj?.operating_zone || (b as any).zone || (['AOR', 'KBR', 'TGG', 'DGN', 'KMM', 'CNH', 'KBG', 'JTH', 'HQ'].includes(b.branch) ? 'ZONE_A' : 'ZONE_B');
              if (zone === "ZONE_A") {
                return dayOfWeek === 5 || (dayOfWeek === 6 && isFirstWeek);
              } else {
                return dayOfWeek === 0 || (dayOfWeek === 6 && isFirstWeek);
              }
            })();

        const totalRecorded = presentOnTime + presentLate + onLeave + companyLeave + outstation + tempPresent + tempLate + tempOnLeave + tempCompanyLeave + tempOutstation;
        const absent = (isUpcoming || isWeekend) ? 0 : Math.max(0, expectedWorkforce - totalRecorded);
        
        let rate = 0;
        const expectedExcludingLeave = (isUpcoming || isWeekend) ? 0 : (expectedWorkforce - onLeave - companyLeave - tempOnLeave - tempCompanyLeave);
        if (isUpcoming) {
          rate = 0;
        } else if (isWeekend) {
          rate = 100;
        } else if (expectedExcludingLeave > 0) {
          rate = Math.round(((presentOnTime + presentLate + outstation + tempPresent + tempLate + tempOutstation) / expectedExcludingLeave) * 100);
        }

        return {
          branch: b.branch,
          rate,
          region: branchRegions[b.branch] || "Unknown",
          totalEmployees: expectedWorkforce,
          permanentStaffCount,
          temporaryOut,
          temporaryIn,
          presentOnTime: isUpcoming ? 0 : presentOnTime,
          presentLate: isUpcoming ? 0 : presentLate,
          tempPresent: isUpcoming ? 0 : tempPresent,
          tempLate: isUpcoming ? 0 : tempLate,
          outstation: isUpcoming ? 0 : (outstation + tempOutstation),
          onLeave: isUpcoming ? 0 : (onLeave + tempOnLeave),
          companyLeave: isUpcoming ? 0 : (companyLeave + tempCompanyLeave),
          absent,
          isWeekend,
          isUpcoming
        };
      })
      .filter(b => liveRegion === "all" || b.region.toLowerCase().includes(liveRegion.toLowerCase()))
      .filter(b => b.permanentStaffCount > 0 || b.temporaryIn > 0 || b.temporaryOut > 0)
      .sort((a, b) => b.rate - a.rate)
      .map(d => ({
         ...d,
         fill: d.isUpcoming ? '#CBD5E1' : d.isWeekend ? '#94A3B8' : d.rate >= 90 ? '#16A34A' : d.rate >= 75 ? '#EAB308' : '#DC2626'
      }));
  }, [branchComparison, branches, dailyAttendance, absentEmployees, selectedDate, isSelectedDateFuture, liveRegion, activeAssignments, getEffectiveDisplayStatus]);

  // Calculate live values
  const activeRateAvg = branchComparison.length > 0
    ? Math.round(branchComparison.reduce((sum, b) => sum + (b.activeRate || 0), 0) / branchComparison.length)
    : 95;

  const totalStaffCount = branchComparison.reduce((sum, b) => sum + Number(b.totalEmployees || 0), 0);

  
  const getMockDepartment = (userId: string) => {
    const hash = userId.split('').reduce((acc: number, char: string) => acc + char.charCodeAt(0), 0);
    const depts = ["UI/UX Team", "Development", "HR", "Managing Director", "Marketing", "Sales"];
    return depts[hash % depts.length];
  };

  const filteredDailyAttendance = useMemo(() => {
    return dailyAttendance
      .map(r => ({
        ...r,
        department: r.department || getMockDepartment(r.user_id)
      }))
      .filter((r) => {
        const matchesBranch = selectedBranchFilter === "all" || r.branch === selectedBranchFilter;
        const matchesDept = selectedDepartmentFilter === "all" || r.department === selectedDepartmentFilter;
        const matchesSearch = r.full_name.toLowerCase().includes(searchTerm.toLowerCase()) || r.user_id.toLowerCase().includes(searchTerm.toLowerCase());
        
        const isFirstPunch = isFirstClockInOfDay(r, dailyAttendance);
        let isLate = false;
        if (r.clock_in && isFirstPunch) {
          if ((r as any).is_late || (r as any).status === "Present (Late)" || ((r as any).late_minutes && (r as any).late_minutes > 0)) {
            isLate = true;
          } else {
            const { hour: threshHour, minute: threshMin } = parseThreshold(lateThresholdTime);
            const thresholdDate = new Date(r.clock_in);
            thresholdDate.setHours(threshHour, threshMin, 0, 0);
            if (new Date(r.clock_in).getTime() > thresholdDate.getTime()) {
              isLate = true;
            }
          }
        }
        
        const displayStatus = getEffectiveDisplayStatus(r);

        const punctualityStatus = r.clock_in ? (isLate ? "Present (Late)" : "Present (On Time)") : null;

        // Exclude Absent/Rest Day employees from Admin Attendance listing (they appear in their respective tables below)
        // Allow Outstation and Leave employees even if they didn't clock in
        // EXCEPT if the user is actively searching for them!
        if (!r.clock_in && displayStatus !== 'Outstation' && displayStatus !== 'Approved Leave' && displayStatus !== 'Company Leave') {
          if (searchTerm.trim() === '' && selectedStatusFilter !== 'weekend' && selectedStatusFilter !== 'absent') return false;
        }
        if ((displayStatus === 'Absent (Expired)' || displayStatus === 'Absent (Rejected)') && selectedStatusFilter !== 'absent_expired' && selectedStatusFilter !== 'absent_rejected' && searchTerm.trim() === '') {
          return false;
        }

        const matchesStatus = selectedStatusFilter === "all" || 
          (selectedStatusFilter === "present_on_time" && (punctualityStatus === "Present (On Time)" || displayStatus === "Present (On Time)")) ||
          (selectedStatusFilter === "present_late" && (punctualityStatus === "Present (Late)" || displayStatus === "Present (Late)")) ||
          (selectedStatusFilter === "approved_leave" && displayStatus === "Approved Leave") ||
          (selectedStatusFilter === "company_leave" && displayStatus === "Company Leave") ||
          (selectedStatusFilter === "outstation" && displayStatus === "Outstation") ||
          (selectedStatusFilter === "weekend" && (displayStatus === "Weekend" || displayStatus === "Rest Day" || Boolean(r.is_rest_day))) ||
          (selectedStatusFilter === "absent" && displayStatus === "Absent") ||
          (selectedStatusFilter === "clocked_out" && r.clock_out != null) ||
          (selectedStatusFilter === "temporary_branch" && !!activeTempUsers[r.user_id]) ||
          (selectedStatusFilter === "multi_location" && multiLocationUsers.includes(r.user_id)) ||
          (selectedStatusFilter === "pending_verification" && (r as any).verification_status === "Pending Verification") ||
          (selectedStatusFilter === "absent_expired" && ((r as any).verification_status === "Expired" || displayStatus === "Absent (Expired)")) ||
          (selectedStatusFilter === "absent_rejected" && ((r as any).verification_status === "Rejected" || displayStatus === "Absent (Rejected)")) ||
          (selectedStatusFilter === "overridden" && ((r as any).verification_status === "Overridden" || displayStatus === "Present (Override)"));
          
        return matchesBranch && matchesDept && matchesSearch && matchesStatus;
      })
      .sort((a, b) => {
        const unconfirmedVerifs = new Set(["Pending Verification", "Rejected", "Expired"]);
        const getSortMeta = (r: any) => {
          const displayStatus = getEffectiveDisplayStatus(r);
          const isOutstation = displayStatus === "Outstation";
          const isLeave =
            displayStatus === "Approved Leave" ||
            displayStatus === "Company Leave" ||
            displayStatus === "On Leave";

          const overallVerif = r.verification_status;
          const inVerif = r.clock_in_verification_status || overallVerif;
          const isClockInConfirmed =
            Boolean(r.clock_in) &&
            !unconfirmedVerifs.has(inVerif) &&
            overallVerif !== "Rejected" &&
            overallVerif !== "Expired";

          const parsedTime = r.clock_in ? new Date(r.clock_in).getTime() : NaN;
          const hasValidConfirmedClockIn = isClockInConfirmed && Number.isFinite(parsedTime);

          let tier = 1;
          if (isOutstation) {
            tier = 2;
          } else if (isLeave) {
            tier = 3;
          } else if (hasValidConfirmedClockIn) {
            tier = 0;
          }

          return {
            tier,
            clockInMs: Number.isFinite(parsedTime) ? parsedTime : -Infinity,
            name: (r.full_name || "").toLowerCase(),
          };
        };

        const metaA = getSortMeta(a);
        const metaB = getSortMeta(b);

        if (metaA.tier !== metaB.tier) {
          return metaA.tier - metaB.tier;
        }

        if (metaA.clockInMs !== metaB.clockInMs) {
          return metaB.clockInMs - metaA.clockInMs;
        }

        return metaA.name.localeCompare(metaB.name);
      });
  }, [dailyAttendance, selectedBranchFilter, selectedDepartmentFilter, searchTerm, selectedStatusFilter, getEffectiveDisplayStatus]);

  const pendingPhotoReviewCount = useMemo(() => {
    if (!isSubsidiaryView) return 0;
    return dailyAttendance.filter((r: any) => r.verification_status === "Pending Verification").length;
  }, [dailyAttendance, isSubsidiaryView]);

  const filteredAbsentEmployees = useMemo(() => {
    return dailyAttendance.filter((r: any) => {
      // We want to show Absent, Absent (Expired), Absent (Rejected), Company Leave, and Approved Leave here.
      // Compute the display status exactly like in Admin Attendance list.
      const displayStatus = getEffectiveDisplayStatus(r);

      if (
        displayStatus !== "Absent" &&
        displayStatus !== "Absent (Expired)" &&
        displayStatus !== "Absent (Rejected)" &&
        displayStatus !== "Company Leave" &&
        displayStatus !== "Approved Leave"
      ) {
        return false;
      }

      const matchesBranch = selectedBranchFilter === "all" || r.branch === selectedBranchFilter;
      const matchesDept = selectedDepartmentFilter === "all" || r.department === selectedDepartmentFilter;
      const matchesSearch = absentSearchTerm === "" || 
        r.full_name?.toLowerCase().includes(absentSearchTerm.toLowerCase()) ||
        r.user_id?.toLowerCase().includes(absentSearchTerm.toLowerCase());
      return matchesBranch && matchesDept && matchesSearch;
    });
  }, [dailyAttendance, selectedBranchFilter, selectedDepartmentFilter, absentSearchTerm, getEffectiveDisplayStatus]);



  const zoneARestEmployees = useMemo(() => {
    return dailyAttendance.filter((r: any) => {
      const dt = new Date(selectedDate);
      const dayOfWeek = dt.getDay();
      const d = dt.getDate();
      const empZone = r.zone || r.operating_zone || (['AOR', 'CNH', 'DGN', 'HQ', 'JTH', 'KBG', 'KBR', 'KMM', 'TGG'].includes((r.branch || '').toUpperCase()) ? 'ZONE_A' : 'ZONE_B');
      
      const actualIsRest = empZone === 'ZONE_A'
        ? (dayOfWeek === 5 || (dayOfWeek === 6 && d <= 7))
        : (dayOfWeek === 0 || (dayOfWeek === 6 && d <= 7));
        
      if (!actualIsRest) return false;
      if (empZone !== 'ZONE_A') return false;

      const displayStatus = getEffectiveDisplayStatus(r);
      const isActuallyOnLeave = displayStatus.toLowerCase().includes("leave") || displayStatus === "Outstation" || absentEmployees.some(ae => ae.user_id === r.user_id && ((ae.status || "").toLowerCase().includes("leave") || ae.status === "Outstation" || ae.type?.toLowerCase().includes("leave")));
      if (isActuallyOnLeave) return false;
      
      const matchesBranch = selectedBranchFilter === "all" || r.branch === selectedBranchFilter;
      const matchesDept = selectedDepartmentFilter === "all" || r.department === selectedDepartmentFilter;
      const matchesSearch = absentSearchTerm === "" || 
        r.full_name?.toLowerCase().includes(absentSearchTerm.toLowerCase()) ||
        r.user_id?.toLowerCase().includes(absentSearchTerm.toLowerCase());
      return matchesBranch && matchesDept && matchesSearch;
    });
  }, [dailyAttendance, selectedBranchFilter, selectedDepartmentFilter, absentSearchTerm, selectedDate, absentEmployees, getEffectiveDisplayStatus]);

  const zoneBRestEmployees = useMemo(() => {
    return dailyAttendance.filter((r: any) => {
      const dt = new Date(selectedDate);
      const dayOfWeek = dt.getDay();
      const d = dt.getDate();
      const empZone = r.zone || r.operating_zone || (['AOR', 'CNH', 'DGN', 'HQ', 'JTH', 'KBG', 'KBR', 'KMM', 'TGG'].includes((r.branch || '').toUpperCase()) ? 'ZONE_A' : 'ZONE_B');
      
      const actualIsRest = empZone === 'ZONE_A'
        ? (dayOfWeek === 5 || (dayOfWeek === 6 && d <= 7))
        : (dayOfWeek === 0 || (dayOfWeek === 6 && d <= 7));
        
      if (!actualIsRest) return false;
      if (empZone !== 'ZONE_B') return false;

      const displayStatus = getEffectiveDisplayStatus(r);
      const isActuallyOnLeave = displayStatus.toLowerCase().includes("leave") || displayStatus === "Outstation" || absentEmployees.some(ae => ae.user_id === r.user_id && ((ae.status || "").toLowerCase().includes("leave") || ae.status === "Outstation" || ae.type?.toLowerCase().includes("leave")));
      if (isActuallyOnLeave) return false;
      
      const matchesBranch = selectedBranchFilter === "all" || r.branch === selectedBranchFilter;
      const matchesDept = selectedDepartmentFilter === "all" || r.department === selectedDepartmentFilter;
      const matchesSearch = absentSearchTerm === "" || 
        r.full_name?.toLowerCase().includes(absentSearchTerm.toLowerCase()) ||
        r.user_id?.toLowerCase().includes(absentSearchTerm.toLowerCase());
      return matchesBranch && matchesDept && matchesSearch;
    });
  }, [dailyAttendance, selectedBranchFilter, selectedDepartmentFilter, absentSearchTerm, selectedDate, absentEmployees, getEffectiveDisplayStatus]);

  const allAnomalies = useMemo(() => {
    const unconfirmedVerifs = new Set(["Pending Verification", "Rejected", "Expired"]);
    return filteredDailyAttendance.flatMap(record => {
      const overallV = (record as any).verification_status;
      const inV = (record as any).clock_in_verification_status || overallV;
      const outV = (record as any).clock_out_verification_status || overallV;
      const isInConfirmed = Boolean(record.clock_in) && !unconfirmedVerifs.has(inV) && overallV !== "Rejected" && overallV !== "Expired";
      const isOutConfirmed = isInConfirmed && Boolean(record.clock_out) && !unconfirmedVerifs.has(outV) && overallV !== "Pending Verification";
      const list = [];
      if (isInConfirmed && (record as any).is_late) {
        list.push({ id: `${record.user_id}-late`, user_id: record.user_id, full_name: record.full_name, branch: record.branch, type: 'LATE', title: 'Late Checked', desc: `Late Arrival today at ${formatAttendanceTime(record.clock_in)}`, color: '#EAB308' });
      }
      if (isOutConfirmed && (record as any).is_early_leaver) {
        list.push({ id: `${record.user_id}-early`, user_id: record.user_id, full_name: record.full_name, branch: record.branch, type: 'EARLY LEAVE', title: 'Early Leave', desc: `Clocked out early at ${formatAttendanceTime(record.clock_out)}`, color: '#F43F5E' });
      }
      if (isInConfirmed && (record as any).missing_clock_out) {
        list.push({ id: `${record.user_id}-missing`, user_id: record.user_id, full_name: record.full_name, branch: record.branch, type: 'MISSING OUT', title: 'Missing Clock-Out', desc: `No clock-out recorded for this shift`, color: '#8B5CF6' });
      }
      if (isOutConfirmed && (record as any).is_overtime) {
        list.push({ id: `${record.user_id}-overtime`, user_id: record.user_id, full_name: record.full_name, branch: record.branch, type: 'OVERTIME', title: 'Overtime', desc: `Logged more than 9 hours for this shift`, color: '#3B82F6' });
      }
      return list;
    });
  }, [filteredDailyAttendance]);

  // Late check count (arrived past dynamic threshold)
  const lateArrivalsCount = filteredDailyAttendance.filter(r => (r as any).is_late).length;

  const lateRate = filteredDailyAttendance.length > 0 
    ? Math.round((lateArrivalsCount / filteredDailyAttendance.length) * 100) 
    : 4;

  // Leave analytics processors
  const rawUtilizationData = leaveUtilization?.departmentUtilization || [];
  const processedLeaveTypes = ["Cuti Tahunan", "Cuti Sakit", "Unpaid Leave"];
  const utilizationChartData = Array.from(new Set(rawUtilizationData.map((r: any) => r.department))).map((dept: any) => {
    const row: any = { department: dept };
    processedLeaveTypes.forEach(type => {
      const match = rawUtilizationData.find((r: any) => r.department === dept && r.leave_type === type);
      row[type] = match ? parseInt(match.total_days) : 0;
    });
    return row;
  });

  const distColors = ['#942392', '#C2185B', '#EAB308'];
  const rawTypeDist = leaveUtilization?.leaveTypeDistribution || [];
  const processedPieData = rawTypeDist.map((r: any) => ({
    name: r.leave_type,
    value: parseInt(r.total_days)
  }));

  const isDashboardSyncLoading = loading || loadingDaily || loadingAbsent;

  return (
    <div className="space-y-6 animate-in fade-in duration-500 w-full pt-2 pb-6">

      {/* ── LIVE PRESENCE PANEL ─────────────────────────────────────────── */}
      

      <PageActions>
        <ExportDropdown onExportCSV={handleExport} onExportPDF={handleExportPDF} />
      </PageActions>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-4 mb-6">
            {(() => {
              const denom = (liveStats.expectedWorking != null && liveStats.expectedWorking > 0)
                ? liveStats.expectedWorking
                : (liveStats.total || 1);
              const totalEmp = liveStats.total || 0;
              const pct = (count: number, base: number) =>
                base > 0 ? Math.min(100, Math.max(0, Math.round((count / base) * 100))) : 0;
              const card6 = liveStats.hasCompanyLeave
                ? {
                    label: "Company Leave",
                    val: `${pct(liveStats.companyLeave || 0, totalEmp)}%`,
                    sub: `${liveStats.companyLeave || 0} / ${totalEmp} Employees`,
                    color: "text-indigo-600 dark:text-indigo-400",
                    bg: "bg-indigo-50 dark:bg-indigo-950/50",
                    borderLeft: "border-l-indigo-500 dark:border-l-indigo-500",
                    barBg: "bg-indigo-600 dark:bg-indigo-500",
                    hoverClass: "hover:border-indigo-500/35 dark:hover:border-indigo-500/55 hover:border-l-indigo-500 dark:hover:border-l-indigo-500 hover:bg-indigo-50/50 dark:hover:bg-indigo-900/20",
                    icon: <Building2 className="w-5 h-5"/>,
                    trend: "—",
                  }
                : {
                    label: "Weekend / Rest Day",
                    val: `${pct(liveStats.weekend || 0, totalEmp)}%`,
                    sub: `${liveStats.weekend || 0} / ${totalEmp} Employees`,
                    color: "text-foreground",
                    bg: "bg-slate-100 dark:bg-slate-800",
                    borderLeft: "border-l-slate-700 dark:border-l-slate-400",
                    barBg: "bg-foreground",
                    hoverClass: "hover:border-slate-500/35 dark:hover:border-slate-400/55 hover:border-l-slate-700 dark:hover:border-l-slate-400 hover:bg-slate-50/50 dark:hover:bg-slate-800/50",
                    icon: <CalendarDays className="w-5 h-5"/>,
                    trend: "—",
                  };
              return [
                {
                  label: "Present Today",
                  val: `${pct(liveStats.present, denom)}%`,
                  sub: `${liveStats.present} / ${denom} Employees`,
                  color: "text-[#942392]",
                  bg: "bg-[#942392]/10 dark:bg-[#942392]/25",
                  borderLeft: "border-l-[#942392] dark:border-l-[#942392]",
                  barBg: "bg-[#942392]",
                  hoverClass: "hover:border-[#942392]/35 dark:hover:border-[#942392]/55 hover:border-l-[#942392] dark:hover:border-l-[#942392] hover:bg-[#942392]/10",
                  icon: <CheckCircle2 className="w-5 h-5"/>,
                  trend: "↑ 5% vs Yesterday",
                },
                {
                  label: "On Time",
                  val: `${pct(Math.max(0, liveStats.present - liveStats.late), denom)}%`,
                  sub: `${Math.max(0, liveStats.present - liveStats.late)} / ${denom} Employees`,
                  color: "text-emerald-600 dark:text-emerald-400",
                  bg: "bg-emerald-50 dark:bg-emerald-950/50",
                  borderLeft: "border-l-emerald-500 dark:border-l-emerald-500",
                  barBg: "bg-emerald-600 dark:bg-emerald-500",
                  hoverClass: "hover:border-emerald-500/35 dark:hover:border-emerald-500/55 hover:border-l-emerald-500 dark:hover:border-l-emerald-500 hover:bg-emerald-50/50 dark:hover:bg-emerald-900/20",
                  icon: <Clock className="w-5 h-5"/>,
                  trend: "—",
                },
                {
                  label: "Late",
                  val: `${pct(liveStats.late, denom)}%`,
                  sub: `${liveStats.late} / ${denom} Employees`,
                  color: "text-amber-600 dark:text-amber-400",
                  bg: "bg-amber-50 dark:bg-amber-950/50",
                  borderLeft: "border-l-amber-500 dark:border-l-amber-500",
                  barBg: "bg-amber-500",
                  hoverClass: "hover:border-amber-500/35 dark:hover:border-amber-500/55 hover:border-l-amber-500 dark:hover:border-l-amber-500 hover:bg-amber-50/50 dark:hover:bg-amber-900/20",
                  icon: <AlertCircle className="w-5 h-5"/>,
                  trend: "—",
                },
                { 
                  label: "Absent", 
                  val: `${pct(liveStats.absent, denom)}%`, 
                  sub: `${liveStats.absent} / ${denom} Employees`, 
                  color: "text-rose-600 dark:text-rose-400", 
                  bg: "bg-rose-50 dark:bg-rose-950/50",
                  borderLeft: "border-l-rose-500 dark:border-l-rose-500",
                  barBg: "bg-rose-600 dark:bg-rose-500",
                  hoverClass: "hover:border-rose-500/35 dark:hover:border-rose-500/55 hover:border-l-rose-500 dark:hover:border-l-rose-500 hover:bg-rose-50/50 dark:hover:bg-rose-900/20",
                  icon: <ShieldAlert className="w-5 h-5"/>, 
                  trend: "—",
                },
                {
                  label: "Leave",
                  val: `${pct(liveStats.onLeave || 0, totalEmp)}%`,
                  sub: `${liveStats.onLeave || 0} / ${totalEmp} Employees`,
                  color: "text-blue-600 dark:text-blue-400",
                  bg: "bg-blue-50 dark:bg-blue-950/50",
                  borderLeft: "border-l-blue-500 dark:border-l-blue-500",
                  barBg: "bg-blue-600 dark:bg-blue-500",
                  hoverClass: "hover:border-blue-500/35 dark:hover:border-blue-500/55 hover:border-l-blue-500 dark:hover:border-l-blue-500 hover:bg-blue-50/50 dark:hover:bg-blue-900/20",
                  icon: <CalendarIcon className="w-5 h-5"/>,
                  trend: "—",
                },
                card6,
                {
                  label: "Outstation",
                  val: `${pct(liveStats.outstation || 0, totalEmp)}%`,
                  sub: `${liveStats.outstation || 0} / ${totalEmp} Employees`,
                  color: "text-pink-600 dark:text-pink-400",
                  bg: "bg-pink-50 dark:bg-pink-950/50",
                  borderLeft: "border-l-pink-500 dark:border-l-pink-500",
                  barBg: "bg-pink-600 dark:bg-pink-500",
                  hoverClass: "hover:border-pink-500/35 dark:hover:border-pink-500/55 hover:border-l-pink-500 dark:hover:border-l-pink-500 hover:bg-pink-50/50 dark:hover:bg-pink-900/20",
                  icon: <MapPin className="w-5 h-5"/>,
                  trend: "—",
                },
              ];
            })().map((k, i) => (
                <div key={i} className={`kpi-card-bottom-shadow relative overflow-hidden border border-gray-200 dark:border-slate-800/80 shadow-sm border-l-4 ${k.borderLeft} bg-card rounded-md p-4 flex flex-col justify-between h-[150px] cursor-pointer ${k.hoverClass}`}>
                <div className="flex items-start justify-between">
                  <div className={`p-2 rounded-lg ${k.bg} ${k.color}`}>
                    {k.icon}
                  </div>
                </div>
                <div className="flex-1 flex flex-col justify-end">
                  {isDashboardSyncLoading ? (
                    <>
                      <Skeleton className={`h-7 ${i % 2 === 0 ? "w-14" : "w-16"} rounded-lg mt-2`} />
                      <p className="text-[10px] font-semibold text-foreground uppercase tracking-wide mt-1 line-clamp-1">{k.label}</p>
                      <div className="flex flex-col mt-1 space-y-1.5 mb-2">
                        <Skeleton className="h-2.5 w-16 rounded" />
                        <Skeleton className="h-2.5 w-24 rounded" />
                      </div>
                      <Skeleton className="w-full h-2 rounded-full" />
                    </>
                  ) : (
                    <>
                      <p className="text-2xl font-black text-slate-800 dark:text-gray-100 leading-none mt-2">{k.val}</p>
                      <p className="text-[10px] font-semibold text-foreground uppercase tracking-wide mt-1 line-clamp-1">{k.label}</p>
                      <div className="flex flex-col mt-1 space-y-1 mb-2">
                        <p className={`text-[9px] font-medium ${k.trend.includes('↑') ? 'text-emerald-600' : 'text-foreground'}`}>{k.trend}</p>
                        <p className="text-[10px] text-slate-700 dark:text-slate-300 font-bold whitespace-nowrap">{k.sub}</p>
                      </div>
                      {/* Pill-shaped Progress Bar */}
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden flex items-center">
                        <div 
                          className={`analytics-progress-bar h-full ${k.barBg} transition-all duration-500`} 
                          style={{ width: k.val }}
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>
            ))}
      </div>

      {/* FILTER BAR SECTION */}
      <Card className="border border-slate-100 dark:border-slate-800/80 bg-card overflow-hidden mb-6 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
        <div className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="shrink-0">
            <h2 className="text-base font-bold text-gray-800 dark:text-gray-200 flex items-center gap-2">
              <Filter className="w-4 h-4 text-foreground" /> Analytics Filters
            </h2>
            <p className="text-[10px] text-foreground font-medium ml-6 mt-0.5 uppercase tracking-widest">
              {isDashboardSyncLoading ? (
                <Skeleton className="h-3 w-28 rounded inline-block align-middle" />
              ) : (
                `${filteredDailyAttendance.length} Records Found`
              )}
            </p>
          </div>
            
            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              {/* Search Filter */}
              <div className="relative w-full sm:w-[175px] shrink-0">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-foreground pointer-events-none" />
                <input 
                  type="text"
                  placeholder="Search Employee..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full h-9 pl-9 pr-3 text-[11px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-gray-700 dark:text-gray-300 placeholder:text-foreground focus:outline-none focus:ring-1 focus:ring-[#942392] focus:border-[#942392] transition-all"
                />
              </div>

              {/* Date Filter */}
              <div className="relative w-[calc(50%-0.25rem)] sm:w-auto shrink-0">
                <Popover>
                  <PopoverTrigger asChild>
                    <button className="appearance-none flex items-center justify-between px-3 py-2 bg-card border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-[11px] font-black rounded-md shadow-sm outline-none cursor-pointer tracking-widest h-9 gap-2 hover:border-[#942392]/40 w-full sm:min-w-[135px]">
                      {new Date(selectedDate).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })} <CalendarDays className="w-4 h-4 text-foreground shrink-0" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl bg-card z-50" align="start">
                    <Calendar
                      mode="single"
                      selected={new Date(selectedDate)}
                      onSelect={(d) => {
                        if (d) setSelectedDate(new Date(d.getTime() - (d.getTimezoneOffset() * 60000)).toISOString().split('T')[0]);
                      }}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              </div>

              {/* Department Filter */}
              {!isDepartmentScoped && !isBranchScoped && (
                <Select value={selectedDepartmentFilter} onValueChange={setSelectedDepartmentFilter}>
                  <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[140px] shrink-0 h-9 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shadow-none outline-none whitespace-nowrap gap-1.5 [&>span]:block [&>span]:truncate [&>span]:line-clamp-none [&>svg]:shrink-0 hover:border-[#942392]/40 hover:ring-1 hover:ring-[#942392]/40 hover:bg-[#942392]/5 dark:hover:border-[#942392]/60 dark:hover:ring-[#942392]/60 dark:hover:bg-[#942392]/20 transition-all duration-200 focus:ring-0 focus-visible:ring-1 focus-visible:ring-[#942392] data-[state=open]:border-[#942392] data-[state=open]:ring-1 data-[state=open]:ring-[#942392]/40">
                    <SelectValue placeholder="Department" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Departments</SelectItem>
                    {departments.map((dept, idx) => (
                      <SelectItem key={idx} value={dept}>{toProperCase(dept)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {/* Branch Filter */}
              {!isBranchScoped && !isDepartmentScoped && (
                <Select value={selectedBranchFilter} onValueChange={setSelectedBranchFilter}>
                  <SelectTrigger className="flex-1 min-w-[115px] sm:flex-none sm:w-[150px] shrink-0 h-9 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shadow-none outline-none whitespace-nowrap gap-1.5 [&>span]:block [&>span]:truncate [&>span]:line-clamp-none [&>svg]:shrink-0 hover:border-[#942392]/40 hover:ring-1 hover:ring-[#942392]/40 hover:bg-[#942392]/5 dark:hover:border-[#942392]/60 dark:hover:ring-[#942392]/60 dark:hover:bg-[#942392]/20 transition-all duration-200 focus:ring-0 focus-visible:ring-1 focus-visible:ring-[#942392] data-[state=open]:border-[#942392] data-[state=open]:ring-1 data-[state=open]:ring-[#942392]/40">
                    <SelectValue placeholder="All Branches" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Branches</SelectItem>
                    {branches.map((b, idx) => (
                      <SelectItem key={idx} value={b.code}>{b.code} - {toProperCase(b.name)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {/* Status Filter */}
              <Select value={selectedStatusFilter} onValueChange={setSelectedStatusFilter}>
                <SelectTrigger className="flex-1 min-w-[140px] sm:flex-none sm:min-w-[172px] sm:w-auto shrink-0 h-9 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shadow-none outline-none whitespace-nowrap text-left gap-2 [&>span]:block [&>span]:truncate [&>span]:line-clamp-none [&>svg]:shrink-0 hover:border-[#942392]/40 hover:ring-1 hover:ring-[#942392]/40 hover:bg-[#942392]/5 dark:hover:border-[#942392]/60 dark:hover:ring-[#942392]/60 dark:hover:bg-[#942392]/20 transition-all duration-200 focus:ring-0 focus-visible:ring-1 focus-visible:ring-[#942392] data-[state=open]:border-[#942392] data-[state=open]:ring-1 data-[state=open]:ring-[#942392]/40">
                  <SelectValue placeholder="Select Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="present_on_time">Present (On Time)</SelectItem>
                  <SelectItem value="present_late">Present (Late)</SelectItem>
                  <SelectItem value="approved_leave">Approved Leave</SelectItem>
                  <SelectItem value="company_leave">Company Leave</SelectItem>
                  <SelectItem value="outstation">Outstation</SelectItem>
                  <SelectItem value="weekend">Weekend / Rest Day</SelectItem>
                  <SelectItem value="clocked_out">Clocked Out</SelectItem>
                  <SelectItem value="temporary_branch">Temporary Branch</SelectItem>
                  <SelectItem value="multi_location">Multi-Location</SelectItem>
                  {isSubsidiaryView && (
                    <>
                      <SelectItem value="pending_verification">Pending Verification</SelectItem>
                      <SelectItem value="absent_expired">Absent (Expired)</SelectItem>
                      <SelectItem value="absent_rejected">Absent (Rejected)</SelectItem>
                      <SelectItem value="overridden">Overridden</SelectItem>
                    </>
                  )}
                </SelectContent>
              </Select>
              
              <button
                onClick={() => {
                  setSearchTerm("");
                  setSelectedDepartmentFilter("all");
                  setSelectedBranchFilter("all");
                  setSelectedStatusFilter("all");
                }}
                className="h-9 px-3 shrink-0 text-[11px] font-bold text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 flex items-center gap-1.5 transition-colors"
                title="Reset Filters"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>

            </div>
          </div>
      </Card>

      {/* ADMIN ATTENDANCE TABLE */}
      <Card id="admin-attendance" className="border border-slate-100 dark:border-slate-800/80 bg-card overflow-hidden mb-6 scroll-mt-24 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
        <div className="p-4 border-b border-gray-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-gray-800 dark:text-gray-200">Admin Attendance</h2>
              <span title="Absent employees are shown in the 'Employee Absenteeism' table to avoid duplication" className="text-xs text-foreground">(Absentees listed separately)</span>
            </div>
            
            <div className="flex flex-wrap items-center gap-3 mt-1">
              <div className="bg-pink-50/80 dark:bg-pink-950/40 border border-pink-100 dark:border-pink-900/50 px-3 py-1.5 rounded-md flex items-center gap-2">
                <span className="text-[10px] font-bold text-pink-500 dark:text-pink-400 uppercase tracking-wider">Total Outstation</span>
                {isDashboardSyncLoading ? <Skeleton className="h-4 w-5 rounded" /> : <span className="text-[13px] font-black text-pink-700 dark:text-pink-300">{liveStats.outstation || 0}</span>}
              </div>
              <div className="bg-red-50/80 dark:bg-red-950/40 border border-red-100 dark:border-red-900/50 px-3 py-1.5 rounded-md flex items-center gap-2">
                <span className="text-[10px] font-bold text-red-500 dark:text-red-400 uppercase tracking-wider">Total Absent</span>
                {isDashboardSyncLoading ? <Skeleton className="h-4 w-5 rounded" /> : <span className="text-[13px] font-black text-red-700 dark:text-red-300">{liveStats.absent || 0}</span>}
              </div>
              <div className="bg-blue-50/80 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 px-3 py-1.5 rounded-md flex items-center gap-2">
                <span className="text-[10px] font-bold text-blue-500 dark:text-blue-400 uppercase tracking-wider">Total On Leave</span>
                {isDashboardSyncLoading ? <Skeleton className="h-4 w-5 rounded" /> : <span className="text-[13px] font-black text-blue-700 dark:text-blue-300">{liveStats.onLeave || 0}</span>}
              </div>
              <div className="bg-purple-50/80 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900/50 px-3 py-1.5 rounded-md flex items-center gap-2">
                <span className="text-[10px] font-bold text-purple-500 dark:text-purple-400 uppercase tracking-wider">Total Temporary</span>
                {isDashboardSyncLoading ? <Skeleton className="h-4 w-5 rounded" /> : <span className="text-[13px] font-black text-purple-700 dark:text-purple-300">{Object.keys(activeTempUsers).length}</span>}
              </div>
              <div className="bg-slate-50/80 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-md flex items-center gap-2">
                <span className="text-[10px] font-bold text-foreground uppercase tracking-wider">Multi Location</span>
                {isDashboardSyncLoading ? <Skeleton className="h-4 w-5 rounded" /> : <span className="text-[13px] font-black text-slate-700 dark:text-slate-200">{multiLocationUsers.length}</span>}
              </div>
              {isSubsidiaryView && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedStatusFilter((prev) =>
                      prev === "pending_verification" ? "all" : "pending_verification"
                    )
                  }
                  className={`px-3 py-1.5 rounded-md flex items-center gap-2 border transition-colors ${
                    selectedStatusFilter === "pending_verification"
                      ? "bg-yellow-100 dark:bg-yellow-900/50 border-yellow-400 dark:border-yellow-600"
                      : "bg-yellow-50/80 dark:bg-yellow-950/30 border-yellow-200 dark:border-yellow-900/50 hover:bg-yellow-100/70"
                  }`}
                >
                  <span className="text-[10px] font-bold text-yellow-700 dark:text-yellow-300 uppercase tracking-wider">
                    Pending Photo Review
                  </span>
                  {isDashboardSyncLoading ? (
                    <Skeleton className="h-4 w-5 rounded" />
                  ) : (
                    <span className="text-[13px] font-black text-yellow-800 dark:text-yellow-200">
                      {pendingPhotoReviewCount}
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        <CardContent className="p-0">
          {isDashboardSyncLoading ? (
            <div className="relative overflow-x-auto max-h-[360px] overflow-y-auto custom-scrollbar">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50 dark:bg-slate-900 text-foreground uppercase text-[9px] font-bold tracking-wider border-b border-gray-200 dark:border-slate-800 sticky top-0 z-10">
                  <tr>
                    <th className="pl-6 pr-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Employee</th>
                    <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Status</th>
                    <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Time In</th>
                    <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Time Out</th>
                    <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Late</th>
                    <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Working Hours</th>
                    {isSubsidiaryView && (
                      <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Verification</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx}>
                      <td className="pl-6 pr-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <Skeleton className="w-8 h-8 rounded-md shrink-0" />
                          <div className="space-y-1.5">
                            <Skeleton className={`h-3.5 ${idx % 2 === 0 ? "w-40" : "w-32"} rounded`} />
                            <Skeleton className="h-2.5 w-24 rounded" />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3"><Skeleton className="h-5 w-24 rounded-full" /></td>
                      <td className="px-4 py-3"><Skeleton className="h-3.5 w-16 rounded" /></td>
                      <td className="px-4 py-3"><Skeleton className="h-3.5 w-16 rounded" /></td>
                      <td className="px-4 py-3"><Skeleton className="h-3.5 w-12 rounded" /></td>
                      <td className="px-4 py-3"><Skeleton className="h-6 w-20 rounded-full" /></td>
                      {isSubsidiaryView && (
                        <td className="px-4 py-3"><Skeleton className="h-5 w-20 rounded-full" /></td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="relative overflow-x-auto max-h-[360px] overflow-y-auto custom-scrollbar">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50 dark:bg-slate-900 text-foreground uppercase text-[9px] font-bold tracking-wider border-b border-gray-200 dark:border-slate-800 sticky top-0 z-10">
                  <tr>
                    <th className="pl-6 pr-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Employee</th>
                    <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Status</th>
                    <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Time In</th>
                    <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Time Out</th>
                    <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Late</th>
                    <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Working Hours</th>
                    {isSubsidiaryView && (
                      <th className="px-4 py-3.5 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Verification</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                  {filteredDailyAttendance.length > 0 ? (
                    filteredDailyAttendance.slice((currentPage - 1) * parseInt(limit), currentPage * parseInt(limit)).map((record, index) => {
                      const unconfirmedVerifs = new Set(["Pending Verification", "Rejected", "Expired"]);
                      const overallVerif = (record as any).verification_status;
                      const inVerif = (record as any).clock_in_verification_status || overallVerif;
                      const outVerif = (record as any).clock_out_verification_status || overallVerif;
                      const isClockInConfirmed = Boolean(record.clock_in) && !unconfirmedVerifs.has(inVerif) && overallVerif !== "Rejected" && overallVerif !== "Expired";
                      const isClockOutConfirmed = isClockInConfirmed && Boolean(record.clock_out) && !unconfirmedVerifs.has(outVerif) && overallVerif !== "Pending Verification";
                      const hasPendingClockOut = Boolean(record.clock_out) && !isClockOutConfirmed;

                      const isFirstClockIn = (record as any).is_first_clock_in !== undefined
                        ? Boolean((record as any).is_first_clock_in)
                        : isFirstClockInOfDay(record, filteredDailyAttendance);
                      const recordStartTime = getScheduledStartTimeForRecord(record);

                      const lateMinStr = !isClockInConfirmed
                        ? "--"
                        : !isFirstClockIn
                        ? "—"
                        : calculateLateWorkingHour(record, recordStartTime, 'min', isFirstClockIn);

                      const sessionRecord = {
                        clock_in: isClockInConfirmed ? record.clock_in : null,
                        clock_out: isClockOutConfirmed ? record.clock_out : null,
                        time_in: isClockInConfirmed ? record.time_in : null,
                        time_out: isClockOutConfirmed ? record.time_out : null,
                        status: (record as any).status
                      };
                      const workHrsStr = (!isClockInConfirmed || hasPendingClockOut)
                        ? "--"
                        : calculateTotalWorkingHoursFormatted(sessionRecord, isFirstClockIn ? recordStartTime : undefined);
                      const matchH = workHrsStr.match(/(\d+)\s*[hH]\s*(\d+)\s*[mM]/i);
                      const totalWorkMins = matchH ? parseInt(matchH[1], 10) * 60 + parseInt(matchH[2], 10) : 0;
                      const isGoodHrs = totalWorkMins >= 8 * 60;

                      const attStatus = getEffectiveDisplayStatus(record);
                      const effectiveLeaveType = (record as any).leave_type || onLeaveByUserId.get(record.user_id)?.leave_type || null;
                      
                      let isRecordLate = false;
                      if (isClockInConfirmed && record.clock_in && isFirstClockIn) {
                        if ((record as any).is_late || (record as any).status === "Present (Late)" || ((record as any).late_minutes && (record as any).late_minutes > 0)) {
                          isRecordLate = true;
                        } else {
                          const { hour: threshHour, minute: threshMin } = parseThreshold(lateThresholdTime);
                          const thresholdDate = new Date(record.clock_in);
                          thresholdDate.setHours(threshHour, threshMin, 0, 0);
                          if (new Date(record.clock_in).getTime() > thresholdDate.getTime()) {
                            isRecordLate = true;
                          }
                        }
                      }
                      const punctualityTag = isRecordLate ? "Present (Late)" : "Present (On Time)";

                      let workStatus: string | null = null;
                      if (isClockOutConfirmed) {
                        workStatus = isGoodHrs ? "Clocked Out" : "Clocked Out Early";
                      } else if (isClockInConfirmed && attStatus === "Missing Clock-Out") {
                        workStatus = punctualityTag;
                      }
                      
                      const attStatusClass = attStatus === "Present (On Time)" 
                        ? "bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-400 border border-green-100 dark:border-green-800/50"
                        : attStatus === "Present (Late)"
                        ? "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-100 dark:border-amber-800/50"
                        : attStatus === "Pending Verification"
                        ? "bg-yellow-50 dark:bg-yellow-500/15 text-yellow-700 dark:text-yellow-300 border border-yellow-300 dark:border-yellow-500/40"
                        : attStatus === "Present (Override)"
                        ? "bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-500/40"
                        : attStatus === "Absent (Expired)"
                        ? "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-300 dark:border-zinc-600"
                        : attStatus === "Absent (Rejected)"
                        ? "bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border border-red-300 dark:border-red-500/40"
                        : attStatus === "Company Leave"
                        ? "bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-400 border border-purple-100 dark:border-purple-800/50"
                        : attStatus === "Approved Leave"
                        ? "bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 border border-blue-100 dark:border-blue-800/50"
                        : attStatus === "Outstation"
                        ? "bg-pink-50 dark:bg-pink-950/30 text-pink-700 dark:text-pink-400 border border-pink-200 dark:border-pink-800/50 shadow-sm"
                        : (attStatus === "Weekend" || attStatus === "Rest Day")
                        ? "bg-gray-50 dark:bg-slate-900/50 text-gray-700 dark:text-gray-300 border border-gray-100 dark:border-slate-800"
                        : "bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-400 border border-red-100 dark:border-red-800/50";

                      const attStatusDot = attStatus === "Present (On Time)" 
                        ? "bg-green-500"
                        : attStatus === "Present (Late)"
                        ? "bg-amber-500"
                        : attStatus === "Company Leave"
                        ? "bg-purple-500"
                        : attStatus === "Approved Leave"
                        ? "bg-blue-500"
                        : attStatus === "Outstation"
                        ? "bg-pink-500"
                        : (attStatus === "Weekend" || attStatus === "Rest Day")
                        ? "bg-gray-400"
                        : "bg-red-500";

                      const workStatusClass = workStatus === "Present (On Time)"
                        ? "bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-400 border border-green-100 dark:border-green-800/50"
                        : workStatus === "Present (Late)"
                        ? "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-100 dark:border-amber-800/50"
                        : workStatus === "Clocked Out Early"
                        ? "bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border border-rose-100 dark:border-rose-800/50"
                        : "bg-gray-50 dark:bg-slate-900/50 text-gray-700 dark:text-gray-300 border border-gray-100 dark:border-slate-800";

                      return (
                        <tr key={`${record.user_id}-${record.clock_in || index}`} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/40 transition-colors">
                          
                          <td className="pl-6 pr-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-md bg-[#942392]/10 text-[#942392] font-bold flex items-center justify-center text-xs uppercase shadow-sm flex-shrink-0">
                                {record.full_name.charAt(0)}
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                                  <span className="font-semibold text-gray-800 dark:text-gray-200 block text-xs">{record.full_name}</span>
                                  { ((record as any).temp_branch || (record as any).attendance_type === "Temporary Assignment") && (
                                    <span className="bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[9px] font-extrabold px-1.5 py-0.5 rounded shadow-xs flex items-center gap-1">
                                      <MapPin className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
                                      TEMP ASSIGNMENT : {(record as any).temp_branch || "HQ"}
                                    </span>
                                  ) }
                                  { !((record as any).temp_branch) && (record as any).attendance_type === "Multi-Location" && multiLocationUsers.includes(record.user_id) && (record as any).clock_in_location && (record as any).clock_in_location !== (record as any).permanent_branch && (
                                    <span className="bg-cyan-100 text-cyan-900 dark:bg-cyan-950/70 dark:text-cyan-300 border border-cyan-300 dark:border-cyan-700 text-[9px] font-extrabold px-1.5 py-0.5 rounded shadow-xs flex items-center gap-1">
                                      <MapPin className="w-2.5 h-2.5 text-cyan-600 dark:text-cyan-400" />
                                      MULTI-LOCATION: {(record as any).clock_in_location}
                                    </span>
                                  ) }
                                </div>
                                <span className="text-[10px] text-foreground capitalize">{((record as any).role || "").replace(/_/g, ' ')} • {(record as any).permanent_branch || record.branch}{((record as any).permanent_branch || record.branch) === "HQ" && record.department ? `, • ${record.department}` : ""}</span>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-1 items-start">
                              <span className={`inline-flex items-center justify-center px-2.5 py-0.5 text-[10px] tracking-wider font-extrabold uppercase rounded-full border shadow-2xs whitespace-nowrap ${attStatusClass}`}>
                                <span>{attStatus}</span>
                              </span>
                              {(attStatus === "Approved Leave" || attStatus === "On Leave") && effectiveLeaveType && (
                                <span className="text-[10px] text-muted-foreground font-semibold pl-1">
                                  {effectiveLeaveType}
                                </span>
                              )}
                              {isClockInConfirmed && workStatus && (
                                <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-medium ${workStatusClass}`}>
                                  {workStatus}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[11px] text-gray-600 font-medium">{isClockInConfirmed ? formatAttendanceTime(record.clock_in) : "--:--"}</td>
                          <td className="px-4 py-3 text-[11px] text-gray-600 font-medium">{isClockOutConfirmed ? formatAttendanceTime(record.clock_out) : "--:--"}</td>
                          <td
                            className={`px-4 py-3 text-[11px] font-medium ${
                              lateMinStr === "0 Min"
                                ? "text-[#008000] dark:text-[#008000]"
                                : "text-foreground"
                            }`}
                            style={lateMinStr === "0 Min" ? { color: "#008000" } : undefined}
                          >
                            {lateMinStr}
                          </td>
                          <td className="px-4 py-3">
                            {(!isClockInConfirmed || hasPendingClockOut) ? (
                              <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap bg-gray-50 text-gray-500 border-gray-200 dark:bg-slate-800/60 dark:text-slate-400 dark:border-slate-700">
                                --
                              </span>
                            ) : (
                              <span className={`inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap ${isGoodHrs ? 'bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/20' : 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-500/10 dark:border-rose-500/20'}`}>
                                {workHrsStr === '--' ? '0 H 00 Min' : (() => {
                                  const match = workHrsStr.match(/(\d+)\s*[hH]\s*(\d+)\s*[mM]/i);
                                  return match ? `${parseInt(match[1], 10)} H ${match[2].padStart(2, '0')} Min` : workHrsStr;
                                })()}
                              </span>
                            )}
                          </td>
                          {isSubsidiaryView && (
                            <td className="px-4 py-3 whitespace-nowrap">
                              {(record as any).attendance_id ? (
                                <div className="flex items-center gap-1.5">
                                  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${getVerificationBadgeProps((record as any).verification_status).className}`}>
                                    {getVerificationBadgeProps((record as any).verification_status).label}
                                  </span>
                                  {((record as any).clock_in_photo_url || (record as any).clock_out_photo_url || (record as any).verification_status !== "Approved") && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      className="h-6 px-2 text-[10px] font-bold"
                                      onClick={() => setReviewAttendanceId((record as any).attendance_id)}
                                    >
                                      {(record as any).verification_status === "Pending Verification" ? "Review" : "View"}
                                    </Button>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[10px] text-muted-foreground">--</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={isSubsidiaryView ? 7 : 6} className="px-6 py-10 text-center text-xs font-bold text-foreground uppercase tracking-wider italic">
                        No logs registered on this date
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          
          {filteredDailyAttendance.length > 0 && !isDashboardSyncLoading && (
            <TablePagination
              currentPage={currentPage}
              totalItems={filteredDailyAttendance.length}
              pageSize={parseInt(limit) || 10}
              onPageChange={setCurrentPage}
              onPageSizeChange={(newSize) => setLimit(String(newSize))}
            />
          )}
        </CardContent>
      </Card>

      {/* EMPLOYEE ABSENTEEISM TABLE */}
      <Card id="employee-absenteeism" className="border border-slate-100 dark:border-slate-800/80 bg-card overflow-hidden mb-6 scroll-mt-24 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
        <div className="p-4 border-b border-gray-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-bold text-gray-800 dark:text-gray-200">Employee Absenteeism & On Leave</h2>
            <span className="px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider rounded bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border border-red-100 dark:border-red-900/50">
              {isDashboardSyncLoading ? (
                <Skeleton className="h-3.5 w-20 rounded inline-block align-middle" />
              ) : (
                `${filteredAbsentEmployees.length} Employees`
              )}
            </span>
          </div>
          
          <div className="flex items-center gap-3 mt-3 sm:mt-0">
            <div className="relative w-full sm:w-[220px]">
              <Search className="absolute left-3 top-2 h-3 w-3 text-foreground" />
              <input 
                type="text"
                placeholder="Search..."
                value={absentSearchTerm}
                onChange={(e) => setAbsentSearchTerm(e.target.value)}
                className="pl-8 pr-3 py-1 w-full text-[11px] bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-gray-200 dark:border-slate-800 rounded-md focus:outline-none focus:ring-1 focus:ring-[#942392] h-7 shadow-sm placeholder:text-muted-foreground"
              />
            </div>
          </div>
        </div>

        <CardContent className="p-0">
          {isDashboardSyncLoading ? (
            <div className="relative overflow-x-auto max-h-[320px] overflow-y-auto custom-scrollbar">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50 dark:bg-slate-900 text-foreground uppercase text-[9px] font-bold tracking-wider border-b border-gray-100 dark:border-slate-800 sticky top-0 z-10">
                  <tr>
                    <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Employee</th>
                    <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Branch</th>
                    <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Department</th>
                    <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Role</th>
                    <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <tr key={idx}>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2">
                          <Skeleton className="w-8 h-8 rounded-md shrink-0" />
                          <div className="space-y-1.5">
                            <Skeleton className={`h-3.5 ${idx % 2 === 0 ? "w-40" : "w-32"} rounded`} />
                            <Skeleton className="h-2.5 w-16 rounded" />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2"><Skeleton className="h-3.5 w-14 rounded" /></td>
                      <td className="px-4 py-2"><Skeleton className="h-3.5 w-24 rounded" /></td>
                      <td className="px-4 py-2"><Skeleton className="h-3.5 w-24 rounded" /></td>
                      <td className="px-4 py-2"><Skeleton className="h-5 w-20 rounded-full" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <>
              <div className="relative overflow-x-auto max-h-[320px] overflow-y-auto custom-scrollbar">
                <table className="w-full text-sm text-left">
                  <thead className="bg-gray-50 dark:bg-slate-900 text-foreground uppercase text-[9px] font-bold tracking-wider border-b border-gray-100 dark:border-slate-800 sticky top-0 z-10">
                    <tr>
                      <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Employee</th>
                      <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Branch</th>
                      <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Department</th>
                      <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Role</th>
                      <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                    {filteredAbsentEmployees.length > 0 ? (
                      filteredAbsentEmployees.slice((absentCurrentPage - 1) * parseInt(absentLimit), absentCurrentPage * parseInt(absentLimit)).map((emp) => {
                        const displayStatus = getEffectiveDisplayStatus(emp);
                        const effectiveLeaveType = (emp as any).leave_type || onLeaveByUserId.get(emp.user_id)?.leave_type || null;

                        return (
                        <tr key={emp.user_id} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="px-4 py-2">
                            <div className="flex items-center gap-2">
                              <div className={`w-8 h-8 rounded-md font-bold flex items-center justify-center text-xs uppercase shadow-sm ${displayStatus === 'Outstation' ? 'bg-pink-100 dark:bg-pink-950/50 text-pink-700 dark:text-pink-300' : displayStatus === 'Company Leave' ? 'bg-purple-100 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300' : (displayStatus === 'On Leave' || displayStatus === 'Approved Leave') ? 'bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300' : 'bg-red-500/10 dark:bg-red-950/50 text-red-600 dark:text-red-400'}`}>
                                {emp.full_name.charAt(0)}
                              </div>
                              <div>
                                <span className="font-semibold text-gray-800 dark:text-gray-200 block text-xs">{emp.full_name}</span>
                                <span className="text-[10px] text-foreground mt-0.5 block">{emp.user_id}</span>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-2 text-[11px] text-gray-600 dark:text-slate-300 font-medium">{emp.branch || "HQ"}</td>
                          <td className="px-4 py-2 text-[11px] text-gray-600 dark:text-slate-300 font-medium">{emp.department || "—"}</td>
                          <td className="px-4 py-2 text-[11px] text-gray-600 dark:text-slate-300 font-medium capitalize">
                            {(emp as any).role?.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase())}
                          </td>
                          <td className="px-4 py-2">
                            {displayStatus === 'Outstation' ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] tracking-wider font-extrabold uppercase rounded-full border shadow-2xs whitespace-nowrap bg-pink-50 dark:bg-pink-950/40 text-pink-700 dark:text-pink-300 border-pink-200 dark:border-pink-900/50 shadow-sm">
                                <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-pink-500" />
                                <span>Outstation</span>
                              </span>
                            ) : displayStatus === 'Company Leave' ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] tracking-wider font-extrabold uppercase rounded-full border shadow-2xs whitespace-nowrap bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-900/50 shadow-sm">
                                <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-purple-500" />
                                <span>Company Leave</span>
                              </span>
                            ) : (displayStatus === 'On Leave' || displayStatus === 'Approved Leave') ? (
                              <div className="flex flex-col gap-1 items-start">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] tracking-wider font-extrabold uppercase rounded-full border shadow-2xs whitespace-nowrap bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-900/50 shadow-sm">
                                  <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-blue-500" />
                                  <span>On Leave</span>
                                </span>
                                {effectiveLeaveType && (
                                  <span className="text-[10px] text-muted-foreground font-semibold pl-1">
                                    {effectiveLeaveType}
                                  </span>
                                )}
                              </div>
                            ) : displayStatus === 'Absent (Expired)' ? (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] tracking-wider font-extrabold uppercase rounded-full border shadow-2xs whitespace-nowrap bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-300 dark:border-zinc-600">
                                  <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-zinc-500" />
                                  <span>Absent (Expired)</span>
                                </span>
                                {isSubsidiaryView && (emp as any).attendance_id && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[10px] font-bold border-blue-300 text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:text-blue-300"
                                    onClick={() => setReviewAttendanceId((emp as any).attendance_id)}
                                  >
                                    Override
                                  </Button>
                                )}
                              </div>
                            ) : displayStatus === 'Absent (Rejected)' ? (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] tracking-wider font-extrabold uppercase rounded-full border shadow-2xs whitespace-nowrap bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900/50">
                                  <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-red-500" />
                                  <span>Absent (Rejected)</span>
                                </span>
                                {isSubsidiaryView && (emp as any).attendance_id && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[10px] font-bold"
                                    onClick={() => setReviewAttendanceId((emp as any).attendance_id)}
                                  >
                                    View
                                  </Button>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] tracking-wider font-extrabold uppercase rounded-full border shadow-2xs whitespace-nowrap bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-100 dark:border-red-900/50">
                                <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-red-500" />
                                <span>Absent</span>
                              </span>
                            )}
                          </td>
                        </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={5} className="px-4 py-10 text-center text-xs font-bold text-foreground uppercase tracking-wider italic">
                          All hands on deck! No employees are absent today.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* PAGINATION FOR ABSENTEEISM */}
              <TablePagination
                currentPage={absentCurrentPage}
                totalItems={filteredAbsentEmployees.length}
                pageSize={parseInt(absentLimit) || 10}
                onPageChange={setAbsentCurrentPage}
                onPageSizeChange={(newSize) => setAbsentLimit(String(newSize))}
              />
            </>
          )}
        </CardContent>
      </Card>
      
      {/* REST DAY EMPLOYEES GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* ZONE A */}
        <Card className="border border-slate-100 dark:border-slate-800/80 bg-card overflow-hidden rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
          <div className="p-4 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Employees on Rest Day (Zone A)</h2>
            <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider rounded bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-slate-700">
              {isDashboardSyncLoading ? <Skeleton className="h-3.5 w-5 rounded inline-block align-middle" /> : zoneARestEmployees.length}
            </span>
          </div>
          <CardContent className="p-0">
            <div className="relative overflow-x-auto max-h-[300px] overflow-y-auto custom-scrollbar">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50/80 dark:bg-slate-900 text-foreground dark:text-foreground uppercase text-[9px] font-bold tracking-wider border-b border-gray-100 dark:border-slate-800 sticky top-0">
                  <tr>
                    <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Employee</th>
                    <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Branch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                  {isDashboardSyncLoading ? (
                    Array.from({ length: 3 }).map((_, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-2.5">
                          <Skeleton className={`h-3.5 ${idx % 2 === 0 ? "w-36" : "w-28"} rounded`} />
                          <Skeleton className="h-2.5 w-16 rounded mt-1" />
                        </td>
                        <td className="px-4 py-2.5"><Skeleton className="h-3.5 w-12 rounded" /></td>
                      </tr>
                    ))
                  ) : zoneARestEmployees.length > 0 ? (
                    zoneARestEmployees.map(emp => (
                      <tr key={emp.user_id} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/50 transition-colors">
                        <td className="px-4 py-2">
                          <span className="font-semibold text-gray-800 dark:text-gray-200 block text-xs">{emp.full_name}</span>
                          <span className="text-[10px] text-foreground mt-0.5 block">{emp.user_id}</span>
                        </td>
                        <td className="px-4 py-2 text-[11px] text-gray-600 dark:text-foreground font-medium">{emp.branch || "HQ"}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={2} className="px-4 py-8 text-center text-[10px] font-bold text-foreground dark:text-foreground uppercase tracking-wider italic">
                        No Zone A employees on rest day.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* ZONE B */}
        <Card className="border border-slate-100 dark:border-slate-800/80 bg-card overflow-hidden rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
          <div className="p-4 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Employees on Rest Day (Zone B)</h2>
            <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider rounded bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-slate-700">
              {isDashboardSyncLoading ? <Skeleton className="h-3.5 w-5 rounded inline-block align-middle" /> : zoneBRestEmployees.length}
            </span>
          </div>
          <CardContent className="p-0">
            <div className="relative overflow-x-auto max-h-[300px] overflow-y-auto custom-scrollbar">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50/80 dark:bg-slate-900 text-foreground dark:text-foreground uppercase text-[9px] font-bold tracking-wider border-b border-gray-100 dark:border-slate-800 sticky top-0">
                  <tr>
                    <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Employee</th>
                    <th className="px-4 py-2 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Branch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                  {isDashboardSyncLoading ? (
                    Array.from({ length: 3 }).map((_, idx) => (
                      <tr key={idx}>
                        <td className="px-4 py-2.5">
                          <Skeleton className={`h-3.5 ${idx % 2 === 0 ? "w-36" : "w-28"} rounded`} />
                          <Skeleton className="h-2.5 w-16 rounded mt-1" />
                        </td>
                        <td className="px-4 py-2.5"><Skeleton className="h-3.5 w-12 rounded" /></td>
                      </tr>
                    ))
                  ) : zoneBRestEmployees.length > 0 ? (
                    zoneBRestEmployees.map(emp => (
                      <tr key={emp.user_id} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/50 transition-colors">
                        <td className="px-4 py-2">
                          <span className="font-semibold text-gray-800 dark:text-gray-200 block text-xs">{emp.full_name}</span>
                          <span className="text-[10px] text-foreground mt-0.5 block">{emp.user_id}</span>
                        </td>
                        <td className="px-4 py-2 text-[11px] text-gray-600 dark:text-foreground font-medium">{emp.branch || "HQ"}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={2} className="px-4 py-8 text-center text-[10px] font-bold text-foreground dark:text-foreground uppercase tracking-wider italic">
                        No Zone B employees on rest day.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* HISTORICAL CHARTS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        
        {/* Branch Workforce Distribution */}
        <Card className="border border-slate-100 dark:border-slate-800/80 bg-card overflow-hidden lg:col-span-6 flex flex-col h-fit rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
          <CardHeader className="pb-4 pt-5 px-6 border-b border-gray-100 dark:border-slate-800 flex flex-row items-start justify-between">
            <CardTitle className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Branch Workforce Distribution</CardTitle>

          </CardHeader>
          <CardContent className="pt-6 px-6 pb-6 flex-1 flex flex-col justify-between">
            <div className={`space-y-4 flex-1 pr-2 ${liveBranchRanking.length > 5 ? 'overflow-y-auto max-h-[220px]' : 'overflow-y-visible'}`}>
              {isDashboardSyncLoading || (loadingAnalytics && liveBranchRanking.length === 0) ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <div key={idx} className="flex flex-col gap-1.5">
                    <div className="flex justify-between items-end">
                      <div className="space-y-1">
                        <Skeleton className={`h-3.5 ${idx % 2 === 0 ? "w-36" : "w-28"} rounded`} />
                        <Skeleton className="h-2.5 w-16 rounded" />
                      </div>
                      <Skeleton className="h-3.5 w-10 rounded" />
                    </div>
                    <Skeleton className="w-full h-2 rounded-full" />
                  </div>
                ))
              ) : (
                <>
                  <TooltipProvider>
                    {liveBranchRanking.map((branch: any, idx: number) => {
                  return (
                    <div key={idx} className="flex flex-col gap-1">
                      <div className="flex justify-between items-end">
                        <div className="flex flex-col">
                          <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">{FULL_BRANCH_NAMES[branch.branch] || (branches.find(b => b.code === branch.branch)?.name ? `${branch.branch} - ${toProperCase(branches.find(b => b.code === branch.branch)?.name)}` : branch.branch)}</span>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[9px] font-semibold text-foreground flex items-center gap-1">
                              👥 {branch.permanentStaffCount} Staff
                            </span>
                            {branch.temporaryIn > 0 && (
                              <span className="text-[9px] font-bold text-[#8b4513] bg-orange-100/70 px-1 rounded flex items-center gap-1">
                                🟤 {branch.temporaryIn} Temporary Staff
                              </span>
                            )}
                            {branch.temporaryOut > 0 && (
                              <span className="text-[9px] font-bold text-slate-500 bg-slate-100 dark:text-slate-400 dark:bg-slate-800 px-1 rounded flex items-center gap-1">
                                {branch.temporaryOut} Temporary Staff Out
                              </span>
                            )}
                          </div>
                        </div>
                        {branch.isUpcoming ? (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">Upcoming</span>
                        ) : branch.isWeekend ? (
                          <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-foreground border border-slate-200 dark:border-slate-700">Weekend</span>
                        ) : (
                          <span className={`text-[10px] font-black ${branch.rate >= 90 ? 'text-emerald-500' : branch.rate >= 75 ? 'text-amber-500' : 'text-red-500'}`}>{branch.rate}%</span>
                        )}
                      </div>
                      <UITooltip delayDuration={100}>
                        <TooltipTrigger asChild>
                      <div className="cursor-pointer w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 flex overflow-hidden">
                            {branch.isUpcoming ? (
                              <div className="h-full w-full bg-slate-200 dark:bg-slate-700 rounded-full"></div>
                            ) : branch.isWeekend ? (
                              <div className="h-full w-full bg-slate-300 dark:bg-slate-600 rounded-full"></div>
                            ) : branch.totalEmployees > 0 ? (
                              <>
                                {branch.presentOnTime > 0 && <div className="h-full bg-[#10b981]" style={{ width: `${(branch.presentOnTime / branch.totalEmployees) * 100}%` }}></div>}
                                {branch.tempPresent > 0 && <div className="h-full bg-[#8b4513]" style={{ width: `${(branch.tempPresent / branch.totalEmployees) * 100}%` }}></div>}
                                {(branch.presentLate + branch.tempLate) > 0 && <div className="h-full bg-[#f59e0b]" style={{ width: `${((branch.presentLate + branch.tempLate) / branch.totalEmployees) * 100}%` }}></div>}
                                {branch.outstation > 0 && <div className="h-full bg-pink-500" style={{ width: `${(branch.outstation / branch.totalEmployees) * 100}%` }}></div>}
                                {branch.onLeave > 0 && <div className="h-full bg-blue-500" style={{ width: `${(branch.onLeave / branch.totalEmployees) * 100}%` }}></div>}
                                {branch.companyLeave > 0 && <div className="h-full bg-purple-500" style={{ width: `${(branch.companyLeave / branch.totalEmployees) * 100}%` }}></div>}
                                {branch.absent > 0 && <div className="h-full bg-red-500" style={{ width: `${(branch.absent / branch.totalEmployees) * 100}%` }}></div>}
                              </>
                            ) : (
                              <div className="h-full w-full bg-slate-200 dark:bg-slate-700"></div>
                            )}
                          </div>
                        </TooltipTrigger>
                        <TooltipContent
                          side="bottom"
                          align="center"
                          sideOffset={8}
                          collisionPadding={{ top: 150, bottom: 16, left: 16, right: 16 }}
                          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl rounded-xl p-3 z-40 w-max whitespace-nowrap text-left min-w-[200px]"
                        >
                          <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100 mb-2 border-b border-slate-100 dark:border-slate-800 pb-1">{FULL_BRANCH_NAMES[branch.branch] || (branches.find(b => b.code === branch.branch)?.name ? `${branch.branch} - ${toProperCase(branches.find(b => b.code === branch.branch)?.name)}` : branch.branch)}</p>
                          <div className="flex flex-col gap-1 text-[9px] text-slate-600 dark:text-slate-300 mb-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                            <p className="flex justify-between items-center gap-4"><span className="text-slate-600 dark:text-slate-300">Permanent Staff:</span> <span className="font-bold text-slate-800 dark:text-slate-200">{branch.permanentStaffCount}</span></p>
                            <p className="flex justify-between items-center gap-4"><span className="text-slate-600 dark:text-slate-300">Temporary In:</span> <span className="font-bold text-slate-800 dark:text-slate-200">{branch.temporaryIn}</span></p>
                            <p className="flex justify-between items-center gap-4"><span className="text-slate-600 dark:text-slate-300">Temporary Out:</span> <span className="font-bold text-slate-800 dark:text-slate-200">{branch.temporaryOut}</span></p>
                            <p className="flex justify-between items-center gap-4 font-black mt-1"><span className="text-slate-800 dark:text-slate-100">Expected Workforce:</span> <span className="font-bold text-slate-900 dark:text-white">{branch.totalEmployees}</span></p>
                          </div>
                          <div className="flex flex-col gap-1 text-[9px] text-slate-600 dark:text-slate-300">
                            {branch.isUpcoming ? (
                              <p className="flex items-center gap-1.5 font-semibold text-slate-500 dark:text-slate-400">
                                <span className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600"></span>
                                Upcoming
                              </p>
                            ) : branch.isWeekend ? (
                              <>
                                <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-slate-400"></div>Weekend / Rest Day:</span> <span className="font-bold text-slate-700 dark:text-slate-300">{branch.totalEmployees}</span></p>
                                <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-red-500"></div>Absent:</span> <span className="font-bold text-slate-700 dark:text-slate-300">0</span></p>
                              </>
                            ) : (
                              <>
                                <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-[#10b981]"></div>Present (On Time):</span> <span className="font-bold text-emerald-600 dark:text-emerald-400">{branch.presentOnTime}</span></p>
                                {branch.tempPresent > 0 && <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-[#8b4513]"></div>Temporary Present:</span> <span className="font-bold text-[#8b4513]">{branch.tempPresent}</span></p>}
                                <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]"></div>Late{branch.tempLate > 0 && <span className="text-[8px] font-medium opacity-60">({branch.tempLate} Temp)</span>}:</span> <span className="font-bold text-amber-500 dark:text-amber-400">{branch.presentLate + branch.tempLate}</span></p>
                                <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-pink-500"></div>Outstation:</span> <span className="font-bold text-pink-500 dark:text-pink-400">{branch.outstation}</span></p>
                                <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-blue-500"></div>On Leave:</span> <span className="font-bold text-blue-500 dark:text-blue-400">{branch.onLeave}</span></p>
                                <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-purple-500"></div>Company Leave:</span> <span className="font-bold text-purple-500 dark:text-purple-400">{branch.companyLeave}</span></p>
                                <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-red-500"></div>Absent:</span> <span className="font-bold text-red-500 dark:text-red-400">{branch.absent}</span></p>
                              </>
                            )}
                          </div>
                        </TooltipContent>
                      </UITooltip>
                    </div>
                  );
                })}
              </TooltipProvider>
              {liveBranchRanking.length === 0 && (
                <div className="text-center text-foreground text-xs py-10 font-medium">No branches found in this region.</div>
              )}
                </>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-gray-100 dark:border-slate-800 flex justify-between items-center">
              <p className="text-[10px] font-semibold text-foreground flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                {isDashboardSyncLoading || (loadingAnalytics && liveBranchRanking.length === 0) ? (
                  <Skeleton className="h-3 w-28 rounded inline-block" />
                ) : (
                  <>
                    Showing {liveBranchRanking.length} locations
                    {liveBranchRanking.filter((b: any) => b.isWeekend).length > 0 && (
                      <span className="ml-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-foreground border border-slate-200 dark:border-slate-700">
                        {liveBranchRanking.filter((b: any) => b.isWeekend).length} on Weekend
                      </span>
                    )}
                  </>
                )}
              </p>
              <p 
                className="text-[10px] font-bold text-[#942392] cursor-pointer hover:underline flex items-center gap-1"
                onClick={() => navigate((role === "head_of_department" || role === "hod" || role === "branch_leader") ? "/employees" : "/branches")}
              >
                View All <ChevronRight className="w-3 h-3" />
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Attendance Overview */}
        <Card className="border border-slate-100 dark:border-slate-800/80 bg-card overflow-hidden lg:col-span-6 flex flex-col h-fit rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
          <CardHeader className="pb-4 pt-5 px-6 border-b border-gray-100 dark:border-slate-800 flex flex-row items-start justify-between">
            <CardTitle className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Attendance Overview</CardTitle>
          </CardHeader>
          <CardContent className="pt-6 px-6 pb-6 flex-1 flex flex-col">
            
            {/* KPI micro-header */}
            <div className="grid grid-cols-6 gap-3 mb-6">
              <div className="flex flex-col items-center justify-center py-3 px-2 rounded-[24px] border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] bg-slate-50/50 dark:bg-slate-800/30 transition-colors border-l-4 border-transparent hover:border-blue-500 hover:-translate-y-1 hover:shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800">
                <span className="text-[10px] font-bold text-foreground uppercase text-center tracking-tight leading-tight mb-1">Total<br/>Employees</span>
                {isDashboardSyncLoading ? <Skeleton className="h-6 w-8 rounded mt-0.5" /> : <span className="text-[20px] font-black text-slate-800 dark:text-slate-100">{liveStats.total || 0}</span>}
              </div>
              <div className="flex flex-col items-center justify-center py-3 px-2 rounded-[24px] border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] bg-slate-50/50 dark:bg-slate-800/30 transition-colors border-l-4 border-transparent hover:border-emerald-500 hover:-translate-y-1 hover:shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800">
                <span className="text-[10px] font-bold text-foreground uppercase text-center tracking-tight leading-tight mb-1">Total<br/>Present</span>
                {isDashboardSyncLoading ? <Skeleton className="h-6 w-8 rounded mt-0.5" /> : <span className="text-[20px] font-black text-slate-800 dark:text-slate-100">{liveStats.present || 0}</span>}
              </div>
              <div className="flex flex-col items-center justify-center py-3 px-2 rounded-[24px] border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] bg-slate-50/50 dark:bg-slate-800/30 transition-colors hover:border-purple-200 dark:hover:border-purple-900/50">
                <span className="text-[10px] font-bold text-foreground uppercase text-center tracking-tight leading-tight mb-1">Present<br/>(On Time)</span>
                {isDashboardSyncLoading ? <Skeleton className="h-6 w-8 rounded mt-0.5" /> : <span className="text-[20px] font-black text-slate-800 dark:text-slate-100">{Math.max(0, (liveStats.present || 0) - (liveStats.late || 0))}</span>}
              </div>
              <div className="flex flex-col items-center justify-center py-3 px-2 rounded-[24px] border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] bg-slate-50/50 dark:bg-slate-800/30 transition-colors hover:border-purple-200 dark:hover:border-purple-900/50">
                <span className="text-[10px] font-bold text-foreground uppercase text-center tracking-tight leading-tight mb-1">Present<br/>(Late)</span>
                {isDashboardSyncLoading ? <Skeleton className="h-6 w-8 rounded mt-0.5" /> : <span className="text-[20px] font-black text-slate-800 dark:text-slate-100">{liveStats.late || 0}</span>}
              </div>
              <div className="flex flex-col items-center justify-center py-3 px-2 rounded-[24px] border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] bg-slate-50/50 dark:bg-slate-800/30 transition-colors border-l-4 border-transparent hover:border-rose-500 hover:-translate-y-1 hover:shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800">
                <span className="text-[10px] font-bold text-foreground uppercase text-center tracking-tight leading-tight mb-1">Absent<br/>&nbsp;</span>
                {isDashboardSyncLoading ? <Skeleton className="h-6 w-8 rounded mt-0.5" /> : <span className="text-[20px] font-black text-slate-800 dark:text-slate-100">{liveStats.absent || 0}</span>}
              </div>
              <div className="flex flex-col items-center justify-center py-3 px-2 rounded-[24px] border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] bg-slate-50/50 dark:bg-slate-800/30 transition-colors border-l-4 border-transparent hover:border-purple-500 hover:-translate-y-1 hover:shadow-lg hover:bg-slate-50 dark:hover:bg-slate-800">
                <span className="text-[10px] font-bold text-foreground uppercase text-center tracking-tight leading-tight mb-1">Outstation<br/>&nbsp;</span>
                {isDashboardSyncLoading ? <Skeleton className="h-6 w-8 rounded mt-0.5" /> : <span className="text-[20px] font-black text-slate-800 dark:text-slate-100">{liveStats.outstation || 0}</span>}
              </div>
            </div>

            {/* Main Content Box */}
            <div className="flex flex-col gap-6">

              {/* Weekend Banner */}
              {!isDashboardSyncLoading && !isSelectedDateFuture && (liveStats.weekend || 0) > 0 && (
                <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg px-4 py-2.5">
                  <span className="w-2 h-2 rounded-full bg-slate-400 flex-shrink-0"></span>
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-foreground">
                    <span className="font-black text-slate-800 dark:text-slate-200">{liveStats.weekend}</span> employees are on a <span className="font-black text-slate-800 dark:text-slate-200">Weekend / Rest Day</span> today.
                  </p>
                </div>
              )}

              {/* Upcoming Banner */}
              {!isDashboardSyncLoading && isSelectedDateFuture && (
                <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg px-4 py-2.5">
                  <span className="w-2 h-2 rounded-full bg-slate-400 flex-shrink-0"></span>
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-foreground">
                    <span className="font-black text-slate-800 dark:text-slate-200">Upcoming</span> — Attendance statistics are not recorded for future dates.
                  </p>
                </div>
              )}
              
              {/* Top: Donut Chart & Breakdown */}
              {isDashboardSyncLoading ? (
                <div className="flex flex-row items-center gap-8">
                  <Skeleton className="h-[160px] w-[160px] rounded-full shrink-0" />
                  <div className="flex-1 flex flex-col justify-center space-y-3">
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <Skeleton className="w-3 h-3 rounded-full shrink-0" />
                          <Skeleton className={`h-3.5 ${idx % 2 === 0 ? "w-28" : "w-24"} rounded`} />
                        </div>
                        <Skeleton className="h-3.5 w-12 rounded" />
                      </div>
                    ))}
                  </div>
                </div>
              ) : (() => {
                const donutData = isSelectedDateFuture
                  ? [{ name: 'Upcoming', value: liveStats.total || 1, color: '#CBD5E1' }]
                  : [
                      { name: 'Present (On Time)', value: Math.max(0, (liveStats.present || 0) - (liveStats.late || 0)), color: '#16A34A' },
                      { name: 'Present (Late)', value: liveStats.late || 0, color: '#EAB308' },
                      { name: 'Outstation', value: liveStats.outstation || 0, color: '#f746b9' },
                      { name: 'Approved Leave', value: liveStats.onLeave || 0, color: '#3B82F6' },
                      { name: 'Company Leave', value: liveStats.companyLeave || 0, color: '#8B5CF6' },
                      ...(liveStats.weekend ? [{ name: 'Weekend / Rest Day', value: liveStats.weekend, color: '#64748B' }] : []),
                      { name: 'Absent', value: liveStats.absent || 0, color: '#DC2626' },
                    ];
                return (
                  <div className="flex flex-row items-center gap-8">
                    <div className="relative h-[160px] w-[160px] shrink-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <RechartsPieChart>
                          <Tooltip
                            wrapperStyle={{ zIndex: 100 }}
                            content={({ active, payload }) => {
                              if (active && payload && payload.length) {
                                const slice = payload[0].payload;
                                const count = slice.value;
                                const total = liveStats.total || 1;
                                const pct = Math.round((count / total) * 100);
                                return (
                                  <div className="bg-slate-900/95 dark:bg-slate-800/95 text-white px-2.5 py-1.5 rounded-lg shadow-xl border border-slate-700/60 backdrop-blur-sm text-xs z-50 pointer-events-none">
                                    <div className="flex items-center gap-1.5 mb-0.5">
                                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: slice.color }} />
                                      <span className="font-bold text-slate-100">{slice.name}</span>
                                    </div>
                                    <div className="flex items-center justify-between gap-3 text-slate-300 text-[10px] font-medium">
                                      <span>Count: <b className="text-white font-black">{count}</b></span>
                                      <span className="text-emerald-400 font-bold">{pct}%</span>
                                    </div>
                                  </div>
                                );
                              }
                              return null;
                            }}
                          />
                          <Pie
                            data={donutData}
                            cx="50%"
                            cy="50%"
                            innerRadius={50}
                            outerRadius={75}
                            paddingAngle={3}
                            dataKey="value"
                            stroke="none"
                            cornerRadius={6}
                            onMouseEnter={(entry) => setHoveredSlice(entry)}
                            onMouseLeave={() => setHoveredSlice(null)}
                          >
                            {donutData.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={entry.color} className="cursor-pointer outline-none hover:opacity-80 transition-opacity" />
                            ))}
                          </Pie>
                        </RechartsPieChart>
                      </ResponsiveContainer>
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-[28px] font-black text-gray-900 dark:text-gray-100 leading-none">
                          {isSelectedDateFuture ? "—" : hoveredSlice ? hoveredSlice.value : Math.max(0, (liveStats.present || 0) - (liveStats.late || 0))}
                        </span>
                        <span className="text-[9px] font-bold uppercase tracking-wider text-foreground mt-1 text-center max-w-[110px] truncate">
                          {isSelectedDateFuture ? "UPCOMING" : hoveredSlice ? hoveredSlice.name : "PRESENT (ON TIME)"}
                        </span>
                      </div>
                    </div>

                    {/* Status Legend */}
                    <div className="flex-1 flex flex-col justify-center space-y-2">
                      {donutData.map((entry, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className="w-3 h-3 rounded-full shrink-0 shadow-sm"
                              style={{ backgroundColor: entry.color }}
                            />
                            <span className="text-[12px] font-bold text-gray-700 dark:text-slate-300 truncate">
                              {entry.name}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[13px] font-black text-gray-900 dark:text-gray-100">
                              {entry.value}
                            </span>
                            <span className="text-[11px] font-bold text-foreground min-w-[32px] text-right">
                              ({liveStats.total > 0 ? Math.round((entry.value / liveStats.total) * 100) : 0}%)
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Anomaly Insight Section */}
              {!isDashboardSyncLoading && !isSelectedDateFuture && ((liveStats.absent || 0) / (liveStats.total || 1)) > 0.2 && (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/40 rounded-lg p-4 flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span className="text-[13px] font-semibold">Attendance dropped {Math.min(Math.round(((liveStats.absent || 0)/(liveStats.total || 1))*100), 100)}% this month.</span>
                  </div>
                  <p className="text-[12px] text-amber-700 dark:text-amber-400 pl-6">
                    Primary cause:<br />
                    <span className="font-medium text-amber-900 dark:text-amber-200">{liveStats.absent || 0} employees currently absent.</span>
                  </p>
                  <div className="pl-6 pt-1">
                    <button
                      onClick={() => navigate((role === "head_of_department" || role === "hod" || role === "branch_leader") ? "/employees" : "/branches")}
                      className="text-[12px] font-semibold text-amber-700 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-200 flex items-center gap-1"
                    >
                      View Employees <ChevronDown className="w-3 h-3 -rotate-90" />
                    </button>
                  </div>
                </div>
              )}

            </div>
          </CardContent>
        </Card>


      </div>

      {/* HR Subsidiary Photo Verification, Review & Manual Override Modal */}
      <AttendanceVerificationModal
        open={reviewAttendanceId !== null}
        onOpenChange={(next) => { if (!next) setReviewAttendanceId(null); }}
        attendanceId={reviewAttendanceId}
        canReview={canHrReview}
        reviewerId={String(user?.user_id || user?.id || "")}
        reviewerName={user?.full_name || user?.name || "HR Admin"}
        reviewerRole={String(role || "hr_admin")}
        onActionCompleted={() => {
          void fetchDailyAttendance(false);
        }}
      />
    </div>
  );
}


