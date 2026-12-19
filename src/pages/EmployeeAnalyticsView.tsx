import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { API_BASE_URL, getActiveCompanyId } from "../config/api";
import { formatLeaveDays, roundLeaveDays } from "@/utils/leaveFormat";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, ReferenceLine
} from "recharts";
import { Flame, Info, Trophy, Briefcase, CalendarCheck2, ArrowUpRight, ArrowDownRight, Clock, Zap, MapPin, Search, PlusCircle, AlertCircle, Calendar, Maximize, Minimize, FileText, X } from "lucide-react";
import { TiltKpiCard, KPI_INTERACTIVE_STYLES } from "@/components/shared/TiltKpiCard";

const formatShortDisplayDate = (dateStr: string): string => {
  if (!dateStr) return "-";
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return dateStr;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

interface PersonalAttendanceAlertCardProps {
  title: string;
  subtitle: string;
  badgeLabel: string;
  modalTitle: string;
  modalDescription: string;
  emptyMessage: string;
  dates: string[];
  isLoading: boolean;
}

function PersonalAttendanceAlertCard({
  title,
  subtitle,
  badgeLabel,
  modalTitle,
  modalDescription,
  emptyMessage,
  dates,
  isLoading,
}: PersonalAttendanceAlertCardProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const query = searchTerm.trim().toLowerCase();
  const filteredDates = dates.filter((d) => {
    if (!query) return true;
    return formatShortDisplayDate(d).toLowerCase().includes(query) || d.includes(query);
  });

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Card className="kpi-interactive-card h-full p-5 shadow-sm border border-red-200 dark:border-red-900/30 bg-red-50/50 dark:bg-red-900/10 cursor-pointer rounded-[20px]">
          <div className="flex justify-between items-center mb-4 border-b border-red-100 dark:border-red-900/20 pb-3">
            <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">{title}</h3>
          </div>

          <div className="flex flex-col gap-1">
            <p className="text-sm text-foreground dark:text-foreground font-medium">{subtitle}</p>
            <div className="flex items-end gap-3 mt-1">
              {isLoading ? (
                <Skeleton className="h-10 w-24 mt-1" />
              ) : (
                <>
                  <h2 className="text-4xl font-black text-red-600 dark:text-red-500">
                    {dates.length.toString().padStart(2, "0")}
                  </h2>
                  <span
                    className={`px-2 py-0.5 text-xs font-bold rounded mb-1 ${
                      dates.length > 0
                        ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                        : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                    }`}
                  >
                    {dates.length > 0 ? badgeLabel : "Clear"}
                  </span>
                </>
              )}
            </div>
          </div>
        </Card>
      </DialogTrigger>

      <DialogContent className="w-[calc(100vw-2.5rem)] max-w-[380px] sm:max-w-[540px] p-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl shadow-2xl">
        <DialogHeader className="px-5 py-4 pr-11 text-left border-b border-rose-600/80 dark:border-rose-700 bg-rose-500 dark:bg-rose-600 space-y-0">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0 mt-0.5">
              <AlertCircle className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base sm:text-lg font-bold text-white leading-tight">
                {modalTitle}
              </DialogTitle>
              <p className="text-xs text-white/90 mt-1 leading-snug">{modalDescription}</p>
            </div>
          </div>
        </DialogHeader>

        <div className="p-4 sm:p-5">
          <div className="relative mb-3.5">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search date (e.g. Nov, 25)..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-9 pl-9 pr-8 text-xs sm:text-sm rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 focus-visible:border-rose-500 focus-visible:ring-rose-500 dark:focus-visible:border-rose-600 dark:focus-visible:ring-rose-600"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-[320px] overflow-y-auto pr-1 custom-scrollbar">
            {filteredDates.length === 0 ? (
              <div className="py-10 flex flex-col items-center justify-center text-center">
                <FileText className="w-10 h-10 text-slate-200 dark:text-slate-700 mb-2.5" />
                <p className="text-xs sm:text-sm font-semibold text-foreground dark:text-foreground">{emptyMessage}</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {filteredDates.map((dateStr) => (
                  <div
                    key={dateStr}
                    className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-rose-100 dark:border-rose-900/40 bg-rose-50/40 dark:bg-rose-950/20 hover:border-rose-300 dark:hover:border-rose-800 transition-colors text-center"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap tabular-nums">
                      {formatShortDisplayDate(dateStr)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Types
interface EmployeeAnalyticsViewProps {
  userId: string;
  userName: string;
  month: string;
  year: string;
  myLogs: any[];
  leaveRequests: any[];
  createdAt?: string;
  loading?: boolean;
}

const COLORS = ['#16A34A', '#3b82f6', '#EAB308', '#DC2626', '#8b5cf6'];

const getLocalDateString = (dVal: any) => {
  if (!dVal) return "";
  if (typeof dVal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dVal.trim())) {
    return dVal.trim();
  }
  const timeMs = new Date(dVal).getTime();
  if (isNaN(timeMs)) return "";
  const d = new Date(timeMs + 8 * 60 * 60 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export default function EmployeeAnalyticsView({ userId, userName, month, year, myLogs: rawMyLogs, leaveRequests: propLeaveRequests, createdAt: propCreatedAt, loading = false }: EmployeeAnalyticsViewProps) {
  const [loadingAux, setLoadingAux] = useState(true);
  const [rankData, setRankData] = useState<{ rank: number | null, total: number, score: number }>({ rank: null, total: 0, score: 0 });
  const [lastMonthLogs, setLastMonthLogs] = useState<any[]>([]);
  const [profile, setProfile] = useState<any>(() => {
    try {
      const s = JSON.parse(sessionStorage.getItem("user") || "null");
      if (s && (String(s.user_id) === String(userId) || String(s.id) === String(userId))) {
        return s;
      }
    } catch {}
    return null;
  });
  const [rlStats, setRlStats] = useState<{available: number, earned: number, used: number, latest: string|null}>({available: 0, earned: 0, used: 0, latest: null});

  const [companyLeaves, setCompanyLeaves] = useState<any[]>([]);
  const [outstations, setOutstations] = useState<any[]>([]);
  const leaveRequests = Array.isArray(propLeaveRequests) ? propLeaveRequests : [];
  const [replacementLeaves, setReplacementLeaves] = useState<any[]>([]);
  const [temporaryAssignments, setTemporaryAssignments] = useState<any[]>([]);
  const [isChartMaximized, setIsChartMaximized] = useState(false);

  // Filter out any logs that were recorded on a Company Leave date
  const myLogs = useMemo(() => {
    const logsArr = Array.isArray(rawMyLogs) ? rawMyLogs : [];
    return logsArr.filter(log => {
      if (!log.clock_in) return true;
      const dateStr = getLocalDateString(log.clock_in);
      const isCompanyLeave = companyLeaves.some((cl: any) => {
        const startStr = getLocalDateString(cl.start_date);
        const endStr = getLocalDateString(cl.end_date);
        if (dateStr >= startStr && dateStr <= endStr) {
          if (cl.applies_to === 'all') return true;
          if (cl.applies_to === 'branch' && cl.branch_id) {
            return cl.branch_id.split(',').map((s: string) => s.trim()).includes(profile?.branch);
          }
          if (cl.applies_to === 'department' && cl.department_id) {
            const depts = cl.department_id.split(',').map((s: string) => s.trim());
            const normEmpDept = (profile?.department || '').toLowerCase().replace(/\bdepartment\b/g, '').trim();
            return depts.some((d: string) => {
              const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
              return normEmpDept === normClDept || profile?.department === d;
            });
          }
        }
        return false;
      });
      return !isCompanyLeave;
    });
  }, [rawMyLogs, companyLeaves, profile]);

  const processedLastMonthLogs = useMemo(() => {
    return lastMonthLogs.filter(log => {
      if (!log.clock_in) return true;
      const dateStr = getLocalDateString(log.clock_in);
      const isCompanyLeave = companyLeaves.some((cl: any) => {
        const startStr = getLocalDateString(cl.start_date);
        const endStr = getLocalDateString(cl.end_date);
        if (dateStr >= startStr && dateStr <= endStr) {
          if (cl.applies_to === 'all') return true;
          if (cl.applies_to === 'branch' && cl.branch_id) {
            return cl.branch_id.split(',').map((s: string) => s.trim()).includes(profile?.branch);
          }
          if (cl.applies_to === 'department' && cl.department_id) {
            const depts = cl.department_id.split(',').map((s: string) => s.trim());
            const normEmpDept = (profile?.department || '').toLowerCase().replace(/\bdepartment\b/g, '').trim();
            return depts.some((d: string) => {
              const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
              return normEmpDept === normClDept || profile?.department === d;
            });
          }
        }
        return false;
      });
      return !isCompanyLeave;
    });
  }, [lastMonthLogs, companyLeaves, profile]);

  useEffect(() => {
    if (!userId) {
      setLoadingAux(false);
      return;
    }
    setLoadingAux(true);
    const p1 = fetch(`${API_BASE_URL}/api/replacement-leave-stats?user_id=${userId}`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.stats) {
          setRlStats({
            available: Number(data.stats.available) || 0,
            earned: Number(data.stats.earned) || 0,
            used: Number(data.stats.used) || 0,
            latest: data.stats.latestEarned || null
          });
        } else if (data.success) {
          setRlStats({
            available: Number(data.available_credits || data.available) || 0,
            earned: Number(data.total_earned || data.earned) || 0,
            used: Number(data.total_used || data.used) || 0,
            latest: data.latest_earned || data.latestEarned || null
          });
        }
      })
      .catch(console.error);

    const activeCompId = getActiveCompanyId() || "1";
    const p2 = fetch(`${API_BASE_URL}/api/user-details/${encodeURIComponent(userId)}?company_id=${encodeURIComponent(activeCompId)}`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.profile) {
          setProfile(data.profile);
        } else {
          fetch(`${API_BASE_URL}/api/employees`)
            .then(r => r.json())
            .then(empData => {
              if (empData.success && Array.isArray(empData.employees)) {
                const found = empData.employees.find((e: any) => String(e.user_id) === String(userId) || String(e.id) === String(userId));
                if (found) setProfile((prev: any) => ({ ...prev, ...found }));
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        fetch(`${API_BASE_URL}/api/employees`)
          .then(r => r.json())
          .then(empData => {
            if (empData.success && Array.isArray(empData.employees)) {
              const found = empData.employees.find((e: any) => String(e.user_id) === String(userId) || String(e.id) === String(userId));
              if (found) setProfile((prev: any) => ({ ...prev, ...found }));
            }
          })
          .catch(() => {});
      });

    const p3 = fetch(`${API_BASE_URL}/api/employees/${userId}/replacement-leaves`)
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setReplacementLeaves(data.replacementLeaves || []);
        }
      })
      .catch(console.error);
    const p4 = fetch(`${API_BASE_URL}/api/company-leaves`)
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setCompanyLeaves(data.leaves || []);
        }
      })
      .catch(console.error);

    const p5 = fetch(`${API_BASE_URL}/api/outstation?role=employee&user_id=${userId}`)
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setOutstations(data.assignments || []);
        }
      })
      .catch(console.error);

    const p6 = fetch(`${API_BASE_URL}/api/work-assignments-all`)
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          const userAssignments = (Array.isArray(data.assignments) ? data.assignments : []).filter((a: any) => String(a.user_id) === String(userId));
          setTemporaryAssignments(userAssignments);
        }
      })
      .catch(console.error);

    Promise.allSettled([p1, p2, p3, p4, p5, p6]).finally(() => {
      setLoadingAux(false);
    });
  }, [userId]);

  useEffect(() => {
    fetch(`${API_BASE_URL}/api/reports/employee-rank?userId=${userId}&month=${month}&year=${year}`)
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setRankData({ rank: data.rank, total: data.total, score: data.score });
        }
      })
      .catch(console.error);
      
    // Fetch last month/year's logs for Attendance Rate comparison
    let prevM = "";
    let prevY = "";
    if (month === "all") {
      prevM = "all";
      prevY = String(parseInt(year) - 1);
    } else {
      const prevMonthDate = new Date(parseInt(year), parseInt(month) - 2, 1);
      prevM = String(prevMonthDate.getMonth() + 1).padStart(2, '0');
      prevY = String(prevMonthDate.getFullYear());
    }
    
    fetch(`${API_BASE_URL}/api/attendance/history?userId=${userId}&month=${prevM}&year=${prevY}`)
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setLastMonthLogs(data.history || []);
        }
      })
      .catch(console.error);
  }, [userId, month, year]);

  // Existing Calculations
  const approvedLeaves = leaveRequests.filter(l => String(l.status || "").toUpperCase() === "APPROVED");
  
  const annualLeavesArr = approvedLeaves.filter(l => {
    const type = String(l.leave_type || "").toUpperCase();
    return type === 'CUTI TAHUNAN' || type === 'ANNUAL LEAVE' || type === 'ANNUAL/EMERGENCY LEAVE' || type === 'ANNUAL & EMERGENCY LEAVE';
  }).filter(l => getLocalDateString(l.start_date)?.startsWith(year));
  const annualLeavesUsed = roundLeaveDays(annualLeavesArr.reduce((acc, curr) => acc + Number(curr.days || 0), 0));
  const annualApps = annualLeavesArr.length;

  const sickLeavesArr = approvedLeaves.filter(l => {
    const type = String(l.leave_type || "").toUpperCase();
    return type === 'CUTI SAKIT' || type === 'SICK LEAVE';
  }).filter(l => getLocalDateString(l.start_date)?.startsWith(year));
  const sickLeavesUsed = roundLeaveDays(sickLeavesArr.reduce((acc, curr) => acc + Number(curr.days || 0), 0));
  const sickApps = sickLeavesArr.length;

  const emergencyLeavesArr = approvedLeaves.filter(l => {
    const type = String(l.leave_type || "").toUpperCase();
    return type === 'KECEMASAN' || type === 'EMERGENCY' || type === 'EMERGENCY LEAVE';
  }).filter(l => getLocalDateString(l.start_date)?.startsWith(year));
  const emergencyLeavesUsed = roundLeaveDays(emergencyLeavesArr.reduce((acc, curr) => acc + Number(curr.days || 0), 0));
  const emergencyApps = emergencyLeavesArr.length;

  const replacementLeavesArr = approvedLeaves.filter(l => {
    const type = String(l.leave_type || "").toUpperCase();
    return type === 'REPLACEMENT LEAVE' || type === 'CUTI GANTI';
  }).filter(l => (l.start_date ? getLocalDateString(l.start_date) : '')?.startsWith(year));
  const replacementLeavesUsed = roundLeaveDays(replacementLeavesArr.reduce((acc, curr) => acc + Number(curr.days || 0), 0));
  const replacementApps = replacementLeavesArr.length;

  const unpaidLeavesArr = approvedLeaves.filter(l => {
    const type = String(l.leave_type || "").toUpperCase();
    return type === 'UNPAID LEAVE' || type === 'CUTI TANPA GAJI';
  }).filter(l => (l.start_date ? getLocalDateString(l.start_date) : '')?.startsWith(year));
  const unpaidLeavesUsed = roundLeaveDays(unpaidLeavesArr.reduce((acc, curr) => acc + Number(curr.days || 0), 0));
  const unpaidApps = unpaidLeavesArr.length;
  
  const sickEntitlement = Number(profile?.medical_leave_entitlement ?? 14);
  const sickAdjustment = Number(profile?.medical_adj ?? 0);
  const totalSick = roundLeaveDays(Math.max(sickEntitlement + sickAdjustment, 0));
  const sickRemaining = roundLeaveDays(Math.max(0, totalSick - sickLeavesUsed));

  const replacementAdj = Number(profile?.replacement_adj ?? 0);
  const replacementRemaining = roundLeaveDays(Math.max(0, replacementAdj - replacementLeavesUsed));

  const totalLeavesUsed = roundLeaveDays(annualLeavesUsed + sickLeavesUsed + emergencyLeavesUsed);
  // Strictly deduct Approved Annual/Emergency Leave only (matching Leave Overview & Dashboard)
  const quotaLeavesUsed = roundLeaveDays(annualLeavesUsed + emergencyLeavesUsed);

  const baseEntitlement = Number(profile?.annual_leave_entitlement ?? 14);
  const totalAdjustment = Number(profile?.annual_adj ?? profile?.total_adjustment ?? 0);
  const totalEntitlement = roundLeaveDays(Math.max(baseEntitlement + totalAdjustment, 0));
  const leaveBalanceRemaining = roundLeaveDays(Math.max(totalEntitlement - quotaLeavesUsed, 0));

  // Group myLogs by date and keep only the first clock-in per date
  const dailyUniqueLogs = useMemo(() => {
    const map = new Map<string, any>();
    const sorted = [...myLogs].sort((a, b) => new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime());
    sorted.forEach(log => {
      if (!log.clock_in) return;
      const dStr = log.date || getLocalDateString(log.clock_in);
      if (!map.has(dStr)) {
        map.set(dStr, { ...log, date: dStr });
      } else {
        const existing = map.get(dStr);
        // Preserve latest clock_out if available
        if (!existing.clock_out && log.clock_out) {
          existing.clock_out = log.clock_out;
        }
        if ((!existing.duration || existing.duration === "--h --m") && log.duration && log.duration !== "--h --m") {
          existing.duration = log.duration;
        }
      }
    });
    return Array.from(map.values()).sort((a, b) => new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime());
  }, [myLogs]);

  // Streak - based on distinct attendance days using first clock-in
  let streak = 0;
  let cur = 0;
  for (const log of [...dailyUniqueLogs].reverse()) {
    const isLate = log.is_late === 1 || log.is_late === true || log.status === "LATE" || log.status === "Late" || log.status === "Present (Late)";
    if (!isLate && (log.status === "Present" || log.status === "Present (On Time)")) {
      cur++;
    } else {
      if (streak === 0) streak = cur;
      cur = 0;
    }
  }
  if (streak === 0) streak = cur;

  // Calculate average work hours
  const parseDurationToHours = (durationStr: string) => {
    if (!durationStr || durationStr === "--h --m") return 0;
    const match = durationStr.match(/(\d+)h\s*(\d+)m/);
    if (match) {
      const hours = parseInt(match[1]);
      const minutes = parseInt(match[2]);
      return hours + (minutes / 60);
    }
    return 0;
  };

  const logsWithDuration = myLogs.filter(l => l.duration && l.duration !== "--h --m");
  const totalHours = logsWithDuration.reduce((acc, curr) => acc + parseDurationToHours(curr.duration), 0);
  const avgWorkHours = logsWithDuration.length > 0 ? (totalHours / logsWithDuration.length) : 0;

  const lastMonthLogsWithDuration = processedLastMonthLogs.filter(l => l.duration && l.duration !== "--h --m");
  const lastMonthTotalHours = lastMonthLogsWithDuration.reduce((acc, curr) => acc + parseDurationToHours(curr.duration), 0);
  const lastMonthAvgWorkHours = lastMonthLogsWithDuration.length > 0 ? (lastMonthTotalHours / lastMonthLogsWithDuration.length) : 0;

  const workHoursTrend = useMemo(() => {
    const diff = avgWorkHours - lastMonthAvgWorkHours;
    return {
      diff: parseFloat(diff.toFixed(1)),
      hasPrevData: lastMonthLogsWithDuration.length > 0
    };
  }, [avgWorkHours, lastMonthAvgWorkHours, lastMonthLogsWithDuration.length]);

  // Monthly summary — count DISTINCT days where the employee is marked Present or LATE
  // Backend now returns status="Outstation" for outstation days, so they won't appear here
  const presentDaysLogs = dailyUniqueLogs.filter(l => 
    l.status === 'Present' || l.status === 'LATE' || l.status === 'Late' || l.status === 'Present (On Time)' || l.status === 'Present (Late)'
  );
  const presentDays = presentDaysLogs.length;
  // Use strictly the first clock-in of each day to count late arrivals
  const lateArrivals = presentDaysLogs.filter(l => l.is_late === 1 || l.is_late === true || l.status === 'LATE' || l.status === 'Late' || l.status === 'Present (Late)').length;
  
  let daysInMonth = 0;
  let absentDays = 0;
  const absentDatesRaw: string[] = [];
  let leaveDaysCount = 0;
  let totalWorkingDaysPassed = 0;
  let companyLeaveDaysCount = 0;
  let outstationDaysCount = 0;
  
  // Also collect data for Calendar Heatmap
  const heatmapData: Record<number, 'Present (On Time)' | 'Present (Late)' | 'Absent' | 'On Leave' | 'Company Leave' | 'Outstation'> = {};

  if (month === "all") {
    const targetYear = parseInt(year);
    const currentYear = new Date().getFullYear();
    const currentMonth = new Date().getMonth() + 1;
    const maxMonth = (targetYear === currentYear) ? currentMonth : 12;

    for (let m = 1; m <= maxMonth; m++) {
      const daysInThisMonth = new Date(targetYear, m, 0).getDate();
      daysInMonth += daysInThisMonth;

      for (let d = 1; d <= daysInThisMonth; d++) {
        const date = new Date(targetYear, m - 1, d);
        const dayOfWeek = date.getDay();
        const isPastOrToday = date <= new Date();
        const dateStr = `${targetYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        let isBeforeCreation = false;
        const staffCreatedAt = propCreatedAt || profile?.created_at;
        if (staffCreatedAt) {
          const joinDateStr = getLocalDateString(staffCreatedAt);
          if (joinDateStr && dateStr < joinDateStr) {
            isBeforeCreation = true;
          }
        }

        // Friday & Saturday are off days for the first week (days 1-7), Friday only for remaining weeks
        const zone = profile?.operating_zone || (profile?.branch === 'HQ' ? 'ZONE_A' : 'ZONE_B');
        const isWeekendDay = zone === 'ZONE_A' ? (dayOfWeek === 0 || dayOfWeek === 6) : ((dayOfWeek === 5) || (dayOfWeek === 6 && d <= 7));

        if (isBeforeCreation) {
          // Skip completely, do not count as working days or absences before date created
        } else if (!isWeekendDay) {
          let hasCompanyLeave = false;
          if (profile) {
            hasCompanyLeave = companyLeaves.some((cl: any) => {
              const startStr = getLocalDateString(cl.start_date);
              const endStr = getLocalDateString(cl.end_date);
              if (dateStr >= startStr && dateStr <= endStr) {
                if (cl.applies_to === 'all') return true;
                if (cl.applies_to === 'branch' && cl.branch_id) {
                  return cl.branch_id.split(',').map((s: string) => s.trim()).includes(profile.branch);
                }
                if (cl.applies_to === 'department' && cl.department_id) {
                  const depts = cl.department_id.split(',').map((s: string) => s.trim());
                  const normEmpDept = (profile.department || '').toLowerCase().replace(/\bdepartment\b/g, '').trim();
                  return depts.some((d: string) => {
                    const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
                    return normEmpDept === normClDept || profile.department === d;
                  });
                }
              }
              return false;
            });
          }

          const logsOnDay = myLogs.filter(l => {
            if (!l.clock_in) return false;
            if (l.date) return l.date === dateStr;
            const clockDate = new Date(l.clock_in);
            const y = clockDate.getFullYear();
            const mo = String(clockDate.getMonth() + 1).padStart(2, '0');
            const day = String(clockDate.getDate()).padStart(2, '0');
            return `${y}-${mo}-${day}` === dateStr;
          });
          
          const hasLeave = approvedLeaves.some(l => {
            const startStr = getLocalDateString(l.start_date);
            const endStr = getLocalDateString(l.end_date);
            return dateStr >= startStr && dateStr <= endStr;
          });

          const hasOutstation = outstations.some(o => {
            const startStr = getLocalDateString(o.start_date);
            const endStr = getLocalDateString(o.end_date);
            return dateStr >= startStr && dateStr <= endStr && o.status !== 'Cancelled';
          });

          if (isBeforeCreation) { /* skip */ } else if (hasLeave) {
            leaveDaysCount++;
          } else if (hasCompanyLeave) {
            companyLeaveDaysCount++;
            // Exclude from working days count
          } else if (hasOutstation) {
            if (isPastOrToday) totalWorkingDaysPassed++;
            outstationDaysCount++;
          } else if (logsOnDay.length > 0) {
            if (isPastOrToday) totalWorkingDaysPassed++;
            // Present
          } else if (isPastOrToday) {
            totalWorkingDaysPassed++;
            absentDays++;
            absentDatesRaw.push(dateStr);
          }
        }
      }
    }
  } else {
    daysInMonth = new Date(parseInt(year), parseInt(month), 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(parseInt(year), parseInt(month) - 1, d);
      const dayOfWeek = date.getDay();
      // For past months: ALL days are past. For current month: only today/before is past.
      const today = new Date();
      today.setHours(23, 59, 59, 999);
      const selectedMonthInt = parseInt(month);
      const selectedYearInt = parseInt(year);
      const currentMonthInt = today.getMonth() + 1;
      const currentYearInt = today.getFullYear();
      const isPastOrToday = (selectedYearInt < currentYearInt) ||
        (selectedYearInt === currentYearInt && selectedMonthInt < currentMonthInt) ||
        (selectedYearInt === currentYearInt && selectedMonthInt === currentMonthInt && date <= today);
      
      const zone = profile?.operating_zone || (profile?.branch === 'HQ' ? 'ZONE_B' : 'ZONE_A');
      // Zone A (e.g. Kelantan/Terengganu): Friday (5) and First Saturday (6 && d <= 7)
      // Zone B (e.g. HQ/KL): Sunday (0) and First Saturday (6 && d <= 7)
      const isWeekendDay = zone === 'ZONE_A' 
        ? (dayOfWeek === 5 || (dayOfWeek === 6 && d <= 7)) 
        : (dayOfWeek === 0 || (dayOfWeek === 6 && d <= 7));

      const dateStr = `${year}-${month.padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      let isBeforeCreation = false;
      const staffCreatedAt = propCreatedAt || profile?.created_at;
      if (staffCreatedAt) {
        const joinDateStr = getLocalDateString(staffCreatedAt);
        if (joinDateStr && dateStr < joinDateStr) {
          isBeforeCreation = true;
        }
      }
      
      if (isBeforeCreation) {
        heatmapData[d] = 'N/A';
      } else if (!isWeekendDay) { // Working day on or after creation
        let hasCompanyLeave = false;
        if (profile) {
          hasCompanyLeave = companyLeaves.some((cl: any) => {
            const startStr = getLocalDateString(cl.start_date);
            const endStr = getLocalDateString(cl.end_date);
            if (dateStr >= startStr && dateStr <= endStr) {
              if (cl.applies_to === 'all') return true;
              if (cl.applies_to === 'branch' && cl.branch_id) {
                return cl.branch_id.split(',').map((s: string) => s.trim()).includes(profile.branch);
              }
              if (cl.applies_to === 'department' && cl.department_id) {
                const depts = cl.department_id.split(',').map((s: string) => s.trim());
                const normEmpDept = (profile.department || '').toLowerCase().replace(/\bdepartment\b/g, '').trim();
                return depts.some((d: string) => {
                  const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
                  return normEmpDept === normClDept || profile.department === d;
                });
              }
            }
            return false;
          });
        }

        const logsOnDay = myLogs.filter(l => {
          if (!l.clock_in) return false;
          // Use the date string directly if available, otherwise derive from clock_in
          if (l.date) return l.date === dateStr;
          const clockDate = new Date(l.clock_in);
          const y = clockDate.getFullYear();
          const m = String(clockDate.getMonth() + 1).padStart(2, '0');
          const day = String(clockDate.getDate()).padStart(2, '0');
          return `${y}-${m}-${day}` === dateStr;
        });
        const hasLeave = approvedLeaves.some(l => {
          const startStr = getLocalDateString(l.start_date);
          const endStr = getLocalDateString(l.end_date);
          return dateStr >= startStr && dateStr <= endStr;
        });

        const hasOutstation = outstations.some(o => {
          const startStr = getLocalDateString(o.start_date);
          const endStr = getLocalDateString(o.end_date);
          return dateStr >= startStr && dateStr <= endStr && o.status !== 'Cancelled';
        });

        if (hasLeave) {
          leaveDaysCount++;
          heatmapData[d] = 'On Leave';
        } else if (hasCompanyLeave) {
          companyLeaveDaysCount++;
          heatmapData[d] = 'Company Leave';
        } else if (hasOutstation) {
          if (isPastOrToday) totalWorkingDaysPassed++;
          outstationDaysCount++;
          heatmapData[d] = 'Outstation';
        } else if (logsOnDay.length > 0) {
          if (isPastOrToday) totalWorkingDaysPassed++;
          // Sort by clock_in ascending to strictly evaluate earliest clock-in
          const sortedOnDay = [...logsOnDay].sort((a, b) => new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime());
          const att = sortedOnDay[0];
          const isLateLog = att.is_late === 1 || att.is_late === true || att.status === "LATE" || att.status === "Late" || att.status === "Present (Late)";
          if (isLateLog) {
            heatmapData[d] = 'Present (Late)';
          } else {
            heatmapData[d] = 'Present (On Time)';
          }
        } else if (isPastOrToday) {
          totalWorkingDaysPassed++;
          absentDays++;
          absentDatesRaw.push(dateStr);
          heatmapData[d] = 'Absent';
        }
      }
    }
  }

  // Personal Missing Punch & Total Absent dates filtered by selected Month & Year
  const absentDates = [...absentDatesRaw].sort((a, b) => b.localeCompare(a));
  const missingPunchDates = (() => {
    const todayKlStr = getLocalDateString(new Date());
    const targetPrefix = month === "all" ? `${year}-` : `${year}-${month.padStart(2, "0")}-`;
    const logsByDate = new Map<string, any[]>();
    myLogs.forEach((l) => {
      if (!l?.clock_in) return;
      const dStr = l.date || getLocalDateString(l.clock_in);
      if (!dStr || !dStr.startsWith(targetPrefix) || dStr >= todayKlStr) return;
      if (!logsByDate.has(dStr)) logsByDate.set(dStr, []);
      logsByDate.get(dStr)!.push(l);
    });

    const dates: string[] = [];
    logsByDate.forEach((dayLogs, dStr) => {
      const hasLeave = approvedLeaves.some((l) => {
        const s = getLocalDateString(l.start_date);
        const e = getLocalDateString(l.end_date);
        return dStr >= s && dStr <= e;
      });
      if (hasLeave) return;

      const hasOutstation = outstations.some((o) => {
        const s = getLocalDateString(o.start_date);
        const e = getLocalDateString(o.end_date);
        return dStr >= s && dStr <= e && o.status !== "Cancelled";
      });
      if (hasOutstation) return;

      const sorted = [...dayLogs].sort((a, b) => new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime());
      const finalLog = sorted[sorted.length - 1];
      const st = String(finalLog?.status || "").toUpperCase();
      if (
        st.includes("LEAVE") ||
        st.includes("ABSENT") ||
        st.includes("REJECTED") ||
        st.includes("EXPIRED") ||
        st.includes("PENDING") ||
        st.includes("OUTSTATION") ||
        st.includes("HOLIDAY") ||
        st.includes("WEEKEND")
      ) {
        return;
      }

      const hasClockOut =
        Boolean(finalLog?.clock_out) ||
        (Boolean(finalLog?.time_out) && finalLog.time_out !== "--" && finalLog.time_out !== "N/A");
      if (!hasClockOut) {
        dates.push(dStr);
      }
    });
    return dates.sort((a, b) => b.localeCompare(a));
  })();

  // Attendance Rate calculation (excludes weekend clock-ins from masking absences)
  const calcRate = (workingDays: number, absent: number) => {
    if (workingDays === 0) return 0;
    return Math.max(0, Math.min(100, Math.round(((workingDays - absent) / workingDays) * 100)));
  };
  
  const attendanceRate = calcRate(totalWorkingDaysPassed, absentDays);
  
  // Last month/year rate
  let prevWorkingDaysPassed = 0;
  if (month === "all") {
    const prevYearInt = parseInt(year) - 1;
    for (let m = 1; m <= 12; m++) {
      const prevDaysInMonth = new Date(prevYearInt, m, 0).getDate();
      for (let d = 1; d <= prevDaysInMonth; d++) {
         const date = new Date(prevYearInt, m - 1, d);
         const dayOfWeek = date.getDay();
         const zone = profile?.operating_zone || (profile?.branch === 'HQ' ? 'ZONE_B' : 'ZONE_A');
         const isWeekendDay = zone === 'ZONE_A' 
           ? (dayOfWeek === 5 || (dayOfWeek === 6 && d <= 7)) 
           : (dayOfWeek === 0 || (dayOfWeek === 6 && d <= 7));
         if (!isWeekendDay) prevWorkingDaysPassed++;
      }
    }
  } else {
    const prevMonthDate = new Date(parseInt(year), parseInt(month) - 2, 1);
    const prevDaysInMonth = new Date(prevMonthDate.getFullYear(), prevMonthDate.getMonth() + 1, 0).getDate();
    for (let d = 1; d <= prevDaysInMonth; d++) {
       const date = new Date(prevMonthDate.getFullYear(), prevMonthDate.getMonth(), d);
       const dayOfWeek = date.getDay();
        const zone = profile?.operating_zone || (profile?.branch === 'HQ' ? 'ZONE_B' : 'ZONE_A');
        const isWeekendDay = zone === 'ZONE_A' 
          ? (dayOfWeek === 5 || (dayOfWeek === 6 && d <= 7)) 
          : (dayOfWeek === 0 || (dayOfWeek === 6 && d <= 7));
        if (date <= new Date() && !isWeekendDay) prevWorkingDaysPassed++;
    }
  }
  const prevPresentLogs = processedLastMonthLogs.filter(l => l.clock_in != null && (l.status === 'Present' || l.status === 'LATE' || l.status === 'Late' || l.status === 'Present (On Time)' || l.status === 'Present (Late)'));
  // We need to calculate prevAbsentDays based on prevWorkingDaysPassed and prevPresentLogs (rough approximation for last month)
  // To be accurate, we'd need to run the full heatmap loop for last month. As a quick approximation:
  const prevAbsentDays = Math.max(0, prevWorkingDaysPassed - prevPresentLogs.length);
  const prevAttendanceRate = calcRate(prevWorkingDaysPassed, prevAbsentDays);
  
  const rateDiff = attendanceRate - prevAttendanceRate;

  // Leave Utilization
  const selectedMonthIndex = month === "all" ? 0 : parseInt(month) - 1;
  const monthNameFull = month === "all" ? "ALL MONTHS" : new Date(parseInt(year), selectedMonthIndex).toLocaleString('default', { month: 'long' }).toUpperCase();
  const mLeaves = approvedLeaves.filter(l => {
    const startStr = getLocalDateString(l.start_date);
    if (!startStr) return false;
    const [y, m] = startStr.split("-");
    if (month === "all") {
      return parseInt(y) === parseInt(year);
    }
    return parseInt(y) === parseInt(year) && parseInt(m) === (selectedMonthIndex + 1);
  });
  const monthAnn = mLeaves.filter(l => {
    const type = String(l.leave_type || "").toUpperCase();
    return type === 'CUTI TAHUNAN' || type === 'ANNUAL LEAVE' || type === 'ANNUAL/EMERGENCY LEAVE' || type === 'ANNUAL & EMERGENCY LEAVE';
  }).length;
  const monthSck = mLeaves.filter(l => {
    const type = String(l.leave_type || "").toUpperCase();
    return type === 'CUTI SAKIT' || type === 'SICK LEAVE';
  }).length;
  const monthEmg = mLeaves.filter(l => {
    const type = String(l.leave_type || "").toUpperCase();
    return type === 'KECEMASAN' || type === 'EMERGENCY';
  }).length;
  const monthRep = mLeaves.filter(l => {
    const type = String(l.leave_type || "").toUpperCase();
    return type === 'REPLACEMENT LEAVE' || type === 'CUTI GANTI';
  }).length;
  const monthUnp = mLeaves.filter(l => {
    const type = String(l.leave_type || "").toUpperCase();
    return type === 'UNPAID LEAVE' || type === 'CUTI TANPA GAJI';
  }).length;
  
  const monthPieData = [
    { name: 'Annual Leave', value: monthAnn, color: "#16A34A" },
    { name: 'Sick Leave', value: monthSck, color: "#EAB308" },
    { name: 'Emergency Leave', value: monthEmg, color: "#DC2626" },
    { name: 'Replacement Leave', value: monthRep, color: "#942392" },
    { name: 'Unpaid Leave', value: monthUnp, color: "#94A3B8" },
  ].filter(d => d.value > 0);

  let topLeave = { name: "None", value: 0 };
  if (monthPieData.length > 0) {
    topLeave = monthPieData.reduce((prev, current) => (prev.value > current.value) ? prev : current);
  }

  const monthOutstationsCount = outstations.filter(o => {
    if (month === "all") return true;
    const d = new Date(o.start_date);
    return (d.getMonth() + 1) === parseInt(month) && d.getFullYear() === parseInt(year);
  }).length;

  // Clock in analysis (New logic)
  let totalTimeMs = 0;
  let earliest = "23:59:59";
  let latest = "00:00:00";
  const timeBuckets: Record<string, any> = Object.create(null);
  
  // For Line Chart
  const trendData: any[] = [];
  
  let validClockIns = 0;

  dailyUniqueLogs.forEach(l => {
    if (l.clock_in) {
       const origTime = new Date(l.clock_in);
       if (isNaN(origTime.getTime())) return;
       
       validClockIns++;
       const klTime = new Date(origTime.getTime() + 8 * 60 * 60 * 1000);
       const timeMs = klTime.getTime() % (24 * 60 * 60 * 1000);
       totalTimeMs += timeMs;
       
       const timeStr = klTime.toISOString().split("T")[1];
       if (timeStr < earliest) earliest = timeStr;
       if (timeStr > latest) latest = timeStr;
       
       // Round to nearest 15 mins for mode calculation
       let hr = klTime.getUTCHours();
       let min = klTime.getUTCMinutes();
       min = Math.round(min / 15) * 15;
       if (min === 60) {
         hr += 1;
         min = 0;
       }
       const bucket = `${String(hr).padStart(2,'0')}:${String(min).padStart(2,'0')}`;
       timeBuckets[bucket] = (timeBuckets[bucket] || 0) + 1;
       
       const logMonthStr = klTime.toLocaleString('default', { month: 'short' });
       let clockOutValue = null;
       if (l.clock_out) {
         const outTime = new Date(l.clock_out);
         if (!isNaN(outTime.getTime())) {
           const klOut = new Date(outTime.getTime() + 8 * 60 * 60 * 1000);
           clockOutValue = klOut.getUTCHours() + (klOut.getUTCMinutes() / 60);
         }
       }
       
       trendData.push({
         day: klTime.getUTCDate(), // day of month
         timestamp: klTime.getTime(),
         dayStr: month === "all" ? `${klTime.getUTCDate()} ${logMonthStr}` : `${klTime.getUTCDate()} ${monthNameFull.slice(0,3)}`,
         timeValue: klTime.getUTCHours() + (klTime.getUTCMinutes() / 60), // decimal hours for charting
         clockOutValue: clockOutValue
       });
    }
  });
  
  // Sort trendData
  if (month === "all") {
    trendData.sort((a, b) => a.timestamp - b.timestamp);
  } else {
    trendData.sort((a, b) => a.day - b.day);
  }

  const formatTime = (tStr: string) => {
    if (!tStr || tStr === "23:59:59" || tStr === "00:00:00") return "--:--";
    const [h, m] = tStr.split(":");
    let hr = parseInt(h);
    const ampm = hr >= 12 ? "PM" : "AM";
    hr = hr % 12 || 12;
    return `${hr.toString().padStart(2, '0')}:${m} ${ampm}`;
  };

  let avgFmt = "--:-- AM";
  let avgDecimal = 0;
  if (validClockIns > 0) {
    const avgMs = totalTimeMs / validClockIns;
    const hr = Math.floor(avgMs / (60 * 60 * 1000));
    const min = Math.floor((avgMs % (60 * 60 * 1000)) / (60 * 1000));
    avgFmt = formatTime(`${String(hr).padStart(2,'0')}:${String(min).padStart(2,'0')}:00`);
    avgDecimal = hr + (min / 60);
  }
  
  let mostCommonBucket = "";
  let maxCount = 0;
  Object.entries(timeBuckets).forEach(([bucket, count]) => {
    if (count > maxCount || (count === maxCount && bucket < mostCommonBucket)) {
      maxCount = count;
      mostCommonBucket = bucket;
    }
  });
  const mostCommonTime = mostCommonBucket ? formatTime(mostCommonBucket + ":00") : "--:-- AM";
  const onTimePercentage = presentDays > 0 ? Math.round(((presentDays - lateArrivals) / presentDays) * 100) : 0;

  // Format YAxis ticks for Trend Chart
  const formatYAxis = (decimalHour: number) => {
    const hr = Math.floor(decimalHour);
    const min = Math.round((decimalHour - hr) * 60);
    const ampm = hr >= 12 ? 'PM' : 'AM';
    const displayHr = hr % 12 || 12;
    return `${displayHr}:${String(min).padStart(2, '0')} ${ampm}`;
  };

  // ----------------------------------------
  // Performance Score Breakdown Calculation
  // ----------------------------------------
  // Attendance Rate: out of 40
  const scoreAttendance = Math.round((attendanceRate / 100) * 40);
  // Punctuality: out of 30
  const scorePunctuality = Math.round((onTimePercentage / 100) * 30);
  // Absence Record: out of 20 (deduct 5 for each absent day)
  const scoreAbsence = Math.max(0, 20 - (absentDays * 5));
  // Leave Compliance: out of 10 (0 if > 14 days, otherwise 10)
  const scoreLeave = totalLeavesUsed <= 14 ? 10 : 0;
  
  const overallScore = scoreAttendance + scorePunctuality + scoreAbsence + scoreLeave;

  // Heatmap Calendar Generator (Dynamic start based on zone)
  const zone = profile?.operating_zone || 'ZONE_B';
  const isZoneB = zone === 'ZONE_B';

  let calendarDays: any[] = [];
  let firstDay = 0;
  let offset = 0;
  let heatmapPrevDaysInMonth = 0;

  if (month !== "all") {
    firstDay = new Date(parseInt(year), parseInt(month) - 1, 1).getDay();
    offset = isZoneB ? (firstDay === 0 ? 6 : firstDay - 1) : firstDay; 
    heatmapPrevDaysInMonth = new Date(parseInt(year), parseInt(month) - 1, 0).getDate();
    
    // Add previous month faded days
    for(let i = offset - 1; i >= 0; i--) {
        calendarDays.push({ day: heatmapPrevDaysInMonth - i, isCurrent: false });
    }
    // Add current month days
    for(let i = 1; i <= daysInMonth; i++) {
        calendarDays.push({ day: i, isCurrent: true });
    }
    // Add next month faded days to complete the grid (up to 42 cells total)
    const remainingCells = 42 - calendarDays.length;
    for(let i = 1; i <= remainingCells; i++) {
        calendarDays.push({ day: i, isCurrent: false });
    }
  }

  // Today Clock-in
  let todayClockIn = "--:-- AM";
  const todayStr = getLocalDateString(new Date());
  const todayLog = myLogs.find(l => {
    if (l.date) return l.date === todayStr;
    if (l.clock_in) return getLocalDateString(l.clock_in) === todayStr;
    return false;
  });
  if (todayLog && todayLog.clock_in) {
    const d = new Date(todayLog.clock_in);
    if (!isNaN(d.getTime())) {
      const klTime = new Date(d.getTime() + 8 * 60 * 60 * 1000);
      const timeStr = klTime.toISOString().split("T")[1];
      todayClockIn = formatTime(timeStr);
    }
  }

  // Upcoming Events Logic
  const upcomingEvents = useMemo(() => {
    const events: any[] = [];
    const today = new Date();
    today.setHours(0,0,0,0);

    // Leaves
    approvedLeaves.forEach(l => {
      const start = new Date(l.start_date);
      if (start >= today) {
        events.push({ type: 'Leave', title: l.leave_type, date: start, label: 'Approved Leave', color: 'bg-blue-500' });
      }
    });
    // Outstations
    outstations.forEach(o => {
      if (o.status !== 'Cancelled') {
        const start = new Date(o.start_date);
        if (start >= today) {
          events.push({ type: 'Outstation', title: o.destination || 'Outstation', date: start, label: 'Approved', color: 'bg-pink-500' });
        }
      }
    });
    // Temporary Assignments
    temporaryAssignments.forEach(t => {
      if (t.status !== 'Cancelled') {
        const start = new Date(t.start_date);
        if (start >= today) {
          events.push({ type: 'Branch Transfer', title: `To ${t.branch_name}`, date: start, label: 'Temp Assignment', color: 'bg-[#a01497]' });
        }
      }
    });

    events.sort((a, b) => a.date.getTime() - b.date.getTime());
    return events.slice(0, 5); // top 5
  }, [approvedLeaves, outstations, temporaryAssignments]);

  const insights = useMemo(() => {
    const list: string[] = [];
    if (attendanceRate >= 95) list.push(`✅ Excellent attendance rate of ${attendanceRate}%.`);
    if (lateArrivals > 0) list.push(`⚠️ You have ${lateArrivals} late arrival${lateArrivals > 1 ? 's' : ''} this month.`);
    if (streak >= 10) list.push(`🎉 Perfect attendance streak of ${streak} days.`);
    if (leaveBalanceRemaining > 0) list.push(`📌 You have ${formatLeaveDays(leaveBalanceRemaining)} leave Days.`);
    
      try {
        const historyData = localStorage.getItem('leave_entitlement_history_v2');
        if (historyData) {
          const logs = JSON.parse(historyData);
          const userLogs = logs.filter((l: any) => l.employee_id === userId);
          const validActionTypes = ['Manual Adjustment', 'Additional Allocation', 'Additional', 'Deduction', 'Special', 'Special Leave', 'OT Conversion'];
          const recentAdj = userLogs
            .filter((l: any) => (validActionTypes.includes(l.action_type) || l.adjustment !== 0) && !['Initial Allocation', 'Carry Forward'].includes(l.action_type))
            .sort((a: any, b: any) => new Date(b.created_at || b.timestamp || b.date).getTime() - new Date(a.created_at || a.timestamp || a.date).getTime())[0];

          if (recentAdj && recentAdj.adjustment !== 0) {
            const absAdj = formatLeaveDays(Math.abs(recentAdj.adjustment));
            if (recentAdj.adjustment > 0) {
              list.push(`➕ HR added ${absAdj} Days of ${recentAdj.leave_type}. The current balance is now ${formatLeaveDays(recentAdj.new_balance)} Days.`);
            } else {
              list.push(`➖ HR deducted ${absAdj} Days of ${recentAdj.leave_type}. The current balance after deducted is now ${formatLeaveDays(recentAdj.new_balance)} Days.`);
            }
          }
        }
      } catch (e) {
        console.error(e);
      }
    if (monthOutstationsCount > 0) list.push(`🚗 You have ${monthOutstationsCount} outstation request${monthOutstationsCount > 1 ? 's' : ''}.`);
    if (list.length === 0) list.push("Keep up the good work!");
    return list;
  }, [attendanceRate, lateArrivals, streak, leaveBalanceRemaining, profile, monthOutstationsCount]);

  const isLoading = Boolean(loading || loadingAux);

  return (
    <div className="space-y-4 animate-in fade-in">
      <style>{KPI_INTERACTIVE_STYLES}</style>
      {/* ROW 1: Key Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {/* Attendance Rate */}
        <TiltKpiCard kpiRgb="148, 35, 146">
        <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-[0_6px_16px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_6px_16px_-2px_rgba(0,0,0,0.4)] bg-[#942392]/[0.03] dark:bg-[#942392]/[0.05] group relative overflow-hidden">
          <div className="absolute -right-4 -top-4 opacity-10 dark:opacity-20 transition-transform duration-500 ease-out group-hover:scale-115 group-hover:rotate-12 group-hover:-translate-y-1.5 pointer-events-none">
            <CalendarCheck2 className="w-28 h-28 text-[#942392]" />
          </div>
          <CardContent className="p-4 relative z-10 flex flex-col h-full">
            <div className="flex items-center gap-1.5 mb-2">
              <div className="w-2.5 h-2.5 rounded-full bg-[#942392] shadow-sm"></div>
              <span className="text-[11px] font-bold text-foreground capitalize">Attendance Rate</span>
            </div>
            <div className="flex items-baseline gap-2 mb-1 mt-1">
              {isLoading ? (
                <Skeleton className="h-8 w-20 my-0.5" />
              ) : (
                <span className="text-3xl font-black text-foreground">{attendanceRate}%</span>
              )}
            </div>
            <div className="h-4 mb-4">
              {isLoading ? (
                <Skeleton className="h-3.5 w-12" />
              ) : processedLastMonthLogs.length > 0 && rateDiff !== 0 ? (
                <div className="flex items-center gap-1">
                  {rateDiff > 0 ? <ArrowUpRight className="w-3 h-3 text-emerald-500" /> : <ArrowDownRight className="w-3 h-3 text-rose-500" />}
                  <span className={`text-[10px] font-bold ${rateDiff > 0 ? "text-emerald-500" : "text-rose-500"}`}>
                    {Math.abs(rateDiff)}%
                  </span>
                </div>
              ) : (
                <span className="text-[10px] text-foreground">--</span>
              )}
            </div>
            <div className="mt-auto pt-3 border-t border-border/40">
              {isLoading ? (
                <Skeleton className="h-3.5 w-20 mx-auto" />
              ) : (
                <p className="text-[10px] font-bold text-foreground text-center">
                  {attendanceRate >= 95 ? "Excellent" : attendanceRate >= 85 ? "Good" : "Needs Attention"}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>

        {/* Late Arrivals */}
        <TiltKpiCard kpiRgb="245, 158, 11">
        <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-[0_6px_16px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_6px_16px_-2px_rgba(0,0,0,0.4)] bg-amber-500/5 dark:bg-amber-500/10 group relative overflow-hidden">
          <div className="absolute -right-4 -top-4 opacity-10 dark:opacity-20 transition-transform duration-500 ease-out group-hover:scale-115 group-hover:rotate-12 group-hover:-translate-y-1.5 pointer-events-none">
            <Clock className="w-28 h-28 text-amber-500" />
          </div>
          <CardContent className="p-4 relative z-10 flex flex-col h-full">
            <div className="flex items-center gap-1.5 mb-2">
              <div className="w-2.5 h-2.5 rounded-full bg-amber-500 shadow-sm"></div>
              <span className="text-[11px] font-bold text-foreground capitalize">Late Arrivals</span>
            </div>
            <div className="flex items-baseline gap-1 mb-1 mt-1">
              {isLoading ? (
                <Skeleton className="h-8 w-12 my-0.5" />
              ) : (
                <span className="text-3xl font-black text-foreground">{lateArrivals}</span>
              )}
            </div>
            <div className="text-[10px] font-medium text-foreground mb-4 h-4">Days Late</div>
            <div className="mt-auto pt-3 border-t border-border/40">
              {isLoading ? (
                <Skeleton className="h-3.5 w-24 mx-auto" />
              ) : (
                <p className="text-[10px] font-bold text-foreground text-center">
                  {lateArrivals === 0 ? "Perfect Record" : "Needs Attention"}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>

        {/* Absent Days */}
        <TiltKpiCard kpiRgb="244, 63, 94">
        <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-[0_6px_16px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_6px_16px_-2px_rgba(0,0,0,0.4)] bg-rose-500/5 dark:bg-rose-500/10 group relative overflow-hidden">
          <div className="absolute -right-4 -top-4 opacity-10 dark:opacity-20 transition-transform duration-500 ease-out group-hover:scale-115 group-hover:rotate-12 group-hover:-translate-y-1.5 pointer-events-none">
            <Flame className="w-28 h-28 text-rose-500" />
          </div>
          <CardContent className="p-4 relative z-10 flex flex-col h-full">
            <div className="flex items-center gap-1.5 mb-2">
              <div className="w-2.5 h-2.5 rounded-full bg-rose-500 shadow-sm"></div>
              <span className="text-[11px] font-bold text-foreground capitalize">Absent Days</span>
            </div>
            <div className="flex items-baseline gap-1 mb-1 mt-1">
              {isLoading ? (
                <Skeleton className="h-8 w-12 my-0.5" />
              ) : (
                <span className="text-3xl font-black text-foreground">{absentDays}</span>
              )}
            </div>
            <div className="text-[10px] font-medium text-foreground mb-4 h-4">Total Absences</div>
            <div className="mt-auto pt-3 border-t border-border/40">
              {isLoading ? (
                <Skeleton className="h-3.5 w-24 mx-auto" />
              ) : (
                <p className="text-[10px] font-bold text-foreground text-center">
                  {absentDays === 0 ? "Perfect Record" : "Needs Attention"}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>

        {/* Leave Balance */}
        <TiltKpiCard kpiRgb="16, 185, 129">
        <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-[0_6px_16px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_6px_16px_-2px_rgba(0,0,0,0.4)] bg-emerald-500/5 dark:bg-emerald-500/10 group relative overflow-hidden">
          <div className="absolute -right-4 -top-4 opacity-10 dark:opacity-20 transition-transform duration-500 ease-out group-hover:scale-115 group-hover:rotate-12 group-hover:-translate-y-1.5 pointer-events-none">
            <Briefcase className="w-28 h-28 text-emerald-500" />
          </div>
          <CardContent className="p-4 relative z-10 flex flex-col h-full">
            <div className="flex items-center gap-1.5 mb-2">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-sm"></div>
              <span className="text-[11px] font-bold text-foreground capitalize">Leave Balance</span>
            </div>
            <div className="flex items-baseline gap-1 mb-1 mt-1">
              {isLoading ? (
                <Skeleton className="h-8 w-20 my-0.5" />
              ) : (
                <>
                  <span className="text-3xl font-black text-foreground">{Number(leaveBalanceRemaining || 0).toFixed(1)}</span>
                  <span className="text-sm font-bold text-foreground">/ {Number(totalEntitlement || 0).toFixed(1)} Days</span>
                </>
              )}
            </div>
            <div className="text-[10px] font-medium text-foreground mb-4 h-4">Remaining</div>
            <div className="mt-auto pt-3 border-t border-border/40">
              {isLoading ? (
                <Skeleton className="h-3.5 w-24 mx-auto" />
              ) : (
                <p className="text-[10px] font-bold text-foreground text-center">
                  {leaveBalanceRemaining === totalEntitlement ? "Full Entitlement" : leaveBalanceRemaining === 0 ? "Exhausted" : "Available"}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>

        {/* Outstation Requests */}
        <TiltKpiCard kpiRgb="59, 130, 246">
        <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-[0_6px_16px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_6px_16px_-2px_rgba(0,0,0,0.4)] bg-blue-500/5 dark:bg-blue-500/10 group relative overflow-hidden">
          <div className="absolute -right-4 -top-4 opacity-10 dark:opacity-20 transition-transform duration-500 ease-out group-hover:scale-115 group-hover:rotate-12 group-hover:-translate-y-1.5 pointer-events-none">
            <MapPin className="w-28 h-28 text-blue-500" />
          </div>
          <CardContent className="p-4 relative z-10 flex flex-col h-full">
            <div className="flex items-center gap-1.5 mb-2">
              <div className="w-2.5 h-2.5 rounded-full bg-blue-500 shadow-sm"></div>
              <span className="text-[11px] font-bold text-foreground capitalize">Outstation Requests</span>
            </div>
            <div className="flex items-baseline gap-1 mb-1 mt-1">
              {isLoading ? (
                <Skeleton className="h-8 w-12 my-0.5" />
              ) : (
                <span className="text-3xl font-black text-foreground">{monthOutstationsCount}</span>
              )}
            </div>
            <div className="text-[10px] font-medium text-foreground mb-4 h-4">Requests</div>
            <div className="mt-auto pt-3 border-t border-border/40">
              {isLoading ? (
                <Skeleton className="h-3.5 w-24 mx-auto" />
              ) : (
                <p className="text-[10px] font-bold text-foreground text-center">
                  {monthOutstationsCount === 0 ? "No Travel Plans" : "Active Requests"}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>

        {/* Top Leave */}
        <TiltKpiCard kpiRgb="217, 70, 239">
        <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-[0_6px_16px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_6px_16px_-2px_rgba(0,0,0,0.4)] bg-fuchsia-500/5 dark:bg-fuchsia-500/10 group relative overflow-hidden">
          <div className="absolute -right-4 -top-4 opacity-10 dark:opacity-20 transition-transform duration-500 ease-out group-hover:scale-115 group-hover:rotate-12 group-hover:-translate-y-1.5 pointer-events-none">
            <Trophy className="w-28 h-28 text-fuchsia-500" />
          </div>
          <CardContent className="p-4 relative z-10 flex flex-col h-full">
            <div className="flex items-center gap-1.5 mb-2">
              <div className="w-2.5 h-2.5 rounded-full bg-fuchsia-500 shadow-sm"></div>
              <span className="text-[11px] font-bold text-foreground capitalize">Top Leave</span>
            </div>
            <div className="flex items-baseline gap-1 mb-1 mt-1 h-[36px] overflow-hidden">
              {isLoading ? (
                <Skeleton className="h-8 w-24 my-0.5" />
              ) : (
                <span className="text-2xl font-black text-foreground leading-none truncate max-w-full" title={topLeave.name}>{topLeave.name}</span>
              )}
            </div>
            <div className="text-[10px] font-medium text-foreground mb-4 h-4">Most used</div>
            <div className="mt-auto pt-3 border-t border-border/40">
              {isLoading ? (
                <Skeleton className="h-3.5 w-28 mx-auto" />
              ) : (
                <p className="text-[10px] font-bold text-foreground text-center">
                  {topLeave.name === 'None' ? "No Leave Taken Yet" : "Frequent Leave"}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>
      </div>

      {/* ROW 2: Middle Section (Summary, Leave, Calendar) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        
        {/* Attendance Summary */}
        <TiltKpiCard>
        <Card className="kpi-interactive-card rounded-[20px] border border-border/50 shadow-sm bg-card h-full flex flex-col group ring-2 ring-slate-300 dark:ring-slate-600">
          <CardContent className="p-4 flex-1 flex flex-col">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-foreground pb-3 border-b mb-3">ATTENDANCE SUMMARY ({monthNameFull})</h3>
            
            <div className="flex-1 flex flex-col justify-start">
              {/* Summary mini cards */}
              <div className="grid grid-cols-2 gap-2.5 mb-3.5">
                <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 border border-border/20 rounded-2xl flex flex-col">
                  <span className="text-[9px] font-bold text-foreground uppercase tracking-wider">WORKING DAYS</span>
                  {isLoading ? (
                    <Skeleton className="h-5 w-16 mt-1" />
                  ) : (
                    <span className="text-sm font-semibold text-foreground mt-0.5">{totalWorkingDaysPassed} Days</span>
                  )}
                </div>
                <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 border border-border/20 rounded-2xl flex flex-col">
                  <span className="text-[9px] font-bold text-foreground uppercase tracking-wider">PUNCTUALITY</span>
                  {isLoading ? (
                    <Skeleton className="h-5 w-14 mt-1" />
                  ) : (
                    <span className="text-sm font-semibold text-foreground mt-0.5">
                      {presentDays > 0 ? Math.round(((presentDays - lateArrivals) / presentDays) * 100) : 100}%
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                {[
                  { label: "Present (On Time)", value: presentDays - lateArrivals, color: "bg-emerald-500" },
                  { label: "Present (Late)", value: lateArrivals, color: "bg-amber-400" },
                  { label: "Outstation", value: outstationDaysCount, color: "bg-pink-500" },
                  { label: "On Leave", value: leaveDaysCount, color: "bg-blue-500" },
                  { label: "Company Leave", value: companyLeaveDaysCount, color: "bg-purple-500" },
                  { label: "Absent", value: absentDays, color: "bg-rose-500" }
                ].map((item, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <span className="text-xs font-bold text-foreground w-14 shrink-0">{item.label}</span>
                    {isLoading ? (
                      <>
                        <Skeleton className="flex-1 h-2 rounded-full" />
                        <div className="w-16 flex justify-end shrink-0">
                          <Skeleton className="h-3.5 w-12" />
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex-1 h-2 bg-muted/40 rounded-full overflow-hidden">
                          <div 
                            className={`h-full rounded-full ${item.color} transition-all duration-1000`} 
                            style={{ width: `${daysInMonth > 0 ? (item.value / daysInMonth) * 100 : 0}%` }} 
                          />
                        </div>
                        <div className="w-16 text-right shrink-0">
                          <span className="text-xs font-semibold">{item.value}</span>
                          <span className="text-[10px] text-foreground ml-1">({daysInMonth > 0 ? Math.round((item.value / daysInMonth) * 100) : 0}%)</span>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>

              {/* Axis marks at the bottom of the bars */}
              <div className="mt-3 flex justify-between px-[64px] text-[10px] font-bold text-foreground/50">
                <span>0</span>
                <span>10</span>
                <span>20</span>
                <span>30</span>
              </div>
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>

        {/* Leave Utilization (PIE CHART - AS REQUESTED) */}
        <TiltKpiCard>
        <Card className="kpi-interactive-card rounded-[20px] border border-border/50 shadow-sm bg-card h-full flex flex-col group ring-1 ring-border/20">
          <CardContent className="p-4 flex-1 flex flex-col">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-foreground pb-3 border-b mb-3">LEAVE UTILIZATION ({monthNameFull})</h3>
            
            {/* Summary mini cards */}
            <div className="grid grid-cols-2 gap-2.5 mb-3.5">
              <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 border border-border/20 rounded-2xl flex flex-col">
                <span className="text-[9px] font-bold text-foreground uppercase tracking-wider">APPROVED LEAVES</span>
                {isLoading ? (
                  <Skeleton className="h-5 w-20 mt-1" />
                ) : (
                  <span className="text-sm font-semibold text-foreground mt-0.5">{mLeaves.length} {mLeaves.length === 1 ? 'Request' : 'Requests'}</span>
                )}
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-900/50 border border-border/20 rounded-2xl flex flex-col">
                <span className="text-[9px] font-bold text-foreground uppercase tracking-wider">REMAINING BALANCE</span>
                {isLoading ? (
                  <Skeleton className="h-5 w-16 mt-1" />
                ) : (
                  <span className="text-sm font-semibold text-foreground mt-0.5">{formatLeaveDays(leaveBalanceRemaining)} Days</span>
                )}
              </div>
            </div>

            {isLoading ? (
              <div className="flex-1 flex items-center justify-center my-auto">
                <Skeleton className="w-[112px] h-[112px] rounded-full shrink-0" />
                <div className="ml-6 flex-1 space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <Skeleton className="w-3 h-3 rounded-full shrink-0" />
                      <div className="flex flex-col gap-1">
                        <Skeleton className="h-3 w-24" />
                        <Skeleton className="h-2.5 w-16" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : monthPieData.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center opacity-50 my-auto">
                <Briefcase className="w-10 h-10 mb-2 text-foreground" />
                <p className="text-sm font-bold text-foreground">{month === "all" ? "No leaves applied this year" : "No leaves applied this month"}</p>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center my-auto">
                <div className="w-[112px] h-[112px] shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie 
                        data={monthPieData} 
                        innerRadius={40} 
                        outerRadius={55} 
                        paddingAngle={5} 
                        dataKey="value" 
                        stroke="none"
                        cornerRadius={4}
                      >
                        {monthPieData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip 
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const data = payload[0];
                          return (
                            <div className="bg-card/95 backdrop-blur-md border border-border rounded-xl shadow-xl p-2.5 text-foreground text-xs font-bold flex items-center gap-2">
                              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: data.payload?.color }} />
                              <span>{data.name}:</span>
                              <span className="font-semibold">{data.value} {data.value === 1 ? 'Request' : 'Requests'}</span>
                            </div>
                          );
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="ml-6 flex-1 space-y-2.5">
                  {monthPieData.map((d, i) => (
                    <div key={d.name} className="flex items-center gap-3">
                      <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                      <div className="flex flex-col">
                        <span className="text-[11px] font-bold text-foreground">{d.name}</span>
                        <span className="text-[10px] font-medium text-foreground">{d.value} {d.value === 1 ? 'Request' : 'Requests'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
        </TiltKpiCard>

        {/* Attendance Calendar */}
        <TiltKpiCard>
        <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-sm bg-card group ring-2 ring-slate-300 dark:ring-slate-600">
          <CardContent className="p-5 h-full flex flex-col">
             <div className="flex items-center justify-between pb-3 border-b mb-4">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-foreground">ATTENDANCE CALENDAR ({monthNameFull} {year})</h3>
             </div>
             
             {month === "all" ? (
               <div className="flex-1 flex flex-col items-center justify-center text-center py-10">
                 <CalendarCheck2 className="w-12 h-12 text-foreground mb-3 opacity-50" />
                 <p className="text-xs font-bold text-foreground max-w-[200px]">
                   Daily calendar view is not available for all months combined.
                 </p>
                 <p className="text-[10px] text-foreground/60 mt-1 max-w-[220px]">
                   Please select a specific month from the dropdown at the top to view the daily attendance grid.
                 </p>
               </div>
             ) : (
               <>
                 <div className="grid grid-cols-7 gap-1 mb-2 text-center">
                    {(isZoneB 
                      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
                      : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']).map((day, i) => (
                       <div key={i} className="text-[9px] font-bold text-foreground uppercase">{day}</div>
                    ))}
                 </div>
                 
                 <div className="grid grid-cols-7 gap-1 sm:gap-1.5 flex-1 content-start">
                    {isLoading ? (
                      Array.from({ length: 35 }).map((_, i) => (
                        <Skeleton key={i} className="aspect-square rounded-[6px]" />
                      ))
                    ) : calendarDays.map((cell, i) => {
                      // Calculate weekend based on operating zone
                      let isWeekend = false;
                      if (zone === 'ZONE_A') {
                        // Zone A (Starts Sun): Friday (5) and 1st Saturday (6)
                        isWeekend = (i % 7 === 5) || (i % 7 === 6 && cell.day <= 7);
                      } else {
                        // Zone B (Starts Mon): Sunday (6) and 1st Saturday (5)
                        isWeekend = (i % 7 === 6) || (i % 7 === 5 && cell.day <= 7);
                      }
                      let status = cell.isCurrent ? heatmapData[cell.day] : null;
                      
                      let bgColor = "bg-transparent";
                      let textColor = cell.isCurrent ? "text-foreground" : "text-foreground/30";
                      
                      if (cell.isCurrent) {
                        if (status === 'Present (On Time)') bgColor = "bg-emerald-500 text-white";
                        else if (status === 'Present (Late)') bgColor = "bg-amber-400 text-white";
                        else if (status === 'Absent') bgColor = "bg-rose-500 text-white";
                        else if (status === 'On Leave') bgColor = "bg-blue-500 text-white";
                        else if (status === 'Company Leave') bgColor = "bg-purple-500 text-white";
                        else if (status === 'Outstation') bgColor = "bg-pink-500 text-white";
                        else if (status === 'N/A') bgColor = "bg-slate-300 dark:bg-slate-700 text-foreground/50";
                        else if (isWeekend) bgColor = "bg-muted/30"; // weekend empty
                      }
                      
                      return (
                        <div 
                          key={i} 
                          className={`aspect-square rounded-[6px] flex items-center justify-center text-[10px] font-bold ${bgColor} ${textColor} ${status ? 'hover:scale-110 cursor-default transition-all shadow-sm' : ''}`}
                          title={status ? `${cell.day} ${monthNameFull}: ${status}` : ''}
                        >
                          {status === 'N/A' ? 'N/A' : cell.day}
                        </div>
                      );
                    })}
                 </div>
                 
                 <div className="flex flex-wrap items-center justify-center gap-3 mt-auto pt-4 border-t border-border/40">
                    <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /><span className="text-[9px] font-bold text-foreground">Present (On Time)</span></div>
                    <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-sm bg-amber-400" /><span className="text-[9px] font-bold text-foreground">Present (Late)</span></div>
                    <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-sm bg-pink-500" /><span className="text-[9px] font-bold text-foreground">Outstation</span></div>
                    <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-sm bg-blue-500" /><span className="text-[9px] font-bold text-foreground">Approved Leave</span></div>
                    <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-sm bg-purple-500" /><span className="text-[9px] font-bold text-foreground">Company Leave</span></div>
                    <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-sm bg-rose-500" /><span className="text-[9px] font-bold text-foreground">Absent</span></div>
                    <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-sm bg-slate-300 dark:bg-slate-700" /><span className="text-[9px] font-bold text-foreground">N/A</span></div>
                    <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-sm bg-muted/30" /><span className="text-[9px] font-bold text-foreground">Weekend</span></div>
                 </div>
               </>
             )}
          </CardContent>
        </Card>
        </TiltKpiCard>
      </div>
      
      {/* ROW 3: Bottom Section (Clock In, Trend, Score) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        
        {/* Clock In Analysis */}
        <TiltKpiCard>
        <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-sm bg-card group ring-2 ring-slate-300 dark:ring-slate-600">
          <CardContent className="p-5 h-full flex flex-col">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5 pb-3 border-b mb-4">
              <Clock className="w-3.5 h-3.5 text-[#942392]" /> CLOCK-IN ANALYSIS
            </h3>
            
            <div className="grid grid-cols-2 gap-4 mb-6">
              <div>
                {isLoading ? (
                  <Skeleton className="h-8 w-24 mb-1" />
                ) : (
                  <p className="text-3xl font-black text-foreground">{todayClockIn}</p>
                )}
                <p className="text-xs font-bold text-foreground">Today's Clock In</p>
              </div>
              <div className="text-right">
                {isLoading ? (
                  <Skeleton className="h-8 w-24 mb-1 ml-auto" />
                ) : (
                  <p className="text-3xl font-black text-foreground">{avgFmt}</p>
                )}
                <p className="text-xs font-bold text-foreground">Average Clock In</p>
              </div>
            </div>
            
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mb-4">
               <div className="bg-emerald-500/5 border border-emerald-500/10 rounded-xl p-2.5 text-center">
                 <p className="text-[9px] font-bold text-foreground mb-1">On Time</p>
                 {isLoading ? (
                   <>
                     <Skeleton className="h-4 w-12 mx-auto mb-1" />
                     <Skeleton className="h-2.5 w-10 mx-auto" />
                   </>
                 ) : (
                   <>
                     <p className="text-sm font-semibold text-emerald-600">{onTimePercentage}%</p>
                     <p className="text-[8px] text-emerald-600/70 font-bold">↑ {attendanceRate > 0 ? "Good" : "-"}</p>
                   </>
                 )}
               </div>
               <div className="bg-rose-500/5 border border-rose-500/10 rounded-xl p-2.5 text-center">
                 <p className="text-[9px] font-bold text-foreground mb-1">Late Arrivals</p>
                 {isLoading ? (
                   <>
                     <Skeleton className="h-4 w-8 mx-auto mb-1" />
                     <Skeleton className="h-2.5 w-12 mx-auto" />
                   </>
                 ) : (
                   <>
                     <p className="text-sm font-semibold text-rose-600">{lateArrivals}</p>
                     <p className="text-[8px] text-rose-600/70 font-bold">↓ {lateArrivals > 0 ? "Needs Focus" : "-"}</p>
                   </>
                 )}
               </div>
               <div className="bg-muted/20 border border-border/50 rounded-xl p-2.5 text-center flex flex-col justify-center">
                 <p className="text-[9px] font-bold text-foreground mb-1">Earliest</p>
                 {isLoading ? (
                   <Skeleton className="h-4 w-14 mx-auto" />
                 ) : (
                   <p className="text-[11px] font-semibold">{formatTime(earliest)}</p>
                 )}
               </div>
               <div className="bg-muted/20 border border-border/50 rounded-xl p-2.5 text-center flex flex-col justify-center">
                 <p className="text-[9px] font-bold text-foreground mb-1">Latest</p>
                 {isLoading ? (
                   <Skeleton className="h-4 w-14 mx-auto" />
                 ) : (
                   <p className="text-[11px] font-semibold">{formatTime(latest)}</p>
                 )}
               </div>
            </div>
            
            <div className="mt-auto text-[10px] font-bold text-foreground flex items-center gap-1.5">
              <span>Most common clock-in time:</span>
              {isLoading ? (
                <Skeleton className="h-3.5 w-16" />
              ) : (
                <span className="text-foreground">{mostCommonTime}</span>
              )}
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>

        {/* Punctuality Trend Line Chart */}
        <TiltKpiCard>
        <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-sm bg-card group ring-1 ring-border/20">
          <CardContent className="p-5 h-full flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b mb-6">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-foreground">PUNCTUALITY TREND ({monthNameFull})</h3>
              {month === "all" && (
                <button
                  onClick={() => setIsChartMaximized(true)}
                  className="p-1 hover:bg-muted rounded-md text-muted-foreground transition-colors -mt-3 -mr-2"
                  title="Maximize Chart"
                >
                  <Maximize className="w-4 h-4" />
                </button>
              )}
            </div>
            
            {isLoading ? (
              <div className="h-[180px] w-full flex-1 flex flex-col justify-between gap-2">
                <Skeleton className="flex-1 w-full rounded-xl" />
                <div className="flex justify-between px-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Skeleton key={i} className="h-2.5 w-8" />
                  ))}
                </div>
              </div>
            ) : trendData.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center opacity-50">
                <Flame className="w-10 h-10 mb-2 text-foreground" />
                <p className="text-sm font-bold text-foreground">No data points yet</p>
              </div>
            ) : (
              <div className="h-[180px] w-full flex-1">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData} margin={{ top: 5, right: 30, bottom: 5, left: -10 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.5} />
                    <XAxis 
                      dataKey="dayStr" 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} 
                      minTickGap={20}
                    />
                    <YAxis 
                      domain={['auto', 'auto']}
                      tickFormatter={formatYAxis}
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }} 
                    />
                    <Tooltip 
                      content={({ active, payload, label }) => {
                        if (!active || !payload || !payload.length) return null;
                        return (
                          <div className="bg-card/95 backdrop-blur-md border border-border rounded-xl shadow-xl p-3 text-foreground min-w-[120px]">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-foreground mb-1.5 border-b border-border/40 pb-1">
                              {label}
                            </p>
                            <div className="space-y-1">
                              {payload.map((entry, idx) => {
                                const isClockOut = entry.name === 'clockOutValue' || entry.dataKey === 'clockOutValue';
                                const labelName = isClockOut ? 'Clock Out' : 'Clock In';
                                const val = typeof entry.value === 'number' ? formatYAxis(entry.value) : entry.value;
                                const color = entry.color || (isClockOut ? '#ef4444' : '#8b5cf6');
                                return (
                                  <div key={idx} className="flex items-center justify-between gap-3 text-xs font-bold" style={{ color }}>
                                    <div className="flex items-center gap-1.5">
                                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                                      <span className="font-semibold">{labelName} :</span>
                                    </div>
                                    <span className="font-semibold">{val}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }}
                    />
                    {/* Average Reference Line */}
                    <ReferenceLine y={avgDecimal} stroke="#8b5cf6" strokeDasharray="3 3" opacity={0.5} label={{ position: 'right', value: 'Avg', fill: '#8b5cf6', fontSize: 10 }} />
                    
                    <Line 
                      type="monotone" 
                      dataKey="timeValue" 
                      stroke="#8b5cf6" 
                      strokeWidth={2} 
                      dot={{ r: 3, fill: '#8b5cf6', strokeWidth: 0 }} 
                      activeDot={{ r: 5 }} 
                      connectNulls={true}
                    />
                    <Line 
                      type="monotone" 
                      dataKey="clockOutValue" 
                      stroke="#ef4444" 
                      strokeWidth={2} 
                      dot={{ r: 3, fill: '#ef4444', strokeWidth: 0 }}
                      activeDot={{ r: 5 }} 
                      connectNulls={true}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
        </TiltKpiCard>

        {/* Attendance Score Breakdown */}
        <TiltKpiCard>
        <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-sm bg-card group ring-2 ring-slate-300 dark:ring-slate-600">
          <CardContent className="p-5 h-full flex flex-col">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-foreground pb-3 border-b mb-4">ATTENDANCE SCORE BREAKDOWN</h3>
            
            <div className="flex items-center flex-1">
              <div className="flex flex-col items-center shrink-0">
                {isLoading ? (
                  <>
                    <Skeleton className="w-[120px] h-[120px] rounded-full" />
                    <Skeleton className="h-5 w-16 rounded-md mt-2" />
                  </>
                ) : (
                  <>
                    <div className="w-[120px] h-[120px] relative flex items-center justify-center">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={[{ value: overallScore, fill: "#6366f1" }, { value: 100 - overallScore, fill: "rgba(0,0,0,0.05)" }]}
                            innerRadius={45}
                            outerRadius={55}
                            startAngle={90}
                            endAngle={-270}
                            dataKey="value"
                            stroke="none"
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-2xl font-black text-foreground leading-none">{overallScore}</span>
                        <span className="text-[9px] font-bold text-foreground">/ 100</span>
                      </div>
                    </div>
                    <div className="mt-1">
                       <span className={`whitespace-nowrap text-[10px] font-bold px-3 py-1 rounded-md ${overallScore >= 90 ? 'bg-emerald-500/10 text-emerald-600' : overallScore >= 75 ? 'bg-amber-500/10 text-amber-600' : 'bg-rose-500/10 text-rose-600'}`}>
                         {overallScore >= 90 ? 'Excellent' : overallScore >= 75 ? 'Good' : 'Needs Work'}
                       </span>
                    </div>
                  </>
                )}
              </div>
              
              <div className="ml-8 flex-1 space-y-3">
                {[
                  { label: "Attendance Rate", score: scoreAttendance, total: 40, color: "bg-emerald-500" },
                  { label: "Punctuality", score: scorePunctuality, total: 30, color: "bg-blue-500" },
                  { label: "Absence Record", score: scoreAbsence, total: 20, color: "bg-amber-400" },
                  { label: "Leave Compliance", score: scoreLeave, total: 10, color: "bg-purple-500" },
                ].map((item, i) => (
                  <div key={i} className="flex items-center justify-between group">
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${item.color}`} />
                      <span className="text-[10px] font-bold text-foreground group-hover:text-foreground transition-colors">{item.label}</span>
                    </div>
                    {isLoading ? (
                      <Skeleton className="h-3.5 w-12" />
                    ) : (
                      <span className="text-[10px] font-semibold text-foreground">{item.score} <span className="text-foreground font-medium">/ {item.total}</span></span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>

      </div>
      
      {/* ROW 4: Upcoming Events and Personal Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mt-3">
        
          <TiltKpiCard className="lg:col-span-1">
          <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-sm bg-card group ring-1 ring-border/20">

          <CardContent className="p-5 h-full flex flex-col">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5 pb-3 border-b mb-4">
              <Calendar className="w-3.5 h-3.5 text-blue-500" /> UPCOMING EVENTS
            </h3>
            <div className="space-y-3">
              {isLoading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="flex items-center gap-3 p-3 bg-muted/20 rounded-xl border border-border/50">
                    <Skeleton className="w-10 h-10 rounded-lg shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-24" />
                    </div>
                    <Skeleton className="h-5 w-16 rounded-md" />
                  </div>
                ))
              ) : upcomingEvents.length > 0 ? (
                upcomingEvents.map((event, idx) => (
                  <div key={idx} className="flex items-center gap-3 p-3 bg-muted/20 rounded-xl border border-border/50">
                    <div className={`w-10 h-10 rounded-lg ${event.color} text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-sm`}>
                      {event.date.getDate()}
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-bold text-foreground">{event.title}</p>
                      <p className="text-xs text-foreground font-medium">{event.date.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}</p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-1 bg-muted rounded-md text-foreground">
                        {event.label}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center p-6 bg-muted/20 rounded-xl border border-border/50">
                  <p className="text-sm font-bold text-foreground">No upcoming events scheduled</p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>

        
          <TiltKpiCard className="lg:col-span-1">
          <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-sm bg-card group ring-1 ring-border/20">
            <CardContent className="p-5 h-full flex flex-col">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5 pb-3 border-b mb-4">
                <Calendar className="w-3.5 h-3.5 text-indigo-500" /> LEAVE BREAKDOWN
              </h3>
              <div className="space-y-4">
                {/* Annual / Emergency Leave */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-bold text-foreground">Annual / Emergency Leave</span>
                    {isLoading ? (
                      <Skeleton className="h-4 w-16" />
                    ) : (
                      <span className="text-sm font-bold text-foreground">{Number(annualLeavesUsed + emergencyLeavesUsed).toFixed(1)} / {Number(totalEntitlement).toFixed(1)} Days</span>
                    )}
                  </div>
                  {isLoading ? (
                    <Skeleton className="w-full h-2 rounded-full mb-1.5" />
                  ) : (
                    <div className="w-full h-2 bg-indigo-500/10 rounded-full overflow-hidden mb-1">
                      <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${Math.min(((annualLeavesUsed + emergencyLeavesUsed) / Math.max(totalEntitlement, 1)) * 100, 100)}%` }} />
                    </div>
                  )}
                  <div className="flex justify-between items-center">
                    {isLoading ? (
                      <>
                        <Skeleton className="h-3.5 w-24" />
                        <Skeleton className="h-3 w-20" />
                      </>
                    ) : (
                      <>
                        <span className="text-xs font-semibold text-foreground">{Math.max(0, totalEntitlement - (annualLeavesUsed + emergencyLeavesUsed)).toFixed(1)} Days Available</span>
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{annualApps + emergencyApps} APPLICATION{(annualApps + emergencyApps) !== 1 ? 'S' : ''}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Sick Leave */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-bold text-foreground">Sick Leave</span>
                    {isLoading ? (
                      <Skeleton className="h-4 w-16" />
                    ) : (
                      <span className="text-sm font-bold text-foreground">{Number(sickLeavesUsed).toFixed(1)} / {Number(totalSick).toFixed(1)} Days</span>
                    )}
                  </div>
                  {isLoading ? (
                    <Skeleton className="w-full h-2 rounded-full mb-1.5" />
                  ) : (
                    <div className="w-full h-2 bg-rose-500/10 rounded-full overflow-hidden mb-1">
                      <div className="h-full bg-rose-500 rounded-full" style={{ width: `${Math.min((sickLeavesUsed / Math.max(totalSick, 1)) * 100, 100)}%` }} />
                    </div>
                  )}
                  <div className="flex justify-between items-center">
                    {isLoading ? (
                      <>
                        <Skeleton className="h-3.5 w-24" />
                        <Skeleton className="h-3 w-20" />
                      </>
                    ) : (
                      <>
                        <span className="text-xs font-semibold text-foreground">{Number(sickRemaining).toFixed(1)} Days Available</span>
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{sickApps} APPLICATION{sickApps !== 1 ? 'S' : ''}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Replacement Leave */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-bold text-foreground uppercase">Replacement Leave</span>
                    {isLoading ? (
                      <Skeleton className="h-4 w-20" />
                    ) : (
                      <span className="text-sm font-bold text-foreground">{formatLeaveDays(rlStats.used)} Days Taken</span>
                    )}
                  </div>
                  {isLoading ? (
                    <Skeleton className="w-full h-2 rounded-full mb-1.5" />
                  ) : (
                    <div className="w-full h-2 bg-amber-500/10 rounded-full overflow-hidden mb-1">
                      <div className="h-full bg-amber-500 rounded-full" style={{ width: `${Math.min((rlStats.used / Math.max(rlStats.earned, 1)) * 100, 100)}%` }} />
                    </div>
                  )}
                  <div className="flex justify-between items-center">
                    {isLoading ? (
                      <>
                        <Skeleton className="h-3.5 w-24" />
                        <Skeleton className="h-3 w-20" />
                      </>
                    ) : (
                      <>
                        <span className="text-xs font-semibold text-foreground">{formatLeaveDays(rlStats.available)} Days Available</span>
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{replacementApps} APPLICATION{replacementApps !== 1 ? 'S' : ''}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Unpaid Leave */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-bold text-foreground">Unpaid Leave</span>
                    {isLoading ? (
                      <Skeleton className="h-4 w-14" />
                    ) : (
                      <span className="text-sm font-bold text-foreground">{formatLeaveDays(unpaidLeavesUsed)} Days</span>
                    )}
                  </div>
                  {isLoading ? (
                    <Skeleton className="w-full h-2 rounded-full mb-1.5" />
                  ) : (
                    <div className="w-full h-2 bg-slate-500/10 rounded-full overflow-hidden mb-1">
                      {/* Fixed visual indicator for unpaid leave (e.g., just show 25% or proportional to arbitrary number like 14) */}
                      <div className="h-full bg-slate-500 rounded-full" style={{ width: `${unpaidLeavesUsed > 0 ? Math.min((unpaidLeavesUsed / 14) * 100, 100) : 0}%` }} />
                    </div>
                  )}
                  <div className="flex justify-between items-center">
                    <span></span>
                    {isLoading ? (
                      <Skeleton className="h-3 w-20" />
                    ) : (
                      <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{unpaidApps} APPLICATION{unpaidApps !== 1 ? 'S' : ''}</span>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
          </TiltKpiCard>

          <TiltKpiCard>
          <Card className="kpi-interactive-card h-full rounded-[20px] border border-border/50 shadow-sm bg-card group ring-1 ring-border/20">
            <CardContent className="p-5 h-full flex flex-col">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5 pb-3 border-b mb-4">
                <Zap className="w-3.5 h-3.5 text-amber-500" /> PERSONAL INSIGHTS
            </h3>
            <div className="space-y-3">
              {isLoading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <Skeleton key={idx} className="h-11 w-full rounded-xl" />
                ))
              ) : (
                insights.map((insight, idx) => (
                  <div key={idx} className="flex items-start gap-2.5 p-3 bg-amber-500/5 rounded-xl border border-amber-500/10">
                    <p className="text-sm font-medium text-foreground">{insight}</p>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>
      </div>
      
      {/* ROW 5: Replacement Leaves Table */}
      {replacementLeaves.length > 0 && (
        <div className="mt-3">
          <TiltKpiCard fillHeight={false}>
          <Card className="kpi-interactive-card rounded-[20px] border border-border/50 shadow-sm bg-card">
            <CardContent className="p-5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-foreground pb-3 border-b mb-4">EARNED REPLACEMENT LEAVES</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr>
                      <th className="pb-3 border-b border-border/50 text-[10px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Leave Date</th>
                      <th className="pb-3 border-b border-border/50 text-[10px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Replacement Date</th>
                      <th className="pb-3 border-b border-border/50 text-[10px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Hours Required</th>
                      <th className="pb-3 border-b border-border/50 text-[10px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Description</th>
                      <th className="pb-3 border-b border-border/50 text-[10px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {replacementLeaves.map((rl, i) => (
                      <tr key={i} className="hover:bg-muted/10 transition-colors">
                        <td className="py-3 border-b border-border/30 text-sm font-medium">{getLocalDateString(rl.leave_date)}</td>
                        <td className="py-3 border-b border-border/30 text-sm font-medium">{getLocalDateString(rl.replacement_date)}</td>
                        <td className="py-3 border-b border-border/30 text-sm font-medium">{rl.required_hours} {rl.required_hours == 1 ? 'Hour' : 'Hours'}</td>
                        <td className="py-3 border-b border-border/30 text-sm text-muted-foreground">{rl.description || "-"}</td>
                        <td className="py-3 border-b border-border/30 text-sm">
                          <span className={`text-[10px] font-bold px-2.5 py-1 rounded-md 
                            ${rl.validation_status === 'Passed' || rl.validation_status === 'Validated' ? 'bg-emerald-500/10 text-emerald-600' :
                              rl.validation_status === 'Failed' ? 'bg-rose-500/10 text-rose-600' :
                              rl.validation_status === 'Cancelled' ? 'bg-slate-500/10 text-slate-600' :
                              rl.validation_status === 'Approved' ? 'bg-blue-500/10 text-blue-600' :
                              rl.validation_status === 'Awaiting Replacement Date' || rl.validation_status === 'Waiting for Replacement Date' ? 'bg-purple-500/10 text-purple-600' :
                              'bg-amber-500/10 text-amber-600'}`}>
                            {rl.validation_status === 'Validated' ? 'Passed' : rl.validation_status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
          </TiltKpiCard>
        </div>
      )}

      {/* ROW 6: Personal Missing Punch & Total Absent Cards (50% / 50%) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
        <TiltKpiCard kpiRgb="239, 68, 68">
        <PersonalAttendanceAlertCard
          title="Total Missing Punch Out"
          subtitle="Total Number of Missing Punches"
          badgeLabel="Critical"
          modalTitle="Missing Punch Details"
          modalDescription={`Dates where clock out was missed (${monthNameFull} ${year}).`}
          emptyMessage="No missing punch dates found"
          dates={missingPunchDates}
          isLoading={isLoading}
        />
        </TiltKpiCard>
        <TiltKpiCard kpiRgb="239, 68, 68">
        <PersonalAttendanceAlertCard
          title="Total Absent"
          subtitle="Most Absent Day"
          badgeLabel="Attention"
          modalTitle="Total Absent Details"
          modalDescription={`Dates marked absent (${monthNameFull} ${year}).`}
          emptyMessage="No absent dates found"
          dates={absentDates}
          isLoading={isLoading}
        />
        </TiltKpiCard>
      </div>

      {/* Maximized Chart Modal */}
      {isChartMaximized && month === "all" && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-8 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setIsChartMaximized(false)}>
          <Card className="w-full max-w-5xl h-[80vh] flex flex-col shadow-2xl border-border/50 rounded-2xl relative overflow-hidden bg-card animate-in fade-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between p-6 border-b border-border/50">
              <h2 className="text-lg font-bold uppercase tracking-wider text-foreground">PUNCTUALITY TREND (ALL MONTHS)</h2>
              <button
                onClick={() => setIsChartMaximized(false)}
                className="p-2 hover:bg-muted rounded-md text-muted-foreground transition-colors"
                title="Minimize Chart"
              >
                <Minimize className="w-5 h-5" />
              </button>
            </div>
            <CardContent className="flex-1 p-6 h-full w-full">
              {trendData.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center h-full text-center opacity-50">
                  <Flame className="w-12 h-12 mb-3 text-foreground" />
                  <p className="text-base font-bold text-foreground">No data points yet</p>
                </div>
              ) : (
                <div className="h-full w-full min-h-[400px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trendData} margin={{ top: 20, right: 50, bottom: 20, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.5} />
                      <XAxis 
                        dataKey="dayStr" 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} 
                        minTickGap={30}
                      />
                      <YAxis 
                        domain={['auto', 'auto']}
                        tickFormatter={formatYAxis}
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} 
                      />
                      <Tooltip 
                        content={({ active, payload, label }) => {
                          if (!active || !payload || !payload.length) return null;
                          return (
                            <div className="bg-card/95 backdrop-blur-md border border-border rounded-xl shadow-xl p-4 text-foreground min-w-[150px]">
                              <p className="text-xs font-bold uppercase tracking-wider text-foreground mb-2 border-b border-border/40 pb-2">
                                {label}
                              </p>
                              <div className="space-y-2">
                                {payload.map((entry, idx) => {
                                  const isClockOut = entry.name === 'clockOutValue' || entry.dataKey === 'clockOutValue';
                                  const labelName = isClockOut ? 'Clock Out' : 'Clock In';
                                  const val = typeof entry.value === 'number' ? formatYAxis(entry.value) : entry.value;
                                  const color = entry.color || (isClockOut ? '#ef4444' : '#8b5cf6');
                                  return (
                                    <div key={idx} className="flex items-center justify-between gap-4 text-sm font-bold" style={{ color }}>
                                      <div className="flex items-center gap-2">
                                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                                        <span className="font-semibold">{labelName} :</span>
                                      </div>
                                      <span className="font-semibold">{val}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        }}
                      />
                      <ReferenceLine y={avgDecimal} stroke="#8b5cf6" strokeDasharray="3 3" opacity={0.5} label={{ position: 'right', value: 'Avg', fill: '#8b5cf6', fontSize: 12 }} />
                      
                      <Line 
                        type="monotone" 
                        dataKey="timeValue" 
                        stroke="#8b5cf6" 
                        strokeWidth={3} 
                        dot={{ r: 4, fill: '#8b5cf6', strokeWidth: 0 }} 
                        activeDot={{ r: 7 }} 
                        connectNulls={true}
                      />
                      <Line 
                        type="monotone" 
                        dataKey="clockOutValue" 
                        stroke="#ef4444" 
                        strokeWidth={3} 
                        dot={{ r: 4, fill: '#ef4444', strokeWidth: 0 }}
                        activeDot={{ r: 7 }} 
                        connectNulls={true}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        </div>,
        document.body
      )}
    </div>
  );
}



