import { StaffProfileDialog } from '@/components/shared/StaffProfileDialog';
import { UserAvatar, getSavedAvatar } from "@/utils/avatarUtils";
import { useAuth } from "@/contexts/AuthContext";
import { useRole } from "@/contexts/RoleContext";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import { useState, useEffect, useRef, useMemo, type ReactNode, type PointerEvent } from "react";
import { useNavigate, Link } from "react-router-dom";
import { ExportDropdown } from "@/components/shared/ExportDropdown";
import PageActions from "@/components/layout/PageActions";
import { YearPopover } from "@/components/shared/YearPopover";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { exportToCSV } from "@/utils/export";
import { API_BASE_URL } from "@/config/api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2, Users, UserCheck, CalendarDays, Calendar as CalendarIcon, Clock, FileCheck, CheckCircle2, XCircle, AlertTriangle, Building2, Download, ChevronRight, Wifi, WifiOff, TrendingUp, TrendingDown, MapPin, Plane, FileText, AlertCircle, Award, ChevronLeft } from "lucide-react";
import { getCleanReason } from "@/lib/leaveStorage";
import { format, subDays, addDays, startOfWeek, endOfWeek } from "date-fns";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line, Legend, Sector, AreaChart, Area, ReferenceArea, Rectangle } from "recharts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { Tooltip as UITooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { EmployeesRequiringAttentionCard } from '@/components/shared/EmployeesRequiringAttentionCard';
import { MissingPunchCard } from "./MissingPunchCard";
import { TotalAbsentCard } from "./TotalAbsentCard";
import { calculateTotalWorkingMinutes, calculateStatusClockOut } from "@/utils/workingHoursCalculator";
import { multiCompanyApi } from "@/modules/multi-company/services/multiCompanyApi";
import { resolveBranchSchedule } from "@/utils/scheduleZoneUtils";
import { WorkSchedule } from "@/modules/multi-company/types/multiCompany.types";

const COLORS = ['#4f46e5', '#eab308', '#3b82f6', '#DC2626', '#a855f7', '#f746b9']; // Present, Late, On Leave, Absent, Comp Leave, Outstation

function toProperCase(str?: string): string {
  if (!str) return '';
  return str.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
}

const BRANCH_NAMES: Record<string, string> = {
  HQ: "HQ",
  KMM: "KMM - Kemaman",
  TGG: "TGG - Kuala Terengganu",
  CNH: "CNH - Cheneh",
  KBG: "KBG - Kuala Berang",
  DGN: "DGN - Dungun",
  JTH: "JTH - Jertih",
  KBR: "KBR - Kota Baru",
  RMP: "RMP - Rompin",
  MZM: "MZM - Muadzam Shah",
  SHA: "SHA - Shah Alam",
  BBB: "BBB - Bandar Baru Bangi",
  KUL: "KUL - Kuala Lumpur",
  IPH: "IPH - Ipoh",
  MJG: "MJG - Manjung",
  MLK: "MLK - Melaka",
  KKS: "KKS - Kuala Kangsar",
  TWU: "TWU - Tawau",
  SNS: "SNS - Seremban",
  AOR: "AOR - Alor Setar",
  BTM: "BTM - Bertam",
  BTP: "BTP - Batu Pahat",
  JB: "JB - Johor Bharu"
};

const cardHoverEffects: Record<string, string> = {
  emerald: "cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:bg-emerald-50/50 dark:hover:bg-slate-900/50 group",
  orange: "cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:bg-orange-50/50 dark:hover:bg-slate-900/50 group",
  purple: "cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:bg-purple-50/50 dark:hover:bg-slate-900/50 group",
  red: "cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:bg-red-50/50 dark:hover:bg-slate-900/50 group",
  amber: "cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:bg-amber-50/50 dark:hover:bg-slate-900/50 group",
  blue: "cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:bg-blue-50/50 dark:hover:bg-slate-900/50 group",
  indigo: "cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:bg-indigo-50/50 dark:hover:bg-slate-900/50 group",
  slate: "cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-md hover:bg-slate-50/50 dark:hover:bg-slate-900/50 group",
};
const cardHoverEffect = cardHoverEffects.purple;

const KPI_INTERACTIVE_STYLES = `
  .kpi-tilt-scene {
    position: relative;
  }
  .kpi-tilt-scene.is-tilting {
    perspective: 1000px;
  }
  .kpi-tilt-carrier {
    position: relative;
    border-radius: var(--card-radius, 24px);
    transition: transform 200ms ease;
  }
  .kpi-tilt-carrier.is-live {
    will-change: transform;
    transform: rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg));
    transition: transform 90ms ease-out;
  }
  .kpi-tilt-carrier::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: var(--card-radius, 24px);
    padding: 1px;
    background: radial-gradient(
      var(--spot-size, 140px) circle at var(--mx, 50%) var(--my, 50%),
      rgba(var(--kpi-rgb, 148, 35, 146), 0.95) 0%,
      rgba(var(--kpi-rgb, 148, 35, 146), 0.35) 45%,
      transparent 75%
    );
    -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    opacity: 0;
    transition: opacity 200ms ease;
    pointer-events: none;
    z-index: 25;
  }
  .kpi-tilt-scene:hover > .kpi-tilt-carrier::before {
    opacity: 1;
  }
  .kpi-interactive-card {
    position: relative;
    cursor: pointer;
    transition: border-color 200ms ease;
  }
  .kpi-tilt-scene:hover .kpi-interactive-card,
  .kpi-interactive-card:hover {
    border-color: rgba(var(--kpi-rgb, 148, 35, 146), 0.35);
  }
  .workforce-insights-view .grid > .kpi-tilt-scene:nth-child(1) { --card-delay: 40ms; }
  .workforce-insights-view .grid > .kpi-tilt-scene:nth-child(2) { --card-delay: 85ms; }
  .workforce-insights-view .grid > .kpi-tilt-scene:nth-child(3) { --card-delay: 130ms; }
  .workforce-insights-view .grid > .kpi-tilt-scene:nth-child(4) { --card-delay: 175ms; }
  .workforce-insights-view .grid > .kpi-tilt-scene:nth-child(5) { --card-delay: 220ms; }
  .workforce-insights-view .grid > .kpi-tilt-scene:nth-child(6) { --card-delay: 265ms; }
  .workforce-insights-view .grid > .kpi-tilt-scene:nth-child(7) { --card-delay: 310ms; }
  .workforce-insights-view .grid > .kpi-tilt-scene:nth-child(8) { --card-delay: 355ms; }
  @media (prefers-reduced-motion: reduce) {
    .kpi-tilt-carrier,
    .kpi-tilt-carrier.is-live {
      transition: none;
      transform: none;
      will-change: auto;
    }
  }
`;

function TiltKpiCard({
  children,
  kpiRgb = "148, 35, 146",
  fillHeight = true,
  disableTilt = false,
  delayMs,
  className = "",
}: {
  children: ReactNode;
  kpiRgb?: string;
  fillHeight?: boolean;
  disableTilt?: boolean;
  delayMs?: number;
  className?: string;
}) {
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const carrierRef = useRef<HTMLDivElement | null>(null);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const carrier = carrierRef.current;
    const scene = sceneRef.current;
    if (!carrier || !scene) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    carrier.style.setProperty("--mx", `${x.toFixed(1)}px`);
    carrier.style.setProperty("--my", `${y.toFixed(1)}px`);

    const childEl = carrier.firstElementChild as HTMLElement | null;
    if (childEl) {
      carrier.style.setProperty("--card-radius", getComputedStyle(childEl).borderRadius);
    }

    const maxDim = Math.max(r.width, r.height, 1);
    const spotSize = Math.max(130, Math.min(280, Math.round(maxDim * 0.35)));
    carrier.style.setProperty("--spot-size", `${spotSize}px`);

    // Skip 3D perspective tilt on large chart/table/panel cards to prevent GPU texture text blur
    if (
      disableTilt ||
      r.width > 300 ||
      r.height > 220 ||
      !window.matchMedia("(hover: hover) and (pointer: fine)").matches ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const px = x / r.width;
    const py = y / r.height;
    const maxDeg = Math.min(7, 980 / maxDim);
    carrier.style.setProperty("--rx", `${((0.5 - py) * maxDeg).toFixed(2)}deg`);
    carrier.style.setProperty("--ry", `${((px - 0.5) * maxDeg).toFixed(2)}deg`);
    scene.classList.add("is-tilting");
    carrier.classList.add("is-live");
  };

  const handlePointerLeave = () => {
    const carrier = carrierRef.current;
    const scene = sceneRef.current;
    if (!carrier || !scene) return;
    carrier.classList.remove("is-live");
    scene.classList.remove("is-tilting");
    carrier.style.setProperty("--rx", "0deg");
    carrier.style.setProperty("--ry", "0deg");
  };

  return (
    <div
      ref={sceneRef}
      className={`kpi-tilt-scene analytics-card-enter ${fillHeight ? "h-full" : "h-fit"} ${className}`}
      style={{
        ["--kpi-rgb" as string]: kpiRgb,
        ...(delayMs !== undefined ? { ["--card-delay" as string]: `${delayMs}ms` } : {}),
      }}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <div ref={carrierRef} className={`kpi-tilt-carrier ${fillHeight ? "h-full" : ""}`}>
        {children}
      </div>
    </div>
  );
}

const AVATAR_COLORS = [
  "bg-purple-100 text-purple-700",
  "bg-blue-100 text-blue-700",
  "bg-emerald-100 text-emerald-700",
  "bg-pink-100 text-pink-700",
  "bg-amber-100 text-amber-700",
  "bg-cyan-100 text-cyan-700",
  "bg-indigo-100 text-indigo-700",
  "bg-rose-100 text-rose-700",
];
const getAvatarColor = (str: string) => AVATAR_COLORS[(str || '').charCodeAt(0) % AVATAR_COLORS.length];

const formatDeptBranch = (dept?: string, branch?: string) => {
  const cleanDept = (dept || "").trim();
  const cleanBranch = (branch || "").trim();
  const hasDept = cleanDept && cleanDept !== '—' && cleanDept !== '-' && cleanDept !== '—';
  const hasBranch = cleanBranch && cleanBranch !== '—' && cleanBranch !== '-' && cleanBranch !== '—';

  if (hasDept && hasBranch) {
    return `${cleanDept} • ${cleanBranch}`;
  } else if (hasDept) {
    return cleanDept;
  } else if (hasBranch) {
    return cleanBranch;
  }
  return '—';
};

function DayCardHeader({
  title,
  leftExtra,
  rightExtra,
  wrapperClassName = "",
}: {
  title: string;
  leftExtra?: ReactNode;
  rightExtra?: ReactNode;
  wrapperClassName?: string;
}) {
  return (
    <div className={wrapperClassName}>
      <div className="flex items-center justify-between gap-2 px-4 py-3.5 mb-3.5 rounded-lg border border-slate-200/90 dark:border-slate-800 border-l-[3px] border-l-[#942392] bg-white dark:bg-slate-900/40">
        <div className="flex items-center gap-2 min-w-0">
          <CardTitle className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
            {title}
          </CardTitle>
          {leftExtra}
        </div>
        {rightExtra}
      </div>
    </div>
  );
}

interface LiveEmp {
  user_id: string;
  full_name: string;
  initials: string;
  branch: string;
  department: string;
  role: string;
  clock_in: string | null;
  clock_out: string | null;
  late_minutes: number;
  is_late: boolean;
}

interface PendingItem {
  id: number;
  user_id: string;
  name: string;
  initials: string;
  leave_type: string;
  dates: string;
  days: string;
  reason: string;
  status: string;
}

export default function WorkforceInsights() {
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const { user } = useAuth();
  const { role, scopeType, userBranch, userDepartment, userId } = useRole();
  const { activeCompany } = useCompany();
  const scopeLabel = (scopeType === "Department Data Only" || role === "head_of_department" || role === "hod")
    ? userDepartment
    : ((scopeType === "Branch Data Only" || role === "branch_leader") ? userBranch : "");
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<any>(null);
  const [isAllMonth, setIsAllMonth] = useState(false);
  const [trendWeekStart, setTrendWeekStart] = useState<Date>(
    startOfWeek(new Date(), { weekStartsOn: 6 })
  );
  const [month, setMonth] = useState((new Date().getMonth() + 1).toString().padStart(2, '0'));
  const [year, setYear] = useState(new Date().getFullYear().toString());
  const [day, setDay] = useState(new Date().getDate().toString().padStart(2, '0'));
  const [viewMode, setViewMode] = useState<'day' | 'month' | 'year'>('month');
  const [selectedRegion, setSelectedRegion] = useState<string>('All Regions');

  const regionMap: Record<string, string> = {
    'AOR': 'Northern', 'Alor Setar': 'Northern', 'BTM': 'Northern', 'Bertam': 'Northern', 'IPH': 'Northern', 'Ipoh': 'Northern', 'KKS': 'Northern', 'Kuala Kangsar': 'Northern', 'MJG': 'Northern', 'Manjung': 'Northern',
    'HQ': 'Central', 'Rayhar HQ': 'Central', 'BBB': 'Central', 'Bandar Baru Bangi': 'Central', 'SHA': 'Central', 'Shah Alam': 'Central', 'KUL': 'Central', 'Kuala Lumpur': 'Central',
    'BPT': 'Southern', 'Batu Pahat': 'Southern', 'JHB': 'Southern', 'Johor Bahru': 'Southern', 'MLK': 'Southern', 'Melaka': 'Southern', 'SNS': 'Southern', 'Seremban': 'Southern',
    'KMM': 'East Coast', 'Kemaman': 'East Coast', 'CNH': 'East Coast', 'Cheneh': 'East Coast', 'DGN': 'East Coast', 'Dungun': 'East Coast', 'JTH': 'East Coast', 'Jertih': 'East Coast', 'KBG': 'East Coast', 'Kuala Berang': 'East Coast', 'TGG': 'East Coast', 'Kuala Terengganu': 'East Coast', 'KBR': 'East Coast', 'Kota Bharu': 'East Coast', 'MZM': 'East Coast', 'Muadzam Shah': 'East Coast', 'RMP': 'East Coast', 'Rompin': 'East Coast',
    'TWU': 'East Malaysia', 'Tawau': 'East Malaysia', 'RRR': 'East Coast'
  };
  const regionOrder = ['Central', 'Northern', 'Southern', 'East Coast', 'East Malaysia'];

  const displayDate = viewMode === 'day' 
    ? `${day}/${month}/${year}` 
    : `${new Date(0, parseInt(month) - 1).toLocaleString('en', { month: 'long' }).toUpperCase()}, ${year}`;

  const selectedDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
  
  const sseTargetDate = viewMode === 'day' ? selectedDate : new Date();
  const sseWeekStart = startOfWeek(sseTargetDate, { weekStartsOn: 6 });
  const isViewingSseWeek = trendWeekStart.getTime() === sseWeekStart.getTime();
  const isViewingSseWeekRef = useRef(isViewingSseWeek);
  useEffect(() => {
    isViewingSseWeekRef.current = isViewingSseWeek;
  }, [isViewingSseWeek]);

  const handleDateSelect = (date: Date | undefined) => {
    if (date) {
      setDay(date.getDate().toString().padStart(2, '0'));
      setMonth((date.getMonth() + 1).toString().padStart(2, '0'));
      setYear(date.getFullYear().toString());
    }
  };

  useEffect(() => {
    setTrendWeekStart(startOfWeek(selectedDate, { weekStartsOn: 6 }));
  }, [day, month, year]);

  // ├óΓÇ¥Γé¼├óΓÇ¥Γé¼ SSE Live Feed State ├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼├óΓÇ¥Γé¼
  const [clockInOut, setClockInOut] = useState<LiveEmp[]>([]);
  const [lateList, setLateList] = useState<LiveEmp[]>([]);
  const [absentList, setAbsentList] = useState<LiveEmp[]>([]);
  const [pendingApprovalsList, setPendingApprovalsList] = useState<PendingItem[]>([]);
  const [upcomingOutstationList, setUpcomingOutstationList] = useState<any[]>([]);
  const [activeOutstationList, setActiveOutstationList] = useState<any[]>([]);
  const [outstationSummary, setOutstationSummary] = useState<any>(null);
  const [liveMonthlyComp, setLiveMonthlyComp] = useState<any>(null);
  const [liveLeaveTrend, setLiveLeaveTrend] = useState<any>(null);
  const [liveWeeklyAttendanceTrend, setLiveWeeklyAttendanceTrend] = useState<any[] | null>(null);
  const [trendLoading, setTrendLoading] = useState(false);
  const trendLoadingRef = useRef(false);
  const weeklyTrendCacheRef = useRef<Record<string, any[]>>({});
  const trendAbortRef = useRef<AbortController | null>(null);
  const lastFetchedTrendKeyRef = useRef<string | null>(null);
  const [weeklyTrendMetrics, setWeeklyTrendMetrics] = useState<{ maxWorkingHours: number; missedPunches: number; loading: boolean }>({
    maxWorkingHours: 0,
    missedPunches: 0,
    loading: false,
  });
  const monthlyAttendanceCacheRef = useRef<Record<string, any[]>>({});
  const weeklyMetricsAbortRef = useRef<AbortController | null>(null);
  const [workSchedules, setWorkSchedules] = useState<WorkSchedule[]>([]);
  const [lateArrivalWindow, setLateArrivalWindow] = useState<number>(30);
  const [liveHrAlerts, setLiveHrAlerts] = useState<any[] | null>(null);
  const [missingPunchYesterdayLive, setMissingPunchYesterdayLive] = useState<number | null>(null);
  const [feedConnected, setFeedConnected] = useState(false);
  const [liveEmployees, setLiveEmployees] = useState<any[]>([]);
  const [tempAssignments, setTempAssignments] = useState<any[]>([]);
  const [outstationAssignments, setOutstationAssignments] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);

  // Fetch branches list for dynamic name resolution
  useEffect(() => {
    const fetchBranches = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/branches`);
        const d = await res.json();
        if (d && d.success && Array.isArray(d.branches)) {
          setBranches(d.branches);
        }
      } catch (err) {
        console.error('Failed to load branches in WorkforceInsights:', err);
      }
    };
    void fetchBranches();
  }, []);

  const isAdminRole = ["hr_admin", "managing_director", "operation_manager", "finance_manager"].includes(role || "");

  // SSE connection for live feed
  useEffect(() => {
    if (!isAdminRole) return;
    const isScopedRestriction = scopeType === "Department Data Only" || scopeType === "Branch Data Only";
    const isAllAccessRole = !isScopedRestriction && ["hr_admin", "managing_director", "operation_manager", "finance_manager"].includes(role || "");
    const queryBranch = isAllAccessRole ? "" : (userBranch || "");
    const queryDept = isAllAccessRole ? "" : (userDepartment || "");

    const params = new URLSearchParams({
      role: role || "",
      branch: queryBranch,
      department: queryDept,
      scope_type: scopeType || "",
      month: month.toString(),
      year: year.toString(),
      company_id: String(activeCompany?.id || 1)
    });
    if (viewMode === 'day') {
      params.append('date', `${year}-${month}-${day}`);
    }
    const es = new EventSource(`${API_BASE_URL}/api/workforce/live-feed?${params}`);
    es.onopen = () => setFeedConnected(true);
    es.onmessage = (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.type === 'workforce_feed') {
          setClockInOut(d.clockInOut || []);
          setLateList(d.lateList || []);
          setAbsentList(d.absentList || []);
          setPendingApprovalsList(d.pendingApprovals || []);
          setUpcomingOutstationList(d.upcomingOutstationList || []);
          setActiveOutstationList(d.activeOutstationList || []);
          setOutstationSummary(d.outstationSummary || d.outstationAnalytics || null);
          setLiveMonthlyComp(d.monthlyComparison || null);
          setLiveLeaveTrend(d.leaveTrend || d.leaveAnalytics?.monthlyTrend || null);
          setLiveWeeklyAttendanceTrend(prev => (isViewingSseWeekRef.current && !trendLoadingRef.current) ? (d.weeklyAttendanceTrend || null) : prev);
          setLiveHrAlerts(d.hrAlerts || null);
          if (d.missingPunchYesterday !== undefined) setMissingPunchYesterdayLive(d.missingPunchYesterday);
          setFeedConnected(true);
        }
      } catch {}
    };
    es.onerror = () => setFeedConnected(false);
    return () => es.close();
  }, [role, userBranch, userDepartment, isAdminRole, month, year, day, viewMode, activeCompany?.id]);

  // SSE connection for live stats (to get liveEmployees)
  useEffect(() => {
    if (!isAdminRole) return;
    const isScopedRestriction = scopeType === "Department Data Only" || scopeType === "Branch Data Only";
    const isAllAccessRole = !isScopedRestriction && ["hr_admin", "managing_director", "operation_manager", "finance_manager"].includes(role || "");
    const queryBranch = isAllAccessRole ? "" : (userBranch || "");
    const queryDept = isAllAccessRole ? "" : (userDepartment || "");
    const url = `${API_BASE_URL}/api/presence/live-stats?date=${year}-${month}-${day}&role=${encodeURIComponent(role || "")}&branch=${encodeURIComponent(queryBranch)}&department=${encodeURIComponent(queryDept)}&scope_type=${encodeURIComponent(scopeType || "")}&company_id=${activeCompany?.id || 1}`;
    const es = new EventSource(url);
    
    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'presence_update') {
          setLiveEmployees(data.employees || []);
        }
      } catch (err) {}
    };
    return () => es.close();
  }, [role, userBranch, userDepartment, isAdminRole, month, year, day, activeCompany?.id]);

  const getApprovalState = (userRole: string | undefined, itemStatus: string, item?: any) => {
    const normRole = (userRole || '').toLowerCase();
    const st = itemStatus || '';

    // 1. Is this item waiting for userRole to approve?
    let canApprove = false;
    
    if (['head_of_department', 'branch_leader', 'hod'].includes(normRole)) {
      canApprove = st === 'Pending' || st.startsWith('Pending HOD') || st === 'Pending Branch Leader';
    } else if (['operation_manager', 'operation', 'finance_manager', 'finance'].includes(normRole)) {
      canApprove = st === 'Pending Operation' || st === 'Pending Operation Manager' || st === 'Pending Finance' || st === 'Pending Finance Manager';
    } else if (['managing_director', 'md'].includes(normRole)) {
      canApprove = st === 'Pending MD' || st === 'Pending Managing Director';
    } else if (['assure_leader', 'assure'].includes(normRole)) {
      canApprove = st === 'Pending Assure Leader' || st === 'Pending Assure';
    }

    // HR & Employees NEVER get approve/decline buttons
    if (['hr_admin', 'hr', 'employee'].includes(normRole)) {
      canApprove = false;
    }

    // RULE: A user who submits their own leave request MUST NOT be able to Approve or Reject their own leave request
    if (item) {
      const currentUid = String(userId || user?.user_id || user?.id || "").trim().toLowerCase();
      const currentEid = String(user?.employee_id || user?.user_id || user?.id || userId || "").trim().toLowerCase();
      const itemCreatedBy = String(item?.created_by || item?.createdBy || item?.user_id || item?.userId || "").trim().toLowerCase();
      const itemEmployeeId = String(item?.employee_id || item?.employeeId || item?.user_id || item?.userId || "").trim().toLowerCase();
      const itemUserId = String(item?.user_id || item?.userId || "").trim().toLowerCase();

      const isOwnItem = Boolean(
        (currentUid && (currentUid === itemCreatedBy || currentUid === itemEmployeeId || currentUid === itemUserId)) ||
        (currentEid && (currentEid === itemEmployeeId || currentEid === itemCreatedBy || currentEid === itemUserId))
      );

      if (isOwnItem) {
        canApprove = false;
      }
    }

    // 2. Display Status Badge text & styling
    let displayStatus = st;
    let statusBadgeClass = "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20";

    if (canApprove) {
      displayStatus = "Pending Your Approval";
      statusBadgeClass = "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20";
    } else if (st === 'Pending' || st.startsWith('Pending HOD') || st === 'Pending Branch Leader') {
      displayStatus = "Pending HOD / Branch Leader";
      statusBadgeClass = "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20";
    } else if (st === 'Pending Operation' || st === 'Pending Operation Manager' || st === 'Pending Finance' || st === 'Pending Finance Manager') {
      displayStatus = "Pending Operation Manager";
      statusBadgeClass = "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/10 dark:text-blue-400 dark:border-blue-500/20";
    } else if (st === 'Pending MD' || st === 'Pending Managing Director') {
      displayStatus = "Pending Managing Director";
      statusBadgeClass = "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/10 dark:text-purple-400 dark:border-purple-500/20";
    } else if (st === 'Pending Assure Leader' || st === 'Pending Assure') {
      displayStatus = "Pending Assure Leader";
      statusBadgeClass = "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/10 dark:text-purple-400 dark:border-purple-500/20";
    } else if (st === 'Approved') {
      displayStatus = "Approved";
      statusBadgeClass = "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20";
    } else if (st === 'Rejected') {
      displayStatus = "Rejected";
      statusBadgeClass = "bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-400 dark:border-red-500/20";
    }

    return { canApprove, displayStatus, statusBadgeClass };
  };

  const handleApproveLeave = async (id: number) => {
    const targetItem = pendingApprovalsList.find(item => item.id === id);
    if (targetItem) {
      const currentUid = String(userId || user?.user_id || user?.id || "").trim().toLowerCase();
      const currentEid = String(user?.employee_id || user?.user_id || user?.id || userId || "").trim().toLowerCase();
      const itemCreatedBy = String(targetItem?.created_by || (targetItem as any)?.createdBy || (targetItem as any)?.user_id || targetItem?.userId || "").trim().toLowerCase();
      const itemEmployeeId = String((targetItem as any)?.employee_id || (targetItem as any)?.employeeId || (targetItem as any)?.user_id || targetItem?.userId || "").trim().toLowerCase();
      const itemUserId = String((targetItem as any)?.user_id || targetItem?.userId || "").trim().toLowerCase();
      if ((currentUid && (currentUid === itemCreatedBy || currentUid === itemEmployeeId || currentUid === itemUserId)) ||
          (currentEid && (currentEid === itemEmployeeId || currentEid === itemCreatedBy || currentEid === itemUserId))) {
        return;
      }
    }
    setPendingApprovalsList(prev => prev.filter(item => item.id !== id));
    try {
      await fetch(`${API_BASE_URL}/api/leave-requests/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'Approve', status: 'Approved', approver_id: userId, role: role })
      });
    } catch (err) { console.error('Approve error:', err); }
  };

  const handleDeclineLeave = async (id: number) => {
    const targetItem = pendingApprovalsList.find(item => item.id === id);
    if (targetItem) {
      const currentUid = String(userId || user?.user_id || user?.id || "").trim().toLowerCase();
      const currentEid = String(user?.employee_id || user?.user_id || user?.id || userId || "").trim().toLowerCase();
      const itemCreatedBy = String(targetItem?.created_by || (targetItem as any)?.createdBy || (targetItem as any)?.user_id || targetItem?.userId || "").trim().toLowerCase();
      const itemEmployeeId = String((targetItem as any)?.employee_id || (targetItem as any)?.employeeId || (targetItem as any)?.user_id || targetItem?.userId || "").trim().toLowerCase();
      const itemUserId = String((targetItem as any)?.user_id || targetItem?.userId || "").trim().toLowerCase();
      if ((currentUid && (currentUid === itemCreatedBy || currentUid === itemEmployeeId || currentUid === itemUserId)) ||
          (currentEid && (currentEid === itemEmployeeId || currentEid === itemCreatedBy || currentEid === itemUserId))) {
        return;
      }
    }
    setPendingApprovalsList(prev => prev.filter(item => item.id !== id));
    try {
      await fetch(`${API_BASE_URL}/api/leave-requests/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'Reject', status: 'Rejected', approver_id: userId, role: role })
      });
    } catch (err) { console.error('Decline error:', err); }
  };

  const getTrendCacheKey = (weekStart: Date) =>
    `${activeCompany?.id || 1}_${role || ""}_${userBranch || ""}_${userDepartment || ""}_${month}_${year}_${format(weekStart, "yyyy-MM-dd")}`;

  const fetchInsights = async () => {
    setLoading(true);
    weeklyTrendCacheRef.current = {};
    trendAbortRef.current?.abort();
    trendLoadingRef.current = false;
    setTrendLoading(false);
    try {
      const isAllAccessRole = ["hr_admin", "hr", "admin", "managing_director", "md", "operation_manager", "finance_manager"].includes((role || "").toLowerCase().trim().replace(/ /g, "_"));
      const queryBranch = isAllAccessRole ? "" : (userBranch || "");
      const queryDept = isAllAccessRole ? "" : (userDepartment || "");
      const targetWeekStart = viewMode === "day" ? startOfWeek(selectedDate, { weekStartsOn: 6 }) : trendWeekStart;

      const params = new URLSearchParams({
        role: role || "",
        branch: queryBranch,
        department: queryDept,
        month: month,
        year: year,
        weekStartDate: format(targetWeekStart, "yyyy-MM-dd"),
        company_id: String(activeCompany?.id || 1)
      });
      if (viewMode === 'day') {
        params.append('date', `${year}-${month}-${day}`);
      }
      
      const [res, tempRes, outRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/workforce-stats?${params}`, {
          headers: { 'x-company-id': String(activeCompany?.id || 1) }
        }),
        fetch(`${API_BASE_URL}/api/work-assignments-all?${params}`, {
          headers: { 'x-company-id': String(activeCompany?.id || 1) }
        }),
        fetch(`${API_BASE_URL}/api/outstation?${params}`, {
          headers: { 'x-company-id': String(activeCompany?.id || 1) }
        })
      ]);
      
      if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
      }
      
      const json = await res.json();
      if (json.success) {
        setData(json);
        if (json.attendanceOverview?.weeklyAttendanceTrend) {
          const k = getTrendCacheKey(targetWeekStart);
          weeklyTrendCacheRef.current[k] = json.attendanceOverview.weeklyAttendanceTrend;
          lastFetchedTrendKeyRef.current = k;
          setLiveWeeklyAttendanceTrend(json.attendanceOverview.weeklyAttendanceTrend);
        }
      } else {
        throw new Error(json.error || "Failed to fetch data");
      }

      if (tempRes.ok) {
        const tempJson = await tempRes.json();
        if (tempJson.success) {
          setTempAssignments(tempJson.assignments);
        }
      }

      if (outRes.ok) {
        const outJson = await outRes.json();
        if (outJson.success && Array.isArray(outJson.assignments)) {
          setOutstationAssignments(outJson.assignments);
        }
      }
    } catch (err: any) {
      console.error(err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchWeeklyTrendOnly = async (weekStart: Date) => {
    const cacheKey = getTrendCacheKey(weekStart);
    const cached = weeklyTrendCacheRef.current[cacheKey];
    if (cached) {
      trendAbortRef.current?.abort();
      trendLoadingRef.current = false;
      setTrendLoading(false);
      lastFetchedTrendKeyRef.current = cacheKey;
      setLiveWeeklyAttendanceTrend(cached);
      return;
    }

    if (lastFetchedTrendKeyRef.current === cacheKey) return;

    trendAbortRef.current?.abort();
    const controller = new AbortController();
    trendAbortRef.current = controller;

    trendLoadingRef.current = true;
    setTrendLoading(true);
    try {
      const isAllAccessRole = ["hr_admin", "hr", "admin", "managing_director", "md", "operation_manager", "finance_manager"].includes((role || "").toLowerCase().trim().replace(/ /g, "_"));
      const queryBranch = isAllAccessRole ? "" : (userBranch || "");
      const queryDept = isAllAccessRole ? "" : (userDepartment || "");

      const params = new URLSearchParams({
        role: role || "",
        branch: queryBranch,
        department: queryDept,
        month: month,
        year: year,
        weekStartDate: format(weekStart, 'yyyy-MM-dd'),
        date: format(selectedDate, 'yyyy-MM-dd'),
        company_id: String(activeCompany?.id || 1),
        trendOnly: "true"
      });
      const res = await fetch(`${API_BASE_URL}/api/workforce-stats?${params}`, {
        headers: { 'x-company-id': String(activeCompany?.id || 1) },
        signal: controller.signal
      });
      if (controller.signal.aborted) return;
      if (res.ok) {
        const json = await res.json();
        if (controller.signal.aborted) return;
        if (json.success && json.attendanceOverview?.weeklyAttendanceTrend) {
          const trend = json.attendanceOverview.weeklyAttendanceTrend;
          weeklyTrendCacheRef.current[cacheKey] = trend;
          lastFetchedTrendKeyRef.current = cacheKey;
          setLiveWeeklyAttendanceTrend(trend);
        }
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.error("Error fetching weekly trend:", err);
    } finally {
      if (!controller.signal.aborted) {
        trendLoadingRef.current = false;
        setTrendLoading(false);
      }
    }
  };

  // When trendWeekStart changes, immediately show skeleton (or cached data) and fetch weekly trend only
  useEffect(() => {
    if (data) {
      fetchWeeklyTrendOnly(trendWeekStart);
    }
  }, [trendWeekStart, role, userBranch, userDepartment, activeCompany?.id]);

  // Load company work schedules and late threshold for accurate weekly working hours & missed punch calculation
  useEffect(() => {
    let active = true;
    const companyId = activeCompany?.id || 1;
    Promise.all([
      multiCompanyApi.getCompanyWorkSchedules(companyId).catch(() => []),
      multiCompanyApi.getAttendanceSettings(companyId).catch(() => null),
    ]).then(([schedules, settings]) => {
      if (!active) return;
      setWorkSchedules(Array.isArray(schedules) ? schedules : []);
      if (settings && typeof settings.late_threshold_minutes === "number") {
        setLateArrivalWindow(settings.late_threshold_minutes);
      }
    });
    return () => {
      active = false;
    };
  }, [activeCompany?.id]);

  // Compute real Max Working Hours and Missed Punches for the selected week (trendWeekStart .. +6 days)
  useEffect(() => {
    if (!data) return;

    const weekStartStr = format(trendWeekStart, "yyyy-MM-dd");
    const weekEnd = endOfWeek(trendWeekStart, { weekStartsOn: 6 });
    const weekEndStr = format(weekEnd, "yyyy-MM-dd");
    const todayYmd = format(new Date(), "yyyy-MM-dd");

    if (weekStartStr > todayYmd) {
      weeklyMetricsAbortRef.current?.abort();
      setWeeklyTrendMetrics({ maxWorkingHours: 0, missedPunches: 0, loading: false });
      return;
    }

    const effectiveEndDate = weekEndStr <= todayYmd ? weekEnd : new Date();
    const effectiveEndStr = weekEndStr <= todayYmd ? weekEndStr : todayYmd;

    const monthTargets: Array<{ year: string; month: string }> = [
      { year: String(trendWeekStart.getFullYear()), month: String(trendWeekStart.getMonth() + 1) },
    ];
    if (
      effectiveEndDate.getFullYear() !== trendWeekStart.getFullYear() ||
      effectiveEndDate.getMonth() !== trendWeekStart.getMonth()
    ) {
      monthTargets.push({
        year: String(effectiveEndDate.getFullYear()),
        month: String(effectiveEndDate.getMonth() + 1),
      });
    }

    const normRole = (role || "").toLowerCase().trim();
    const normScope = (scopeType || "").toLowerCase().trim();
    let effectiveScope = "Own Data Only";
    if (normScope.includes("own") || normScope.includes("self") || normRole === "employee") {
      effectiveScope = "Own Data Only";
    } else if (normScope.includes("department")) {
      effectiveScope = "Department Data Only";
    } else if (normScope.includes("branch") || normRole.includes("branch_leader") || normRole.includes("branch_officer")) {
      effectiveScope = "Branch Data Only";
    } else if (normScope.includes("group") || normScope.includes("parent") || ["hr_admin", "hr", "admin", "managing_director", "md"].includes(normRole.replace(/ /g, "_"))) {
      effectiveScope = "Parent Group Data";
    } else if (normScope.includes("company") || ["operation_manager", "finance_manager", "head_of_department", "hod", "assure", "assure_leader"].includes(normRole.replace(/ /g, "_"))) {
      effectiveScope = "Company Staff Data";
    }

    const isScopedRestriction = effectiveScope === "Department Data Only" || effectiveScope === "Branch Data Only" || effectiveScope === "Own Data Only";
    const isAllAccessRole = !isScopedRestriction && ["hr_admin", "hr", "admin", "managing_director", "md", "operation_manager", "finance_manager"].includes(normRole.replace(/ /g, "_"));
    const queryBranch = isAllAccessRole ? "" : (userBranch || "");
    const queryDept = isAllAccessRole ? "" : (userDepartment || "");
    const companyId = String(activeCompany?.id || 1);

    const toRecDateOnly = (val: any, clockInFallback?: any): string => {
      if (val) {
        if (typeof val === "string") {
          return val.includes("T") ? val.split("T")[0] : val.slice(0, 10);
        }
        if (val instanceof Date && !isNaN(val.getTime())) {
          return format(val, "yyyy-MM-dd");
        }
      }
      if (clockInFallback) {
        const d = new Date(clockInFallback);
        if (!isNaN(d.getTime())) {
          const myt = new Date(d.getTime() + 8 * 60 * 60 * 1000);
          return myt.toISOString().slice(0, 10);
        }
      }
      return "";
    };

    const getScheduledStartForRec = (rec: any): string => {
      const branchCode = rec?.permanent_branch || rec?.branch || "HQ";
      const matched = resolveBranchSchedule({ code: branchCode, operating_zone: rec?.zone || rec?.operating_zone }, workSchedules);
      if (matched && Array.isArray(matched.days) && matched.days.length > 0 && rec?.date) {
        const d = new Date(rec.date);
        if (!isNaN(d.getTime())) {
          const dayOfWeek = d.toLocaleDateString("en-US", { weekday: "long" });
          const dayConf = matched.days.find((dc) => dc.day_of_week === dayOfWeek);
          if (dayConf?.start_time) return String(dayConf.start_time).slice(0, 5);
        }
      }
      return "08:30";
    };

    const computeMetrics = (rawRows: any[]) => {
      const groupedMap = new Map<string, any>();

      rawRows.forEach((r: any) => {
        const recDate = toRecDateOnly(r?.date, r?.clock_in);
        if (!recDate || recDate < weekStartStr || recDate > effectiveEndStr) return;

        const normUid = String(r?.user_id || r?.employee_id || "").trim().toUpperCase();
        if (!normUid) return;
        const key = `${normUid}__${recDate}`;

        const addSession = (list: any[], raw: any) => {
          if (!raw || (!raw.clock_in && !raw.time_in)) return;
          const cIn = raw.clock_in || null;
          const cOut = raw.clock_out || null;
          const tIn = raw.time_in || null;
          const tOut = raw.time_out || null;
          const dup = list.some((ex) => (cIn && ex.clock_in === cIn) || (!cIn && ex.time_in === tIn && ex.time_out === tOut));
          if (!dup) {
            list.push({ clock_in: cIn, clock_out: cOut, time_in: tIn, time_out: tOut });
          }
        };

        if (!groupedMap.has(key)) {
          const sessions: any[] = [];
          if (Array.isArray(r.sessions) && r.sessions.length > 0) {
            r.sessions.forEach((s: any) => addSession(sessions, s));
          } else {
            addSession(sessions, r);
          }
          groupedMap.set(key, { ...r, date: recDate, sessions });
        } else {
          const existing = groupedMap.get(key);
          if (Array.isArray(r.sessions) && r.sessions.length > 0) {
            r.sessions.forEach((s: any) => addSession(existing.sessions, s));
          } else {
            addSession(existing.sessions, r);
          }
          if (r.is_late) existing.is_late = true;
          if (r.missing_clock_out) existing.missing_clock_out = true;
          if (existing.status === "Absent" && r.status && r.status !== "Absent") {
            existing.status = r.status;
          }
        }
      });

      let maxMinutes = 0;
      let missedPunches = 0;

      groupedMap.forEach((rec) => {
        if (Array.isArray(rec.sessions) && rec.sessions.length > 0) {
          rec.sessions.sort((a: any, b: any) => {
            const tA = a.clock_in ? new Date(a.clock_in).getTime() : 0;
            const tB = b.clock_in ? new Date(b.clock_in).getTime() : 0;
            return tA - tB;
          });
          const first = rec.sessions[0];
          const last = rec.sessions[rec.sessions.length - 1];
          rec.clock_in = first.clock_in;
          rec.time_in = first.time_in;
          rec.clock_out = last.clock_out;
          rec.time_out = last.time_out;
        }

        const scheduledStart = getScheduledStartForRec(rec);
        const statusOut = calculateStatusClockOut(rec, scheduledStart, lateArrivalWindow);

        if (rec.date < todayYmd) {
          if (statusOut === "Missing Clock Out" || rec.status === "Missing Clock-Out" || Boolean(rec.missing_clock_out)) {
            missedPunches += 1;
          }
        }

        const rawStatus = String(rec.status || "");
        const vs = String(rec.verification_status || "");
        const isNonWorking =
          rawStatus === "Approved Leave" ||
          rawStatus === "Company Leave" ||
          rawStatus === "Weekend" ||
          rawStatus === "Rest Day" ||
          rawStatus === "Absent" ||
          rawStatus === "Absent (Rejected)" ||
          rawStatus === "Absent (Expired)" ||
          rawStatus === "Rejected" ||
          rawStatus === "Expired" ||
          rawStatus === "Pending Verification" ||
          rawStatus.startsWith("Leave") ||
          vs === "Rejected" ||
          vs === "Expired" ||
          vs === "Pending Verification" ||
          Boolean(rec.is_leave) ||
          Boolean(rec.is_company_leave) ||
          Boolean(rec.is_weekend) ||
          Boolean(rec.is_rest_day) ||
          Boolean(rec.leave_type);

        if (!isNonWorking) {
          const closedSessions = Array.isArray(rec.sessions)
            ? rec.sessions.filter((s: any) => Boolean((s.clock_in || s.time_in) && (s.clock_out || s.time_out || rec.date === todayYmd)))
            : [];
          if (closedSessions.length > 0) {
            const mins = calculateTotalWorkingMinutes({ ...rec, sessions: closedSessions }, scheduledStart);
            if (mins > maxMinutes) maxMinutes = mins;
          } else if ((rec.clock_in || rec.time_in) && (rec.clock_out || rec.time_out || rec.date === todayYmd)) {
            const mins = calculateTotalWorkingMinutes(rec, scheduledStart);
            if (mins > maxMinutes) maxMinutes = mins;
          }
        }
      });

      return {
        maxWorkingHours: maxMinutes > 0 ? Math.round((maxMinutes / 60) * 10) / 10 : 0,
        missedPunches,
        loading: false,
      };
    };

    const getCacheKey = (y: string, m: string) =>
      `${companyId}_${normRole}_${queryBranch}_${queryDept}_${effectiveScope}_${y}_${m}`;

    const allCached = monthTargets.every((t) => Boolean(monthlyAttendanceCacheRef.current[getCacheKey(t.year, t.month)]));
    if (allCached) {
      const combined = monthTargets.flatMap((t) => monthlyAttendanceCacheRef.current[getCacheKey(t.year, t.month)] || []);
      setWeeklyTrendMetrics(computeMetrics(combined));
      return;
    }

    weeklyMetricsAbortRef.current?.abort();
    const controller = new AbortController();
    weeklyMetricsAbortRef.current = controller;
    setWeeklyTrendMetrics((prev) => ({ ...prev, loading: true }));

    Promise.all(
      monthTargets.map(async (t) => {
        const key = getCacheKey(t.year, t.month);
        if (monthlyAttendanceCacheRef.current[key]) {
          return monthlyAttendanceCacheRef.current[key];
        }
        const params = new URLSearchParams({
          role: role || "",
          branch: queryBranch,
          department: queryDept,
          company_id: companyId,
          scope_type: effectiveScope,
          userId: userId || "",
          requesterId: userId || "",
          month: t.month,
          year: t.year,
        });
        const res = await fetch(`${API_BASE_URL}/api/reports/monthly-attendance?${params.toString()}`, {
          headers: { "x-company-id": companyId },
          signal: controller.signal,
        });
        if (!res.ok) return [];
        const json = await res.json();
        const rows = json?.success && Array.isArray(json.data) ? json.data : [];
        monthlyAttendanceCacheRef.current[key] = rows;
        return rows;
      })
    )
      .then((results) => {
        if (controller.signal.aborted) return;
        const combined = results.flat();
        setWeeklyTrendMetrics(computeMetrics(combined));
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        console.error("Failed to compute weekly trend metrics:", err);
        setWeeklyTrendMetrics((prev) => ({ ...prev, loading: false }));
      });
  }, [data, trendWeekStart, role, userBranch, userDepartment, scopeType, activeCompany?.id, userId, workSchedules, lateArrivalWindow]);

  useEffect(() => { 
    fetchInsights();
    const handleCompSwitch = () => {
      fetchInsights();
    };
    window.addEventListener('rayhar_company_switched', handleCompSwitch);
    return () => window.removeEventListener('rayhar_company_switched', handleCompSwitch);
  }, [role, userBranch, userDepartment, month, year, day, viewMode, activeCompany?.id]);

  if (loading) {
    return (
      <div className="space-y-6 py-4 analytics-panel-enter">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card
              key={i}
              className="analytics-card-enter p-3.5 sm:p-4 rounded-2xl flex flex-col justify-between space-y-2.5"
              style={{ ["--card-delay" as string]: `${i * 40}ms` }}
            >
              <div className="space-y-2.5">
                <Skeleton className="h-3 w-24 rounded" />
                <Skeleton className={`h-8 ${i % 2 === 0 ? "w-16" : "w-20"} rounded-lg`} />
                <Skeleton className="h-2.5 w-24 rounded" />
              </div>
              <div className="pt-1 space-y-2">
                <div className="h-px w-full bg-slate-900/[0.08] dark:bg-white/[0.10]" />
                <Skeleton className="h-4 w-20 rounded-md" />
              </div>
            </Card>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="p-5 rounded-2xl space-y-4">
            <Skeleton className="h-5 w-40 rounded" />
            <div className="flex items-center justify-center py-6">
              <Skeleton className="w-40 h-40 rounded-full" />
            </div>
          </Card>
          <Card className="lg:col-span-2 p-5 rounded-2xl space-y-4">
            <Skeleton className="h-5 w-48 rounded" />
            <div className="h-52 flex items-end justify-between gap-3 pt-6 px-4 border-b border-l border-border/60">
              {[50, 75, 60, 90, 65, 80, 55, 85].map((h, idx) => (
                <Skeleton key={idx} className="flex-1 rounded-t-md" style={{ height: `${h}%` }} />
              ))}
            </div>
          </Card>
        </div>
      </div>
    );
  }
  if (error) return <div className="min-h-screen flex items-center justify-center text-red-500">Error: {error}. The backend may still be deploying.</div>;
  if (!data) return <div className="min-h-screen flex items-center justify-center text-foreground">No data available</div>;

  const onTimeCount = Math.max(0, data.teamAvailability.present - data.teamAvailability.late);
  const donutData = [
    { name: 'On Time', value: onTimeCount },
    { name: 'Late', value: data.teamAvailability.late },
    { name: 'On Leave', value: data.teamAvailability.onLeave },
    { name: 'Absent', value: data.teamAvailability.absent },
    { name: 'Comp Leave', value: data.teamAvailability.companyLeave || 0 },
    { name: 'Outstation', value: data.topKpi?.outstationToday || 0 },
  ];

  const availableToday = data.teamAvailability.present;
  const totalTeam = availableToday + data.teamAvailability.onLeave + data.teamAvailability.absent + (data.teamAvailability.companyLeave || 0) + (data.topKpi?.outstationToday || 0);
  const availabilityRate = totalTeam > 0 ? Math.round((availableToday / totalTeam) * 100) : 0;

  // Simulated Leave Utilization Trend Data (Time Normalized in Hours)
  const leaveTrendData = [
    { month: 'Jan', Annual: 45, Sick: 20, Replacement: 0 },
    { month: 'Feb', Annual: 55, Sick: 35, Replacement: 8 },
    { month: 'Mar', Annual: 40, Sick: 15, Replacement: 0 },
    { month: 'Apr', Annual: 75, Sick: 50, Replacement: 16 },
    { month: 'May', Annual: 60, Sick: 25, Replacement: 8 },
    { month: 'Jun', Annual: ((data.leave?.annual || 0) + (data.leave?.emergency || 0)) * 8, Sick: (data.leave?.medical || 0) * 8, Replacement: (data.leave?.replacement || 0) * 8 }
  ];
  const currentMonthSick = leaveTrendData[5].Sick;
  const prevMonthSick = leaveTrendData[4].Sick;
  const sickLeaveSpike = currentMonthSick > 0 && currentMonthSick >= prevMonthSick * 1.5;

  const departmentChartData = (data.departmentMetrics || [])
    .filter((d: any) => d.name && d.name.toLowerCase() !== 'unassigned')
    .map((d: any) => ({
      ...d,
      name: d.name.toUpperCase()
    }));

  const CustomDeptTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-card border border-slate-300 dark:border-slate-700 rounded-md shadow-lg p-2 flex flex-col gap-1 min-w-[100px]">
          <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/50 px-2 py-1 rounded-sm border-b border-slate-100 dark:border-slate-800">{label}</p>
          <div className="flex items-center gap-1.5 px-2 py-1">
            <div className="w-2 h-2 rounded-full bg-[#ff5b37]"></div>
            <p className="text-[11px] text-slate-700 dark:text-slate-200">Employee: <span className="font-bold">{payload[0].value}</span></p>
          </div>
        </div>
      );
    }
    return null;
  };

  const CustomEmployeeTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-card border border-slate-300 dark:border-slate-700 rounded-md shadow-lg p-2 flex flex-col gap-1 min-w-[100px]">
          <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/50 px-2 py-1 rounded-sm border-b border-slate-100 dark:border-slate-800">{label}</p>
          <div className="flex items-center gap-1.5 px-2 py-1">
            <div className="w-2 h-2 rounded-full bg-[#942392]"></div>
            <p className="text-[11px] text-slate-700 dark:text-slate-200">Attendance: <span className="font-bold">{payload[0].value}%</span></p>
          </div>
        </div>
      );
    }
    return null;
  };
  return (
    <div className="space-y-6 animate-in fade-in duration-500 w-full">
        <style>{KPI_INTERACTIVE_STYLES}</style>
        <PageActions>
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            {/* DAY | MONTH View Toggle Bar */}
            <div className="inline-flex items-center bg-slate-100 dark:bg-slate-900 p-1 rounded-xl shadow-inner border border-slate-200 dark:border-slate-800 shrink-0 gap-1">
              <button 
                className={`flex items-center justify-center h-8 px-4 text-[11px] font-black tracking-widest rounded-lg transition-all duration-300 ${viewMode === 'day' ? 'bg-[#FFFE00] text-[#942392] shadow-md' : 'text-foreground hover:text-slate-700 hover:bg-slate-200/50'}`}
                onClick={() => setViewMode('day')}
              >
                DAY
              </button>
              <button 
                className={`flex items-center justify-center h-8 px-4 text-[11px] font-black tracking-widest rounded-lg transition-all duration-300 ${viewMode === 'month' ? 'bg-[#FFFE00] text-[#942392] shadow-md' : 'text-foreground hover:text-slate-700 hover:bg-slate-200/50'}`}
                onClick={() => setViewMode('month')}
              >
                MONTH
              </button>
            </div>

            <div className="relative">
              {viewMode === "day" ? (
                <Popover>
                  <PopoverTrigger asChild>
                    <button className="appearance-none flex items-center justify-between px-4 py-2 bg-card border border-slate-300 dark:border-slate-700 text-foreground text-[11px] font-black rounded-md shadow-sm outline-none cursor-pointer uppercase tracking-widest h-10 gap-3 hover:border-[#942392]/40 min-w-[140px]">
                      <span>{displayDate}</span>
                      <CalendarIcon className="w-4 h-4 text-foreground" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl bg-card z-50" align="end">
                    <Calendar
                      mode="single"
                      selected={selectedDate}
                      onSelect={handleDateSelect}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              ) : viewMode === "month" ? (
                <MonthPicker
                  hideAllYear={true}
                  monthYear={`${year}-${month.padStart(2, '0')}`}
                  onSelectMonthYear={(val) => {
                    const [newYear, newMonth] = val.split('-');
                    setYear(newYear);
                    if (newMonth === 'all') {
                      setMonth('all');
                    } else {
                      setMonth(parseInt(newMonth).toString());
                    }
                  }}
                  className="appearance-none flex items-center justify-between px-4 py-2 bg-card border border-slate-300 dark:border-slate-700 text-foreground text-[11px] font-black rounded-md shadow-sm outline-none cursor-pointer uppercase tracking-widest h-10 min-w-[140px]"
                />
              ) : (
                <YearPopover year={year} onSelectYear={setYear} />
              )}
            </div>
          </div>
        </PageActions>

        {/* Redesigned Top Section: Responsive Compact KPI Grid */}
        {viewMode === 'day' ? (
          <div key={`day-view-${year}-${month}-${day}`} className="workforce-insights-view analytics-panel-enter">
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4 mb-5">
          
          {/* 7 Compact KPI Cards */}
          <div className={`col-span-1 ${['head_of_department', 'branch_leader'].includes(role) ? 'xl:col-span-4' : 'xl:col-span-3'} flex flex-col gap-3`}>
            {/* Top Row: 2 cols on mobile, 4 cols on md+ */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            
            {/* 1. Present Today */}
            <TiltKpiCard kpiRgb="16, 185, 129">
            <Card className="kpi-interactive-card h-full border border-emerald-100 dark:border-emerald-900/40 bg-card p-3.5 sm:p-4 flex flex-col min-h-[126px] sm:min-h-[136px] justify-between rounded-2xl shadow-sm">
              <div>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <p className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider truncate">Present Today</p>
                </div>
                <div className="flex items-baseline gap-1.5 mt-2.5">
                  <h3 className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-white leading-none tracking-tight">{feedConnected && clockInOut.length > 0 ? clockInOut.length : data.teamAvailability.present}</h3>
                  <span className="text-[11px] font-semibold text-foreground">Employees</span>
                </div>
              </div>
              <div className="mt-2.5 flex items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-2">
                <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                  {Math.round(((feedConnected && clockInOut.length > 0 ? clockInOut.length : data.teamAvailability.present) / (data.topKpi.activeEmployees || 1)) * 100)}%
                </span>
                <div className="w-full bg-emerald-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                  <div 
                    className="analytics-progress-bar h-full bg-emerald-500 rounded-full transition-all duration-500" 
                    style={{ width: `${Math.min(100, ((feedConnected && clockInOut.length > 0 ? clockInOut.length : data.teamAvailability.present) / (data.topKpi.activeEmployees || 1)) * 100)}%` }}
                  />
                </div>
                <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {feedConnected && clockInOut.length > 0 ? clockInOut.length : data.teamAvailability.present}/{data.topKpi.activeEmployees}
                </span>
              </div>
            </Card>
            </TiltKpiCard>

            {/* 2. Late Arrivals */}
            {(() => {
              let highestLateTime = "None";
              if (feedConnected && lateList.length > 0) {
                const maxTime = Math.max(...(Array.isArray(lateList) ? lateList : []).map(emp => emp.clock_in ? new Date(emp.clock_in).getTime() : 0));
                if (maxTime > 0) {
                   highestLateTime = new Date(maxTime).toLocaleTimeString('en-US', {
                       timeZone: 'Asia/Kuala_Lumpur',
                       hour: 'numeric',
                       minute: '2-digit',
                       hour12: true
                   });
                }
              }
              
              return (
            <TiltKpiCard kpiRgb="249, 115, 22">
            <Card className="kpi-interactive-card h-full border border-slate-100 dark:border-slate-800 bg-card p-3.5 sm:p-4 flex flex-col min-h-[126px] sm:min-h-[136px] justify-between rounded-2xl shadow-sm">
              <div>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg border border-orange-100 dark:border-orange-800/60 bg-orange-50/50 dark:bg-orange-950/40 flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4 text-orange-500 dark:text-orange-400" />
                  </div>
                  <p className="text-[10px] font-extrabold text-orange-600 dark:text-orange-400 uppercase tracking-wider truncate">Late Arrival</p>
                </div>
                <div className="flex items-baseline gap-1.5 mt-2.5">
                  <h3 className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-white leading-none">{feedConnected && lateList.length > 0 ? lateList.length : data.teamAvailability.late}</h3>
                  <span className="text-[11px] font-semibold text-foreground">Employees</span>
                </div>
              </div>
              <div className="mt-2.5 border-t border-slate-100 dark:border-slate-800 pt-2">
                <p className="text-[10px] font-bold text-foreground truncate">Highest: <span className="text-orange-500 dark:text-orange-400">{highestLateTime}</span></p>
              </div>
            </Card>
            </TiltKpiCard>
            );})()}

            {/* 3. On Leave Today */}
            <TiltKpiCard kpiRgb="147, 51, 234">
            <Card className="kpi-interactive-card h-full border border-slate-100 dark:border-slate-800 bg-card p-3.5 sm:p-4 flex flex-col min-h-[126px] sm:min-h-[136px] justify-between rounded-2xl shadow-sm">
              <div>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg border border-purple-100 dark:border-purple-800/60 bg-purple-50/50 dark:bg-purple-950/40 flex items-center justify-center shrink-0">
                    <CalendarDays className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  </div>
                  <p className="text-[10px] font-extrabold text-purple-600 dark:text-purple-400 uppercase tracking-wider truncate">On Leave Today</p>
                </div>
                <div className="flex items-baseline gap-1.5 mt-2.5">
                  <h3 className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-white leading-none">{data.topKpi.onLeaveToday}</h3>
                  <span className="text-[11px] font-semibold text-foreground">Employees</span>
                </div>
              </div>
              <div className="mt-2.5 flex items-center gap-1 flex-wrap border-t border-slate-100 dark:border-slate-800 pt-2">
                <span className="bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 text-[9px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap">AL {data.leave?.annual || 0}</span>
                <span className="bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 text-[9px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap">MC {data.leave?.medical || 0}</span>
                <span className="bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 text-[9px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap">RL {data.leave?.replacement || 0}</span>
                <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[9px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap">UL {data.leave?.unpaid || 0}</span>
              </div>
            </Card>
            </TiltKpiCard>

            {/* 4. Absent Today */}
            <TiltKpiCard kpiRgb="239, 68, 68">
            <Card className="kpi-interactive-card h-full border border-slate-100 dark:border-slate-800 bg-card p-3.5 sm:p-4 flex flex-col min-h-[126px] sm:min-h-[136px] justify-between rounded-2xl shadow-sm">
              <div>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg border border-red-100 dark:border-red-800/60 bg-red-50/50 dark:bg-red-950/40 flex items-center justify-center shrink-0">
                    <XCircle className="w-4 h-4 text-red-500 dark:text-red-400" />
                  </div>
                  <p className="text-[10px] font-extrabold text-red-500 dark:text-red-400 uppercase tracking-wider truncate">Absent Today</p>
                </div>
                <div className="flex items-baseline gap-1.5 mt-2.5">
                  <h3 className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-white leading-none">{feedConnected && absentList.length > 0 ? absentList.filter(a => (a as any).status === 'absent').length : data.teamAvailability.absent}</h3>
                  <span className="text-[11px] font-semibold text-foreground">Employees</span>
                </div>
              </div>
              <div className="mt-2.5 border-t border-slate-100 dark:border-slate-800 pt-2">
                <p className="text-[10px] font-bold text-red-500 dark:text-red-400">Needs Attention</p>
              </div>
            </Card>
            </TiltKpiCard>
            </div>

            {/* Bottom Row: 2 cols on mobile (Active Workforce spans 2), 3 cols on sm+ */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {/* 5. Missing Punch */}
            <TiltKpiCard kpiRgb="245, 158, 11" delayMs={160}>
            <Card className="kpi-interactive-card h-full border border-slate-100 dark:border-slate-800 bg-card p-3.5 sm:p-4 flex flex-col min-h-[126px] sm:min-h-[136px] justify-between rounded-2xl shadow-sm">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg border border-amber-100 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/40 flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                    </div>
                    <p className="text-[10px] font-extrabold text-amber-500 dark:text-amber-400 uppercase tracking-wider truncate">Missing Punch</p>
                  </div>
                  {feedConnected && <span className="text-amber-500 dark:text-amber-400 text-[10px] font-bold flex items-center gap-1 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded-full shrink-0"><span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />Live</span>}
                </div>
                <div className="flex items-baseline gap-1.5 mt-2.5">
                  <h3 className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-white leading-none">
                    {feedConnected && missingPunchYesterdayLive !== null 
                      ? missingPunchYesterdayLive 
                      : (data.topKpi?.missingPunchYesterday || 0)}
                  </h3>
                  <span className="text-[11px] font-semibold text-foreground">Employees</span>
                </div>
              </div>
              <div className="mt-2.5 border-t border-slate-100 dark:border-slate-800 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-bold text-amber-500 dark:text-amber-400 truncate">Yesterday&apos;s Records</p>
                  <div className="w-12 bg-amber-100 dark:bg-amber-950/50 rounded-full h-1.5 overflow-hidden shrink-0">
                    <div className="h-full bg-amber-500 rounded-full w-full"></div>
                  </div>
                </div>
              </div>
            </Card>
            </TiltKpiCard>

            {/* 6. Outstation */}
            <TiltKpiCard kpiRgb="59, 130, 246" delayMs={205}>
            <Card className="kpi-interactive-card h-full border border-slate-100 dark:border-slate-800 bg-card p-3.5 sm:p-4 flex flex-col min-h-[126px] sm:min-h-[136px] justify-between rounded-2xl shadow-sm">
              <div>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg border border-blue-100 dark:border-blue-800/60 bg-blue-50/50 dark:bg-blue-950/40 flex items-center justify-center shrink-0">
                    <Plane className="w-4 h-4 text-blue-500 dark:text-blue-400" />
                  </div>
                  <p className="text-[10px] font-extrabold text-blue-500 dark:text-blue-400 uppercase tracking-wider truncate">Outstation</p>
                </div>
                <div className="flex items-baseline gap-1.5 mt-2.5">
                  <h3 className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-white leading-none">{activeOutstationList.length > 0 ? activeOutstationList.length : (data.topKpi.outstationToday || 0)}</h3>
                  <span className="text-[11px] font-semibold text-foreground">Employees</span>
                </div>
              </div>
              <div className="mt-2.5 border-t border-slate-100 dark:border-slate-800 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-bold text-blue-500 dark:text-blue-400 truncate">{(activeOutstationList.length > 0 || (data.topKpi.outstationToday || 0) > 0) ? "Away on duty" : "None Today"}</p>
                  <div className="w-12 bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden shrink-0">
                    <div className="analytics-progress-bar h-full bg-blue-400 rounded-full" style={{ width: `${(activeOutstationList.length > 0 || (data.topKpi.outstationToday || 0) > 0) ? 100 : 25}%` }}></div>
                  </div>
                </div>
              </div>
            </Card>
            </TiltKpiCard>

            {/* 7. Active Workforce */}
            <TiltKpiCard kpiRgb="16, 185, 129" delayMs={250} className="col-span-2 sm:col-span-1">
            <Card className="kpi-interactive-card h-full border border-slate-100 dark:border-slate-800 bg-card p-3.5 sm:p-4 flex flex-col min-h-[126px] sm:min-h-[136px] justify-between rounded-2xl shadow-sm">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg border border-emerald-100 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/40 flex items-center justify-center shrink-0">
                      <Users className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                    </div>
                    <p className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider truncate">Active Workforce</p>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">Active</span>
                </div>
                <div className="flex items-baseline gap-1.5 mt-2.5">
                  <h3 className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-white leading-none">
                    {data.topKpi.activeEmployees} <span className="text-sm sm:text-base font-bold text-foreground">/ {data.topKpi.totalHeadcount}</span>
                  </h3>
                </div>
              </div>
              <div className="mt-2.5 flex items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-2">
                <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">{Math.round((data.topKpi.activeEmployees / (data.topKpi.totalHeadcount || 1)) * 100)}%</span>
                <div className="w-full bg-emerald-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                  <div className="analytics-progress-bar h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(100, (data.topKpi.activeEmployees / (data.topKpi.totalHeadcount || 1)) * 100)}%` }}></div>
                </div>
              </div>
            </Card>
            </TiltKpiCard>

          </div>

          </div>

          {/* Column 3: Employee Distribution & Top Performer (no hardcoded mock fallbacks) */}
          {!['head_of_department', 'branch_leader'].includes(role) && (() => {
            const rawBranchMetrics = data.branchMetrics || [];
            const hqMetric = rawBranchMetrics.find((b: any) => b.name === 'HQ' || b.name === 'Rayhar HQ') || { count: 0 };
            const hqCount = hqMetric.count || 0;
            const branchCount = rawBranchMetrics.filter((b: any) => b.name !== 'HQ' && b.name !== 'Rayhar HQ').reduce((sum: number, b: any) => sum + (b.count || 0), 0);
            const totalEmployees = (hqCount + branchCount) || data.topKpi?.activeEmployees || data.topKpi?.totalHeadcount || 0;
            const hqPct = totalEmployees > 0 ? (hqCount / totalEmployees) * 100 : 0;
            const branchPct = totalEmployees > 0 ? (branchCount / totalEmployees) * 100 : 0;
            
            const allAttendance = data.performance?.allAttendance || [];
            const topPerformers = allAttendance.filter((a: any) => a.attendanceRate === 100);
            const topPerformerCount = topPerformers.length;

            return (
              <TiltKpiCard delayMs={210} className="col-span-1 xl:col-span-1">
              <Card className="kpi-interactive-card h-full border border-slate-200 dark:border-slate-800 bg-card p-4 flex flex-col justify-between rounded-2xl shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Employee Distribution</span>
                </div>
                
                <div className="flex flex-col flex-1 mt-2.5 gap-3">
                  <div>
                    <div className="flex justify-between items-baseline mb-1.5">
                       <span className="text-[11px] font-semibold text-foreground">Total Employee</span>
                       <span className="text-2xl font-black text-slate-800 dark:text-slate-200 leading-none">{totalEmployees}</span>
                    </div>
                    
                    {/* 100% Stacked Bar for HQ and Branch */}
                    <div className="flex w-full h-3 rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                      {hqPct > 0 && <div style={{ width: `${hqPct}%` }} className="analytics-progress-bar bg-[#f59e0b] h-full transition-all duration-500" />}
                      {branchPct > 0 && <div style={{ width: `${branchPct}%` }} className="analytics-progress-bar bg-[#0f766e] h-full transition-all duration-500" />}
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                    <div className="flex flex-col border-r border-slate-100 dark:border-slate-800 pr-2">
                      <div className="flex items-center gap-1.5 mb-1">
                         <div className="w-2 h-2 rounded-full bg-[#f59e0b] shrink-0" />
                         <span className="text-[10px] font-bold text-foreground truncate">HQ ({hqPct.toFixed(1)}%)</span>
                      </div>
                      <span className="text-xl font-black text-slate-800 dark:text-slate-200 leading-none">{hqCount}</span>
                    </div>
                    <div className="flex flex-col pl-1">
                      <div className="flex items-center gap-1.5 mb-1">
                         <div className="w-2 h-2 rounded-full bg-[#0f766e] shrink-0" />
                         <span className="text-[10px] font-bold text-foreground truncate">Branch ({branchPct.toFixed(1)}%)</span>
                      </div>
                      <span className="text-xl font-black text-slate-800 dark:text-slate-200 leading-none">{branchCount}</span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200">Top Performer</span>
                      <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">100% Rate</span>
                    </div>
                    <div className="group flex items-center gap-3 bg-orange-50 dark:bg-orange-900/10 border border-orange-200 dark:border-orange-900/30 rounded-xl p-2.5 cursor-default hover:bg-orange-100/50 dark:hover:bg-orange-900/20 transition-colors">
                      <div className="w-8 h-8 rounded-full bg-orange-100 dark:bg-orange-950/50 flex items-center justify-center text-orange-600 shrink-0">
                        <Award className="w-4 h-4" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{topPerformerCount} Employees</span>
                        <span className="text-[10px] font-medium text-foreground truncate">Outstanding attendance</span>
                      </div>
                    </div>
                  </div>
                </div>
                
                <button onClick={() => navigate('/employees')} className="mt-3 w-full h-9 flex items-center justify-center bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-[11px] font-bold text-slate-600 dark:text-slate-200 rounded-lg border border-slate-200 dark:border-slate-700">
                   View All Employees <ChevronRight className="w-3 h-3 ml-1" />
                </button>
              </Card>
              </TiltKpiCard>
            );
          })()}

        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
          
          {/* Left Column (2-span): Branch Distribution + HOD/BL Live Cards */}
          <div className="col-span-1 lg:col-span-2 flex flex-col gap-6">
            {(() => {
              const rawBranchMetrics = data?.branchMetrics || [];
              const filteredBranches = selectedRegion === 'All Regions' 
                ? rawBranchMetrics 
                : rawBranchMetrics.filter((b:any) => regionMap[b.name] === selectedRegion || (b.name==='HQ' && selectedRegion==='Central'));
              
              return (
                <TiltKpiCard fillHeight={false} delayMs={250}>
                <Card className="kpi-interactive-card border border-slate-200 dark:border-slate-800 bg-card flex flex-col h-fit rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
                <DayCardHeader title="Branch Workforce Distribution" wrapperClassName="px-5 pt-5" />
                <CardContent className="px-5 pb-5 pt-0 flex flex-col">
                  <div className={`space-y-4 flex-1 pr-2 ${filteredBranches.length > 5 ? 'overflow-y-auto custom-scrollbar max-h-[220px] custom-scrollbar' : 'overflow-y-visible'}`}>
                    <TooltipProvider>
                      {(Array.isArray(filteredBranches) ? filteredBranches : []).map((branch: any, idx: number) => {
                        const branchEmployees = liveEmployees.filter(emp => emp.branch === branch.name);

                        const isFutureDaySelected = format(selectedDate, "yyyy-MM-dd") > format(new Date(), "yyyy-MM-dd");

                        let outstation: number, presentOnTime: number, presentLate: number, onLeave: number, companyLeave: number, absent: number;

                        if (isFutureDaySelected) {
                          outstation = 0;
                          presentOnTime = 0;
                          presentLate = 0;
                          onLeave = 0;
                          companyLeave = 0;
                          absent = 0;
                        } else if (['head_of_department', 'branch_leader'].includes(role)) {
                          // For HOD/BL: use the same server-side filtered data as the KPI cards
                          // to ensure Branch Distribution matches "Present Today" / "Absent Today" exactly
                          presentOnTime = Math.max(0, (data.teamAvailability?.present ?? 0) - (data.teamAvailability?.late ?? 0));
                          presentLate = data.teamAvailability?.late ?? 0;
                          onLeave = data.topKpi?.onLeaveToday ?? 0;
                          outstation = data.topKpi?.outstationToday ?? 0;
                          companyLeave = 0;
                          absent = data.teamAvailability?.absent ?? 0;
                        } else {
                          outstation = branchEmployees.filter(emp => emp.status === 'outstation').length;
                          presentOnTime = branchEmployees.filter(emp => emp.status === 'present').length;
                          presentLate = branchEmployees.filter(emp => emp.status === 'late').length;
                          onLeave = branchEmployees.filter(emp => emp.status === 'onLeave').length;
                          companyLeave = branchEmployees.filter(emp => emp.status === 'companyLeave').length;
                          absent = Math.max(0, branch.count - (presentOnTime + presentLate + outstation + onLeave + companyLeave));
                        }
                        
                        const bCode = branch.name === 'HQ' ? 'HQ' : branch.name.split('-')[0].trim();
                        const today = new Date();
                        today.setHours(0,0,0,0);
                        const activeAssignmentsToday = (tempAssignments || []).filter((a: any) => {
                          if (a.status !== 'Active') return false;
                          const sd = new Date(a.start_date); sd.setHours(0,0,0,0);
                          const ed = new Date(a.end_date); ed.setHours(23,59,59,999);
                          return today >= sd && today <= ed;
                        });
                        const temporaryIn = activeAssignmentsToday.filter((a: any) => {
                           const loc = a.location ? a.location.split('-')[0].trim() : a.location;
                           return loc === bCode;
                        }).length;
                        const temporaryOut = activeAssignmentsToday.filter((a: any) => {
                           const pb = a.primary_branch === 'HQ' ? 'HQ' : (a.primary_branch || '');
                           return pb === bCode;
                        }).length;
                        
                        const expectedWorkingDays = branch.count - onLeave - companyLeave;
                        let realRate = 0;
                        if (isFutureDaySelected) {
                          realRate = 0;
                        } else if (expectedWorkingDays > 0) {
                          realRate = Math.round(((presentOnTime + presentLate + outstation) / expectedWorkingDays) * 100);
                        } else if (branch.count > 0 && expectedWorkingDays === 0) {
                          realRate = 100;
                        }

                        return { ...branch, isUpcoming: isFutureDaySelected, realRate, presentOnTime, presentLate, outstation, onLeave, companyLeave, absent, temporaryIn, temporaryOut, permanentStaffCount: branch.count - temporaryIn + temporaryOut };
                      }).sort((a:any, b:any) => b.realRate - a.realRate).map((branch: any, idx: number) => {
                        return (
                          <div key={idx} className="flex flex-col gap-1">
                            <div className="flex justify-between items-end">
                              <div className="flex flex-col">
                                <span className="text-[11px] font-bold text-[#1A1F36] dark:text-gray-200">{branch.name}</span>
                                <span className="text-[9px] text-foreground">{branch.count} Employees</span>
                              </div>
                              {branch.isUpcoming ? (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">Upcoming</span>
                              ) : (
                                <span className={`text-[10px] font-black ${branch.realRate >= 95 ? 'text-emerald-500' : 'text-rose-500'}`}>{branch.realRate}%</span>
                              )}
                            </div>
                            <UITooltip delayDuration={100}>
                              <TooltipTrigger asChild>
                                <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 flex overflow-hidden cursor-pointer">
                                  {branch.isUpcoming ? (
                                    <div className="h-full w-full bg-slate-200 dark:bg-slate-700 rounded-full"></div>
                                  ) : branch.count > 0 ? (
                                    <>
                                      <div className="h-full bg-[#10b981]" style={{ width: `${(branch.presentOnTime / branch.count) * 100}%` }}></div>
                                      <div className="h-full bg-[#f59e0b]" style={{ width: `${(branch.presentLate / branch.count) * 100}%` }}></div>
                                      <div className="h-full bg-pink-500" style={{ width: `${(branch.outstation / branch.count) * 100}%` }}></div>
                                      <div className="h-full bg-blue-500" style={{ width: `${(branch.onLeave / branch.count) * 100}%` }}></div>
                                      <div className="h-full bg-purple-500" style={{ width: `${(branch.companyLeave / branch.count) * 100}%` }}></div>
                                      <div className="h-full bg-red-500" style={{ width: `${(branch.absent / branch.count) * 100}%` }}></div>
                                    </>
                                  ) : (
                                    <div className="h-full w-full bg-slate-200"></div>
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
                                <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100 mb-2 border-b border-slate-100 dark:border-slate-800 pb-1">{branch.name}</p>
                                {branch.isUpcoming ? (
                                  <p className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                                    Upcoming
                                  </p>
                                ) : (
                                  <>
                                    <div className="flex flex-col gap-1 text-[9px] text-slate-600 dark:text-slate-300 mb-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                                      <p className="flex justify-between items-center gap-4"><span className="text-slate-600 dark:text-slate-300">Permanent Staff:</span> <span className="font-bold text-slate-800 dark:text-slate-200">{branch.permanentStaffCount}</span></p>
                                      <p className="flex justify-between items-center gap-4"><span className="text-slate-600 dark:text-slate-300">Temporary In:</span> <span className="font-bold text-slate-800 dark:text-slate-200">{branch.temporaryIn}</span></p>
                                      <p className="flex justify-between items-center gap-4"><span className="text-slate-600 dark:text-slate-300">Temporary Out:</span> <span className="font-bold text-slate-800 dark:text-slate-200">{branch.temporaryOut}</span></p>
                                      <p className="flex justify-between items-center gap-4 font-black mt-1"><span className="text-slate-800 dark:text-slate-100">Expected Workforce:</span> <span className="font-bold text-slate-900 dark:text-white">{branch.count}</span></p>
                                    </div>
                                    <div className="flex flex-col gap-1 text-[9px] text-slate-600 dark:text-slate-300">
                                      <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-[#10b981]"></div>Present (On Time):</span> <span className="font-bold text-emerald-600 dark:text-emerald-400">{branch.presentOnTime}</span></p>
                                      <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]"></div>Present (Late):</span> <span className="font-bold text-amber-500 dark:text-amber-400">{branch.presentLate}</span></p>
                                      <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-pink-500"></div>Outstation:</span> <span className="font-bold text-pink-500 dark:text-pink-400">{branch.outstation}</span></p>
                                      <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-blue-500"></div>On Leave:</span> <span className="font-bold text-blue-500 dark:text-blue-400">{branch.onLeave}</span></p>
                                      <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-purple-500"></div>Company Leave:</span> <span className="font-bold text-purple-500 dark:text-purple-400">{branch.companyLeave}</span></p>
                                      <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-red-500"></div>Absent:</span> <span className="font-bold text-red-500 dark:text-red-400">{branch.absent}</span></p>
                                    </div>
                                  </>
                                )}
                              </TooltipContent>
                            </UITooltip>
                          </div>
                        );
                      })}
                    </TooltipProvider>
                    {filteredBranches.length === 0 && (
                      <div className="text-center text-foreground text-xs py-10 font-medium">No branches found in this region.</div>
                    )}
                  </div>
                  <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 rounded-full bg-emerald-500"></div>
                      <span className="text-[10px] font-semibold text-foreground">Showing all {filteredBranches.length} locations</span>
                    </div>
                    <Link to="/branches" className="text-[11px] font-bold text-[#942392] hover:text-[#7a1d78] transition-colors flex items-center group/link">
                      View all
                      <ChevronRight className="w-3 h-3 ml-0.5 group-hover/link:translate-x-0.5 transition-transform" />
                    </Link>
                  </div>
                </CardContent>
              </Card>
              </TiltKpiCard>
            );
          })()}

          {/* Temporary Branch Assignments Summary */}
          <TiltKpiCard fillHeight={false} delayMs={300}>
          <Card className="kpi-interactive-card border border-slate-200 dark:border-slate-800 bg-card flex flex-col h-fit rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <DayCardHeader
              title="Temporary Branch Assignment"
              wrapperClassName="px-5 pt-5"
              rightExtra={
                <Link to="/branches/temporary-assignments" className="text-[11px] font-bold text-[#942392] hover:text-[#7a1d78] transition-colors flex items-center group/link shrink-0">
                  View All Assignments
                  <ChevronRight className="w-3 h-3 ml-0.5 group-hover/link:translate-x-0.5 transition-transform" />
                </Link>
              }
            />
            <CardContent className="p-0 flex flex-col">
              {/* Summary Stats */}
              <div className="px-5 pb-5 pt-1 border-b border-slate-100 dark:border-slate-800">
                {(() => {
                  const today = new Date();
                  today.setHours(0,0,0,0);
                  
                  const active = tempAssignments.filter(a => {
                    const start = new Date(a.start_date); start.setHours(0,0,0,0);
                    const end = new Date(a.end_date); end.setHours(23,59,59,999);
                    return a.status === 'Active' && today >= start && today <= end;
                  }).length;
                  
                  const upcoming = tempAssignments.filter(a => {
                    const start = new Date(a.start_date); start.setHours(0,0,0,0);
                    return a.status === 'Active' && today < start;
                  }).length;
                  
                  const completed = tempAssignments.filter(a => {
                    return a.status === 'Completed' || (a.status === 'Active' && new Date(a.end_date).setHours(23,59,59,999) < today.getTime());
                  }).length;

                  return (
                    <div className="grid grid-cols-3 gap-4">
                      <div className="flex flex-col p-4 rounded-[24px] border border-slate-200/60 dark:border-slate-800 shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] bg-slate-50/80 dark:bg-slate-900/50">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="w-2.5 h-2.5 rounded-full bg-emerald-500"></div>
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">Active</span>
                        </div>
                        <span className="text-3xl font-black text-slate-800 dark:text-slate-100">{active}</span>
                        <span className="text-[11px] text-foreground mt-1 font-medium">Currently Active</span>
                      </div>
                      <div className="flex flex-col p-4 rounded-[24px] border border-slate-200/60 dark:border-slate-800 shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] bg-slate-50/80 dark:bg-slate-900/50">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="w-2.5 h-2.5 rounded-full bg-blue-500"></div>
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">Completed</span>
                        </div>
                        <span className="text-3xl font-black text-slate-800 dark:text-slate-100">{completed}</span>
                        <span className="text-[11px] text-foreground mt-1 font-medium">Past Assignments</span>
                      </div>
                      <div className="flex flex-col p-4 rounded-[24px] border border-slate-200/60 dark:border-slate-800 shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] bg-slate-50/80 dark:bg-slate-900/50">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="w-2.5 h-2.5 rounded-full bg-amber-500"></div>
                          <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">Upcoming</span>
                        </div>
                        <span className="text-3xl font-black text-slate-800 dark:text-slate-100">{upcoming}</span>
                        <span className="text-[11px] text-foreground mt-1 font-medium">Starts Soon</span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Table */}
              <div className="p-5 flex-1">
                <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-4">Recent Temporary Assignments</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700">
                        <th className="pb-3 text-[11px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Employee</th>
                        <th className="pb-3 text-[11px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Permanent Branch</th>
                        <th className="pb-3 text-[11px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Assigned Branch</th>
                        <th className="pb-3 text-[11px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Duration</th>
                        <th className="pb-3 text-[11px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
                      {(() => {
                        const activeAndUpcomingAssignments = tempAssignments.filter(a => {
                          const start = a.start_date ? new Date(a.start_date) : null;
                          const end = a.end_date ? new Date(a.end_date) : null;
                          const todayStr = new Date().toISOString().split('T')[0];
                          const isCompleted = a.status === 'Completed' || (a.status === 'Active' && end && end.toISOString().split('T')[0] < todayStr);
                          const isCancelled = a.status === 'Cancelled';
                          
                          return !isCompleted && !isCancelled;
                        });

                        return (
                          <>
                            {(Array.isArray(activeAndUpcomingAssignments) ? activeAndUpcomingAssignments : []).slice(0, 5).map((a, i) => {
                              const empName = a.name || a.full_name || a.employee_name || 'N/A';
                              const empRole = a.role ? a.role.replace(/_/g, ' ').toUpperCase() : '';
                              const primaryBranch = a.primary_branch || a.branch || '';
                              const empRoleBranch = empRole && primaryBranch ? `${empRole} • ${primaryBranch}` : (empRole || primaryBranch);

                              const origBranchCode = a.primary_branch || a.original_branch || a.branch || 'HQ';
                              const origBranchName = BRANCH_NAMES[origBranchCode] || origBranchCode;

                              const tempBranchCode = a.temp_branch || a.temporary_branch || a.location || a.assigned_branch || 'N/A';
                              const tempBranchName = BRANCH_NAMES[tempBranchCode] || tempBranchCode;

                              const start = a.start_date ? new Date(a.start_date) : null;
                              const end = a.end_date ? new Date(a.end_date) : null;

                              const startDateStr = start ? format(start, "MMM d, yyyy") : "";
                              const endDateStr = end ? format(end, "MMM d, yyyy") : "Ongoing";
                              const durationText = start ? `${startDateStr} - ${endDateStr}` : "—";

                              const todayStr = new Date().toISOString().split('T')[0];
                              const isUpcoming = a.status === 'Active' && start && start.toISOString().split('T')[0] > todayStr;

                              let sColor = "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20";
                              let sDot = "bg-emerald-500";
                              let sLabel = "Active";

                              if (isUpcoming) {
                                sColor = "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20";
                                sDot = "bg-amber-500";
                                sLabel = "Upcoming";
                              }

                              return (
                                <tr key={i} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                                  <td className="py-3 pr-4">
                                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{empName}</div>
                                    {empRoleBranch && <div className="text-[10px] text-foreground font-medium mt-0.5">{empRoleBranch}</div>}
                                  </td>
                                  <td className="py-3 pr-4 text-xs text-foreground font-medium">{origBranchName}</td>
                                  <td className="py-3 pr-4 text-xs font-semibold text-slate-800 dark:text-slate-200">{tempBranchName}</td>
                                  <td className="py-3 pr-4 text-xs text-foreground font-medium">{durationText}</td>
                                  <td className="py-3">
                                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border uppercase tracking-wide ${sColor}`}>
                                      <span className={`w-1.5 h-1.5 rounded-full ${sDot}`}></span>
                                      {sLabel}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                            {activeAndUpcomingAssignments.length === 0 && (
                              <tr>
                                <td colSpan={5} className="py-8 text-center text-xs text-foreground">
                                  No temporary assignments found.
                                </td>
                              </tr>
                            )}
                          </>
                        );
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>
            </CardContent>
          </Card>
          </TiltKpiCard>


          </div>


          <TiltKpiCard fillHeight={false} delayMs={280} className="col-span-1">
          <Card className="kpi-interactive-card h-fit border border-slate-200 dark:border-slate-800 bg-card flex flex-col rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <DayCardHeader
              title="Team Availability"
              wrapperClassName="px-4 pt-4"
              rightExtra={
                <span className="bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold px-2 py-0.5 rounded-md shrink-0">Live</span>
              }
            />
            <CardContent className="px-4 pb-4 pt-0 flex flex-col">
              
              {/* Chart Section */}
              <div className="w-full relative h-[130px] flex items-center justify-center mt-1 mb-2">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <RechartsTooltip
                      wrapperStyle={{ zIndex: 100 }}
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const slice = payload[0].payload;
                          const count = slice.value;
                          const total = totalTeam || 1;
                          const pct = Math.round((count / total) * 100);
                          return (
                            <div className="bg-slate-900/95 dark:bg-slate-800/95 text-white px-2.5 py-1.5 rounded-lg shadow-xl border border-slate-700/60 backdrop-blur-sm text-xs z-50 pointer-events-none">
                              <div className="flex items-center gap-1.5 mb-0.5">
                                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: slice.color || COLORS[0] }} />
                                <span className="font-bold text-slate-100">{slice.name}</span>
                              </div>
                              <div className="flex items-center justify-between gap-3 text-slate-300 text-[10px] font-medium">
                                <span>Members: <b className="text-white font-black">{count}</b></span>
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
                      outerRadius={65}
                      paddingAngle={0}
                      dataKey="value"
                      stroke="none"
                    >
                      {(Array.isArray(donutData) ? donutData : []).map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} className="cursor-pointer outline-none hover:opacity-80 transition-opacity" />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                
                {/* Center KPI Overlay */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-2xl font-bold text-slate-800 dark:text-slate-200 tracking-tight leading-none">{availabilityRate}%</span>
                  <span className="text-[9px] font-semibold text-foreground uppercase tracking-wider mt-0.5">Current Rate</span>
                </div>
              </div>

              {/* Text Summary */}
              <div className="text-center mb-3">
                <h3 className="text-lg font-bold text-indigo-600 leading-tight">{availableToday} Available Today</h3>
                <p className="text-[11px] text-foreground mt-0.5">
                  {availableToday === totalTeam ? "All team members are accounted for." : `${totalTeam - availableToday} team members are not available.`}
                </p>
              </div>

              {/* Continuous Proportional Distribution Bar */}
              <div className="w-full mb-3">
                <div className="h-2 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800/80 p-0.5 gap-0.5 shadow-inner">
                  {(Array.isArray(donutData) ? donutData : []).map((entry, index) => {
                    const pct = totalTeam > 0 ? (entry.value / totalTeam) * 100 : 0;
                    if (pct <= 0) return null;
                    return (
                      <div
                        key={entry.name}
                        style={{ width: `${pct}%`, backgroundColor: COLORS[index % COLORS.length] }}
                        className="h-full rounded-full transition-all duration-500"
                        title={`${entry.name}: ${entry.value} (${Math.round(pct)}%)`}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Flexible Status Distribution List (natural sizing, avoids rigid equal-size grid) */}
              <div className="flex flex-col gap-1.5 w-full">
                {(Array.isArray(donutData) ? donutData : []).map((entry, index) => {
                  const pct = totalTeam > 0 ? Math.round((entry.value / totalTeam) * 100) : 0;
                  const color = COLORS[index % COLORS.length];
                  const hasCount = entry.value > 0;

                  return (
                    <div
                      key={entry.name}
                      className={`flex items-center justify-between px-3 py-2 rounded-xl transition-all ${
                        hasCount
                          ? 'bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800'
                          : 'bg-transparent border border-transparent opacity-60 hover:opacity-100'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wide truncate">
                          {entry.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {hasCount && (
                          <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                            {pct}%
                          </span>
                        )}
                        <span
                          className={`min-w-[28px] text-center px-2 py-0.5 rounded-full text-xs font-black tabular-nums ${
                            hasCount
                              ? 'bg-slate-200/70 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                              : 'text-slate-400 dark:text-slate-600 font-medium'
                          }`}
                        >
                          {entry.value}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Footer View All Link */}
              <div className="pt-3 mt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-end">
                <p 
                  className="text-[11px] font-bold text-[#942392] cursor-pointer hover:underline flex items-center gap-1"
                  onClick={() => {
                    navigate('/hr-analytics/attendance');
                    setTimeout(() => {
                      const el = document.getElementById('admin-attendance');
                      if (el) el.scrollIntoView({ behavior: 'smooth' });
                    }, 100);
                  }}
                >
                  View Attendance Details <ChevronRight className="w-3.5 h-3.5" />
                </p>
              </div>
            </CardContent>
          </Card>
          </TiltKpiCard>
        </div>

        {!['head_of_department', 'branch_leader'].includes(role) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <TiltKpiCard delayMs={320} className="col-span-1">
          <Card className="kpi-interactive-card h-full border border-slate-200 dark:border-slate-800 bg-card rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <DayCardHeader title="Leave Monitoring" wrapperClassName="px-5 pt-5" />
            <CardContent className="px-4 sm:px-5 pb-4 sm:pb-5 pt-0">
              <div className="flex flex-col gap-3">
                <div 
                  onClick={() => navigate("/leave/admin?tab=pending")}
                  className="flex items-center justify-between p-4 bg-slate-50/80 dark:bg-slate-900/60 hover:bg-[#942392]/5 border border-slate-100 dark:border-slate-800/80 hover:border-[#942392]/20 rounded-lg transition-all duration-300 cursor-pointer group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-lg bg-yellow-100/50 dark:bg-yellow-950/40 flex items-center justify-center transition-transform group-hover:scale-110 duration-300">
                      <Clock className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
                    </div>
                    <div>
                      <p className="text-base font-bold text-slate-900 dark:text-white tracking-tight group-hover:text-[#942392] transition-colors">Pending Requests</p>
                      <p className="text-xs text-foreground font-medium">Awaiting Approval</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-2xl font-bold text-slate-700 dark:text-slate-100">{data.leaveMonitoring.pendingApproval}</span>
                    <ChevronRight className="w-5 h-5 text-foreground group-hover:text-[#942392] group-hover:translate-x-1 transition-all duration-300" />
                  </div>
                </div>

                <div 
                  onClick={() => navigate(`/leave/admin?tab=approved&month=${month}&year=${year}`)}
                  className="flex items-center justify-between p-4 bg-slate-50/80 dark:bg-slate-900/60 hover:bg-[#942392]/5 border border-slate-100 dark:border-slate-800/80 hover:border-[#942392]/20 rounded-lg transition-all duration-300 cursor-pointer group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-lg bg-emerald-100/50 dark:bg-emerald-950/40 flex items-center justify-center transition-transform group-hover:scale-110 duration-300">
                      <FileCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div>
                      <p className="text-base font-bold text-slate-900 dark:text-white tracking-tight group-hover:text-[#942392] transition-colors">Approved Leave</p>
                      <p className="text-xs text-foreground font-medium">{viewMode === 'day' ? 'This Month' : (month === 'all' ? year : new Date(parseInt(year), parseInt(month) - 1).toLocaleString('en-US', {month: 'short', year: 'numeric'}))}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-2xl font-bold text-slate-700 dark:text-slate-100">{data.leaveMonitoring.approvedThisMonth}</span>
                    <ChevronRight className="w-5 h-5 text-foreground group-hover:text-[#942392] group-hover:translate-x-1 transition-all duration-300" />
                  </div>
                </div>

                <div 
                  onClick={() => navigate(`/leave/admin?tab=approved&month=${month}&year=${year}`)}
                  className="flex items-center justify-between p-4 bg-slate-50/80 dark:bg-slate-900/60 hover:bg-[#942392]/5 border border-slate-100 dark:border-slate-800/80 hover:border-[#942392]/20 rounded-lg transition-all duration-300 cursor-pointer group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-lg bg-blue-100/50 dark:bg-blue-950/40 flex items-center justify-center transition-transform group-hover:scale-110 duration-300">
                      <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div>
                      <p className="text-base font-bold text-slate-900 dark:text-white tracking-tight group-hover:text-[#942392] transition-colors">Staff on Leave</p>
                      <p className="text-xs text-foreground font-medium">Out of Office (Today)</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-2xl font-bold text-slate-700 dark:text-slate-100">{data.leaveMonitoring.staffOnLeaveToday}</span>
                    <ChevronRight className="w-5 h-5 text-foreground group-hover:text-[#942392] group-hover:translate-x-1 transition-all duration-300" />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
          </TiltKpiCard>

          {/* Late Arrivals Today — Redesigned & Placed in Previous Employee Performance Slot */}
          {isAdminRole && (
            <TiltKpiCard delayMs={360} className="col-span-1 lg:col-span-2">
            <Card className="kpi-interactive-card h-full border border-slate-200 dark:border-slate-800 bg-card flex flex-col p-4 sm:p-5 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
              <DayCardHeader title="Late Arrivals Today" />

              <div className="flex-1 space-y-2.5 max-h-[290px] overflow-y-auto custom-scrollbar pr-0.5">
                {lateList.length === 0 && !feedConnected && (
                  <div className="space-y-2.5 py-1">
                    {Array.from({ length: 3 }).map((_, idx) => (
                      <div key={idx} className="flex items-center justify-between px-4 py-3 rounded-xl bg-[#F8F9FA] dark:bg-slate-900/60">
                        <div className="flex items-center gap-3">
                          <Skeleton className="w-11 h-11 rounded-full shrink-0" />
                          <div className="space-y-1.5">
                            <Skeleton className={`h-3.5 ${idx % 2 === 0 ? "w-36" : "w-28"} rounded`} />
                            <Skeleton className="h-3 w-24 rounded" />
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1.5">
                          <Skeleton className="h-3.5 w-16 rounded" />
                          <Skeleton className="h-5 w-14 rounded-full" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {lateList.length === 0 && feedConnected && (
                  <div className="h-full min-h-[200px] flex flex-col items-center justify-center py-8 text-foreground">
                    <CheckCircle2 className="w-7 h-7 text-emerald-500 opacity-60 mb-1.5" />
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">No late arrivals today!</p>
                  </div>
                )}
                {(Array.isArray(lateList) ? lateList : []).map((emp) => {
                  const savedAvatar = getSavedAvatar(emp.user_id);
                  const subtitle =
                    formatDeptBranch(emp.department, emp.branch) !== "—"
                      ? formatDeptBranch(emp.department, emp.branch)
                      : toProperCase((emp.role || "Employee").replace(/_/g, " "));
                  return (
                    <div
                      key={emp.user_id}
                      onClick={() => setSelectedStaffId(emp.user_id)}
                      className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#F8F9FA] dark:bg-slate-900/60 hover:bg-slate-100/90 dark:hover:bg-slate-800/70 border border-slate-100 dark:border-slate-800/60 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {savedAvatar && savedAvatar !== "initials" ? (
                          <div className="w-11 h-11 rounded-full shrink-0 overflow-hidden shadow-xs">
                            <UserAvatar avatarId={savedAvatar} name={emp.full_name} size={44} />
                          </div>
                        ) : (
                          <div
                            className={`w-11 h-11 rounded-full shrink-0 flex items-center justify-center font-bold text-xs uppercase shadow-xs ${getAvatarColor(emp.full_name)}`}
                          >
                            {emp.initials}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug truncate">
                            {toProperCase(emp.full_name)}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-normal leading-snug mt-0.5 truncate">
                            {subtitle}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span className="text-[13px] font-medium text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                          {emp.clock_in}
                        </span>
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FDECEB] text-[#E70D0D] dark:bg-red-950/60 dark:text-red-400 tabular-nums whitespace-nowrap">
                          +{String(emp.late_minutes || 0).padStart(2, "0")} Min
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
            </TiltKpiCard>
          )}
        </div>
        )}

                  {/* HOD & Branch Leader LIVE CARDS (Only show for these roles, under Branch Distribution) */}
            {['head_of_department', 'branch_leader'].includes(role) && (() => {
              // Filter live data to only show employees within HOD's dept or Branch Leader's branch
              const displayClockIns = [...clockInOut, ...lateList].sort((a, b) => (a.clock_in || '').localeCompare(b.clock_in || ''));

              const displayAbsent = absentList;

              return (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
                  {/* Clock-In/Out Card */}
                  <TiltKpiCard>
                  <Card className="kpi-interactive-card h-full border border-slate-200 dark:border-slate-800 bg-card flex flex-col p-4 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
                    <DayCardHeader
                      title="Clock-In/Out"
                      leftExtra={
                        <>
                          {feedConnected
                            ? <span className="flex items-center gap-1 bg-red-500 text-white text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-widest"><span className="w-1 h-1 rounded-full bg-white animate-pulse" />LIVE</span>
                            : <span className="text-[8px] text-foreground font-bold uppercase">Connecting…</span>}
                          {scopeLabel && <span className="text-[9px] font-bold text-foreground bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded truncate max-w-[100px]">{scopeLabel}</span>}
                        </>
                      }
                    />

                    <div className="flex-1 space-y-2 max-h-[260px] overflow-y-auto custom-scrollbar pr-0.5">
                      {displayClockIns.length === 0 && !feedConnected && (
                  <div className="space-y-2 py-2">
                    {Array.from({ length: 3 }).map((_, idx) => (
                      <div key={idx} className="flex items-center justify-between p-2 rounded-lg">
                        <div className="flex items-center gap-2.5">
                          <Skeleton className="w-8 h-8 rounded-full shrink-0" />
                          <div className="space-y-1.5">
                            <Skeleton className={`h-3.5 ${idx % 2 === 0 ? "w-32" : "w-24"} rounded`} />
                            <Skeleton className="h-2.5 w-20 rounded" />
                          </div>
                        </div>
                        <Skeleton className="h-5 w-14 rounded-full" />
                      </div>
                    ))}
                  </div>
                      )}
                      {displayClockIns.length === 0 && feedConnected && (
                        <div className="flex flex-col items-center justify-center py-8 text-foreground">
                          <Clock className="w-6 h-6 opacity-40 mb-1" />
                          <p className="text-[10px] font-semibold">No clock-ins yet today</p>
                        </div>
                      )}
                      {(Array.isArray(displayClockIns) ? displayClockIns : []).map((emp) => (
                        <div key={emp.user_id} className="flex items-center justify-between gap-2 p-2 hover:bg-slate-50 dark:hover:bg-slate-900/50 rounded-lg transition-colors">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center font-bold text-xs uppercase shadow-sm ${getAvatarColor(emp.full_name)}`}>
                              {emp.initials}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200 leading-tight line-clamp-2">{emp.full_name.toUpperCase()}</p>
                                {emp.is_late && (
                                  <span className="px-1 py-0.5 text-[8px] font-bold rounded bg-orange-100 text-orange-600 border border-orange-200">Late</span>
                                )}
                              </div>
                              <p className="text-[10px] text-foreground font-medium truncate">{formatDeptBranch(emp.department, emp.branch)}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Clock className="w-3.5 h-3.5 text-foreground" />
                            <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#E7F8EE] text-[#16A34A] dark:bg-emerald-950/60 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                              {emp.clock_in}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    <Button
                      variant="outline"
                      onClick={() => navigate('/hr-analytics/attendance')}
                      className="w-full mt-4 h-9 bg-card hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold border border-slate-300 dark:border-slate-700"
                    >
                      View All Attendance
                    </Button>
                  </Card>
                  </TiltKpiCard>

                  {/* Absent / Leave / Outstation Card */}
                  <TiltKpiCard>
                  <Card className="kpi-interactive-card h-full border border-slate-200 dark:border-slate-800 bg-card flex flex-col p-4 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
                    <DayCardHeader
                      title="Absent / Leave / Outstation"
                      leftExtra={
                        feedConnected
                          ? <span className="flex items-center gap-1 bg-red-500 text-white text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-widest"><span className="w-1 h-1 rounded-full bg-white animate-pulse" />LIVE</span>
                          : <span className="text-[8px] text-foreground font-bold uppercase">Connecting…</span>
                      }
                    />

                    <div className="flex-1 space-y-2 max-h-[260px] overflow-y-auto custom-scrollbar pr-0.5">
                      {displayAbsent.length === 0 && !feedConnected && (
                  <div className="space-y-2 py-2">
                    {Array.from({ length: 3 }).map((_, idx) => (
                      <div key={idx} className="flex items-center justify-between p-2 rounded-lg">
                        <div className="flex items-center gap-2.5">
                          <Skeleton className="w-8 h-8 rounded-full shrink-0" />
                          <div className="space-y-1.5">
                            <Skeleton className={`h-3.5 ${idx % 2 === 0 ? "w-32" : "w-24"} rounded`} />
                            <Skeleton className="h-2.5 w-20 rounded" />
                          </div>
                        </div>
                        <Skeleton className="h-5 w-14 rounded-full" />
                      </div>
                    ))}
                  </div>
                      )}
                      {displayAbsent.length === 0 && feedConnected && (
                        <div className="flex flex-col items-center justify-center py-8 text-foreground">
                          <CheckCircle2 className="w-6 h-6 text-emerald-500 opacity-60 mb-1" />
                          <p className="text-[10px] font-semibold">No absentees today!</p>
                        </div>
                      )}
                      {(Array.isArray(displayAbsent) ? displayAbsent : []).map((emp) => (
                        <div key={emp.user_id} className="flex items-center justify-between gap-2 p-2 hover:bg-slate-50 dark:hover:bg-slate-900/50 rounded-lg transition-colors">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center font-bold text-xs uppercase shadow-sm ${getAvatarColor(emp.full_name)}`}>
                              {emp.initials}
                            </div>
                            <div className="min-w-0">
                              <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200 leading-tight line-clamp-2">{emp.full_name.toUpperCase()}</p>
                              <p className="text-[10px] text-foreground font-medium truncate">{formatDeptBranch(emp.department, emp.branch)}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {(emp as any).status === 'companyLeave' ? (
                              <>
                                <CalendarDays className="w-3.5 h-3.5 text-purple-400" />
                                <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F3EBFE] text-[#9333EA] dark:bg-purple-950/60 dark:text-purple-400 whitespace-nowrap">Company Leave</span>
                              </>
                            ) : (emp as any).status === 'outstation' ? (
                              <>
                                <Plane className="w-3.5 h-3.5 text-pink-400" />
                                <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FCEBF5] text-[#DB2777] dark:bg-pink-950/60 dark:text-pink-400 whitespace-nowrap">Outstation</span>
                              </>
                            ) : (emp as any).status === 'leave' || (emp as any).status === 'onLeave' ? (
                              <>
                                <CalendarDays className="w-3.5 h-3.5 text-blue-400" />
                                <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EBF3FE] text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400 whitespace-nowrap">Leave</span>
                              </>
                            ) : (
                              <>
                                <XCircle className="w-3.5 h-3.5 text-red-400" />
                                <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FDECEB] text-[#E70D0D] dark:bg-red-950/60 dark:text-red-400 whitespace-nowrap">Absent</span>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <Button
                      variant="outline"
                      onClick={() => navigate('/hr-analytics/attendance')}
                      className="w-full mt-4 h-9 bg-card hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold border border-slate-300 dark:border-slate-700"
                    >
                      View All Attendance
                    </Button>
                  </Card>
                  </TiltKpiCard>
                            {/* 3. Leave Monitoring */}
          <TiltKpiCard className="col-span-1">
          <Card className="kpi-interactive-card h-full border border-slate-200 dark:border-slate-800 bg-card rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <DayCardHeader title="Leave Monitoring" wrapperClassName="px-5 pt-5" />
            <CardContent className="px-4 sm:px-5 pb-4 sm:pb-5 pt-0">
              <div className="flex flex-col gap-3">
                <div 
                  onClick={() => navigate("/leave/admin?tab=pending")}
                  className="flex items-center justify-between p-4 bg-slate-50/80 dark:bg-slate-900/60 hover:bg-[#942392]/5 border border-slate-100 dark:border-slate-800/80 hover:border-[#942392]/20 rounded-lg transition-all duration-300 cursor-pointer group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-lg bg-yellow-100/50 dark:bg-yellow-950/40 flex items-center justify-center transition-transform group-hover:scale-110 duration-300">
                      <Clock className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
                    </div>
                    <div>
                      <p className="text-base font-bold text-slate-900 dark:text-white tracking-tight group-hover:text-[#942392] transition-colors">Pending Requests</p>
                      <p className="text-xs text-foreground font-medium">Awaiting Approval</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-2xl font-bold text-slate-700 dark:text-slate-100">{data.leaveMonitoring.pendingApproval}</span>
                    <ChevronRight className="w-5 h-5 text-foreground group-hover:text-[#942392] group-hover:translate-x-1 transition-all duration-300" />
                  </div>
                </div>

                <div 
                  onClick={() => navigate(`/leave/admin?tab=approved&month=${month}&year=${year}`)}
                  className="flex items-center justify-between p-4 bg-slate-50/80 dark:bg-slate-900/60 hover:bg-[#942392]/5 border border-slate-100 dark:border-slate-800/80 hover:border-[#942392]/20 rounded-lg transition-all duration-300 cursor-pointer group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-lg bg-emerald-100/50 dark:bg-emerald-950/40 flex items-center justify-center transition-transform group-hover:scale-110 duration-300">
                      <FileCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <div>
                      <p className="text-base font-bold text-slate-900 dark:text-white tracking-tight group-hover:text-[#942392] transition-colors">Approved Leave</p>
                      <p className="text-xs text-foreground font-medium">{viewMode === 'day' ? 'This Month' : (month === 'all' ? year : new Date(parseInt(year), parseInt(month) - 1).toLocaleString('en-US', {month: 'short', year: 'numeric'}))}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-2xl font-bold text-slate-700 dark:text-slate-100">{data.leaveMonitoring.approvedThisMonth}</span>
                    <ChevronRight className="w-5 h-5 text-foreground group-hover:text-[#942392] group-hover:translate-x-1 transition-all duration-300" />
                  </div>
                </div>

                <div 
                  onClick={() => navigate(`/leave/admin?tab=approved&month=${month}&year=${year}`)}
                  className="flex items-center justify-between p-4 bg-slate-50/80 dark:bg-slate-900/60 hover:bg-[#942392]/5 border border-slate-100 dark:border-slate-800/80 hover:border-[#942392]/20 rounded-lg transition-all duration-300 cursor-pointer group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-lg bg-blue-100/50 dark:bg-blue-950/40 flex items-center justify-center transition-transform group-hover:scale-110 duration-300">
                      <Users className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                    </div>
                    <div>
                      <p className="text-base font-bold text-slate-900 dark:text-white tracking-tight group-hover:text-[#942392] transition-colors">Staff on Leave</p>
                      <p className="text-xs text-foreground font-medium">Out of Office (Today)</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-2xl font-bold text-slate-700 dark:text-slate-100">{data.leaveMonitoring.staffOnLeaveToday}</span>
                    <ChevronRight className="w-5 h-5 text-foreground group-hover:text-[#942392] group-hover:translate-x-1 transition-all duration-300" />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
          </TiltKpiCard>
                  </div>
                );
              })()}

        {/* BOTTOM SECTION: LIVE CARDS */}
        {isAdminRole && (
          <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">

          {/* Card 1: Absent / Leave / Outstation — 50% width */}
          <TiltKpiCard>
          <Card className="kpi-interactive-card h-full border border-slate-200 dark:border-slate-800 bg-card flex flex-col p-4 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <DayCardHeader
              title="Absent / Leave / Outstation"
              leftExtra={
                feedConnected
                  ? <span className="flex items-center gap-1 bg-red-500 text-white text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-widest"><span className="w-1 h-1 rounded-full bg-card animate-pulse" />LIVE</span>
                  : <span className="text-[8px] text-foreground font-bold uppercase">Connecting…</span>
              }
            />

            <div className="flex-1 space-y-2 max-h-[260px] overflow-y-auto custom-scrollbar pr-0.5">
              {absentList.length === 0 && !feedConnected && (
                <div className="space-y-3 py-2">
                  {Array.from({ length: 3 }).map((_, idx) => (
                    <div key={idx} className="flex items-center justify-between p-2 rounded-lg">
                      <div className="flex items-center gap-2.5">
                        <Skeleton className="w-8 h-8 rounded-full shrink-0" />
                        <div className="space-y-1.5">
                          <Skeleton className={`h-3.5 ${idx % 2 === 0 ? 'w-32' : 'w-24'} rounded`} />
                          <Skeleton className="h-2.5 w-20 rounded" />
                        </div>
                      </div>
                      <Skeleton className="h-5 w-14 rounded-full" />
                    </div>
                  ))}
                </div>
              )}
              {absentList.length === 0 && feedConnected && (
                <div className="flex flex-col items-center justify-center py-8 text-foreground">
                  <CheckCircle2 className="w-6 h-6 text-emerald-500 opacity-60 mb-1" />
                  <p className="text-[10px] font-semibold">No absentees today!</p>
                </div>
              )}
              {(Array.isArray(absentList) ? absentList : []).map((emp) => (
                <div key={emp.user_id} className="flex items-center justify-between gap-2 p-2 hover:bg-slate-50 dark:hover:bg-slate-900/50 rounded-lg transition-colors">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center font-bold text-xs uppercase shadow-sm ${getAvatarColor(emp.full_name)}`}>
                      {emp.initials}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200 leading-tight line-clamp-2">{emp.full_name.toUpperCase()}</p>
                      </div>
                      <p className="text-[10px] text-foreground font-medium truncate">{formatDeptBranch(emp.department, emp.branch)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {(emp as any).status === 'companyLeave' ? (
                      <>
                        <CalendarDays className="w-3.5 h-3.5 text-purple-400" />
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F3EBFE] text-[#9333EA] dark:bg-purple-950/60 dark:text-purple-400 whitespace-nowrap">Company Leave</span>
                      </>
                    ) : (emp as any).status === 'outstation' ? (
                      <>
                        <Plane className="w-3.5 h-3.5 text-pink-400" />
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FCEBF5] text-[#DB2777] dark:bg-pink-950/60 dark:text-pink-400 whitespace-nowrap">Outstation</span>
                      </>
                    ) : (emp as any).status === 'leave' || (emp as any).status === 'onLeave' ? (
                      <>
                        <CalendarDays className="w-3.5 h-3.5 text-blue-400" />
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EBF3FE] text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400 whitespace-nowrap">Leave</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-3.5 h-3.5 text-red-400" />
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FDECEB] text-[#E70D0D] dark:bg-red-950/60 dark:text-red-400 whitespace-nowrap">Absent</span>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <Button
              variant="outline"
              onClick={() => navigate('/hr-analytics/attendance#employee-absenteeism')}
              className="w-full mt-4 h-9 bg-card hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold border border-slate-300 dark:border-slate-700"
            >
              View All Attendance
            </Button>
          </Card>
          </TiltKpiCard>

          {/* Card 2: Clock-In/Out — 50% width */}
          <TiltKpiCard>
          <Card className="kpi-interactive-card h-full border border-slate-200 dark:border-slate-800 bg-card flex flex-col p-4 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <DayCardHeader
              title="Clock-In/Out"
              leftExtra={
                feedConnected
                  ? <span className="flex items-center gap-1 bg-red-500 text-white text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-widest"><span className="w-1 h-1 rounded-full bg-card animate-pulse" />LIVE</span>
                  : <span className="text-[8px] text-foreground font-bold uppercase">Connecting…</span>
              }
            />

            {/* allClockIns = on-time + late merged, sorted by clock_in */}
            {(() => {
              const allClockIns = [...clockInOut, ...lateList].sort((a, b) =>
                (a.clock_in || '').localeCompare(b.clock_in || '')
              );
              const displayClockIns = allClockIns;
              return (
                <div className="flex-1 space-y-2 max-h-[260px] overflow-y-auto custom-scrollbar pr-0.5">
                  {displayClockIns.length === 0 && !feedConnected && (
                    <div className="space-y-3 py-2">
                      {Array.from({ length: 3 }).map((_, idx) => (
                        <div key={idx} className="flex items-center justify-between p-2 rounded-lg">
                          <div className="flex items-center gap-2.5">
                            <Skeleton className="w-8 h-8 rounded-full shrink-0" />
                            <div className="space-y-1.5">
                              <Skeleton className={`h-3.5 ${idx % 2 === 0 ? 'w-32' : 'w-24'} rounded`} />
                              <Skeleton className="h-2.5 w-20 rounded" />
                            </div>
                          </div>
                          <Skeleton className="h-5 w-14 rounded-full" />
                        </div>
                      ))}
                    </div>
                  )}
                  {displayClockIns.length === 0 && feedConnected && (
                    <div className="flex flex-col items-center justify-center py-8 text-foreground">
                      <Clock className="w-6 h-6 opacity-40 mb-1" />
                      <p className="text-[10px] font-semibold">No clock-ins yet today</p>
                    </div>
                  )}
                  {(Array.isArray(displayClockIns) ? displayClockIns : []).map((emp) => (
                    <div key={emp.user_id} className="flex items-center justify-between gap-2 p-2 hover:bg-slate-50 dark:hover:bg-slate-900/50 rounded-lg transition-colors">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center font-bold text-xs uppercase shadow-sm ${getAvatarColor(emp.full_name)}`}>
                          {emp.initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200 leading-tight line-clamp-2">{emp.full_name.toUpperCase()}</p>
                            {emp.is_late && (
                              <span className="px-1 py-0.5 text-[8px] font-bold rounded bg-orange-100 text-orange-600 border border-orange-200">Late</span>
                            )}
                          </div>
                          <p className="text-[10px] text-foreground font-medium truncate">{formatDeptBranch(emp.department, emp.branch)}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Clock className="w-3.5 h-3.5 text-foreground" />
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#E7F8EE] text-[#16A34A] dark:bg-emerald-950/60 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                          {emp.clock_in}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}

            <Button
              variant="outline"
              onClick={() => navigate('/hr-analytics/attendance#admin-attendance')}
              className="w-full mt-4 h-9 bg-card hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold border border-slate-300 dark:border-slate-700"
            >
              View All Attendance
            </Button>
          </Card>
          </TiltKpiCard>

          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">

            <div className="flex flex-col gap-6">
              {/* Card: Active Outstation */}
              <TiltKpiCard fillHeight={false}>
              <Card className="kpi-interactive-card border border-slate-200 dark:border-slate-800 bg-card flex flex-col p-4 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
                <DayCardHeader
                  title="Active Outstation"
                  leftExtra={
                    feedConnected
                      ? <span className="flex items-center gap-1 bg-pink-500 text-white text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-widest"><span className="w-1 h-1 rounded-full bg-card animate-pulse" />LIVE</span>
                      : <span className="text-[8px] text-foreground font-bold uppercase">Connecting…</span>
                  }
                />
                
                <div className="flex-1 space-y-4 max-h-[300px] overflow-y-auto custom-scrollbar pr-0.5">
                  {activeOutstationList.length === 0 && !feedConnected && (
                    <div className="space-y-3 py-2">
                      {Array.from({ length: 3 }).map((_, idx) => (
                        <div key={idx} className="flex items-center justify-between p-2 rounded-lg">
                          <div className="flex items-center gap-2.5">
                            <Skeleton className="w-8 h-8 rounded-full shrink-0" />
                            <div className="space-y-1.5">
                              <Skeleton className={`h-3.5 ${idx % 2 === 0 ? 'w-32' : 'w-24'} rounded`} />
                              <Skeleton className="h-2.5 w-20 rounded" />
                            </div>
                          </div>
                          <Skeleton className="h-5 w-14 rounded" />
                        </div>
                      ))}
                    </div>
                  )}
                  {activeOutstationList.length === 0 && feedConnected && (
                    <div className="flex flex-col items-center justify-center py-8 text-foreground">
                      <Plane className="w-6 h-6 opacity-40 mb-1" />
                      <p className="text-[10px] font-semibold">No active outstations today.</p>
                    </div>
                  )}
                  {(Array.isArray(activeOutstationList) ? activeOutstationList : []).map((item, idx) => {
                    const borderColors = ['border-purple-500', 'border-indigo-500', 'border-blue-500', 'border-sky-500'];
                    const borderColor = borderColors[idx % borderColors.length];
                    const displayEmps = item.employees.slice(0, 3);
                    const extraCount = Math.max(0, item.employees.length - 3);
                    
                    const formatDate = (ds: string) => {
                      if (!ds) return "";
                      const d = new Date(ds);
                      return d.toLocaleDateString("en-MY", { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
                    };
                    let dateDisplay = "";
                    if (item.startDate) {
                      const sd = formatDate(item.startDate);
                      const ed = item.endDate ? formatDate(item.endDate) : sd;
                      dateDisplay = sd === ed ? sd : `${sd} - ${ed}`;
                    }

                    const days = Math.ceil((new Date(item.endDate || item.startDate).getTime() - new Date(item.startDate).getTime()) / (1000 * 3600 * 24)) + 1;

                    return (
                      <div key={item.id} onClick={() => navigate("/outstation")} className={`border-l-4 ${borderColor} pl-3 py-1 space-y-2 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/50 rounded-r-lg transition-colors`}>
                        <div className="flex items-start justify-between">
                          <div>
                            <p className="text-xs font-bold text-slate-800 dark:text-slate-200">{item.title}</p>
                            <div className="mt-1 space-y-0.5">
                              {dateDisplay && (
                                <p className="text-[10px] text-foreground font-medium flex items-center gap-1">
                                  <CalendarDays className="w-3 h-3 text-foreground shrink-0" /> {dateDisplay}
                                </p>
                              )}
                              <p className="text-[10px] text-foreground font-medium flex items-center gap-1">
                                <Clock className="w-3 h-3 text-foreground shrink-0" /> {days} Day{days === 1 ? '' : 's'} Total
                              </p>
                              {item.destination && item.title !== item.destination && (
                                <p className="text-[10px] text-foreground font-medium flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-foreground shrink-0" /> {item.destination}
                                </p>
                              )}
                              {item.title === item.destination && (
                                <p className="text-[10px] text-foreground font-medium flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-foreground shrink-0" /> {item.destination}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-col items-end">
                            <div className="flex -space-x-1.5 mt-0.5">
                              {(Array.isArray(displayEmps) ? displayEmps : []).map((e: any, eIdx: number) => (
                                <div key={eIdx} title={e.name} className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[8px] uppercase shadow-sm border-2 border-white dark:border-card ${getAvatarColor(e.name)}`}>
                                  {e.initials}
                                </div>
                              ))}
                              {extraCount > 0 && (
                                <div className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center font-bold text-[8px] shadow-sm border-2 border-white dark:border-card">
                                  +{extraCount}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
              </TiltKpiCard>

          {/* Card 4: Pending Approvals — LIVE SSE */}
          <TiltKpiCard fillHeight={false}>
          <Card className="kpi-interactive-card border border-slate-200 dark:border-slate-800 bg-card flex flex-col p-4 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <DayCardHeader
              title="Pending Approvals"
              leftExtra={
                pendingApprovalsList.length > 0 && (
                  <span className="px-1.5 py-0.5 text-[8px] font-black bg-amber-500 text-white rounded">{pendingApprovalsList.length}</span>
                )
              }
              rightExtra={
                <Button
                  onClick={() => navigate("/leave/admin?tab=pending")}
                  variant="outline"
                  className="h-7 px-2.5 text-[10px] font-bold border border-slate-300 dark:border-slate-700 bg-card text-slate-600 dark:text-slate-300 rounded shrink-0"
                >
                  View All
                </Button>
              }
            />

            <div className="flex-1 space-y-3 max-h-[300px] overflow-y-auto custom-scrollbar pr-0.5">
              {pendingApprovalsList.length === 0 && !feedConnected && (
                <div className="space-y-3 py-2">
                  {Array.from({ length: 2 }).map((_, idx) => (
                    <div key={idx} className="p-3 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                      <Skeleton className="h-4 w-36 rounded" />
                      <Skeleton className="h-3 w-48 rounded" />
                    </div>
                  ))}
                </div>
              )}
              {pendingApprovalsList.length === 0 && feedConnected ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-8 text-foreground">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500 opacity-60 mb-2" />
                  <p className="text-xs font-bold uppercase tracking-wider">All caught up!</p>
                  <p className="text-[10px] mt-0.5">No pending approvals remaining.</p>
                </div>
              ) : (
                (Array.isArray(pendingApprovalsList) ? pendingApprovalsList : []).map((item) => {
                  const { canApprove, displayStatus, statusBadgeClass } = getApprovalState(role, item.status, item);
                  return (
                    <div key={item.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-3 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/50 dark:bg-slate-900/30 transition-all gap-3">
                      <div className="flex items-start gap-2.5">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs uppercase shadow-sm shrink-0 mt-0.5 ${getAvatarColor(item.name)}`}>
                          {item.initials}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-800 dark:text-slate-200 leading-tight">{item.name}</p>
                          <p className="text-[10px] text-foreground font-medium mt-1 flex items-center gap-1.5">
                            <CalendarDays className="w-3 h-3 text-foreground" /> {((item.leave_type === 'Replacement Leave' || item.leave_type === 'Cuti Ganti') && item.dates ? item.dates.replace(' - ', ' and ') : item.dates)} <span className="text-slate-300">|</span> <span className="text-[#ff5b37] font-semibold">{item.days}</span>
                          </p>
                          <p className="text-[10px] text-foreground font-medium mt-0.5">
                            Reason: {
                                (() => {
                                  if (!item.reason) return "-";
                                  const prefix = "[CUTI_GANTI_DATA:";
                                  if (item.reason.includes(prefix)) {
                                    try {
                                      const startIndex = item.reason.indexOf(prefix);
                                      const endIndex = item.reason.lastIndexOf("]");
                                      const jsonStr = item.reason.substring(startIndex + prefix.length, endIndex);
                                      const data = JSON.parse(jsonStr);
                                      if (Array.isArray(data) && data.length > 0) {
                                        let text = item.reason.substring(0, startIndex).trim();
                                        const details = data.map(d => d.keterangan || "-").filter(Boolean).join(", ");
                                        return "Replacement Leave (" + details + ")" + (text ? " - " + text : "");
                                      }
                                    } catch (e) {}
                                  }
                                  return item.reason;
                                })()
                              }
                          </p>
                        </div>
                      </div>
                      
                      <div className="flex sm:flex-col gap-1.5 self-end sm:self-center shrink-0 items-end sm:items-center">
                        {canApprove ? (
                          <>
                            <button
                              onClick={() => handleApproveLeave(item.id)}
                              className="px-3 py-1 text-[10px] font-bold rounded bg-[#ff5b37] hover:bg-[#e04f2e] text-white transition-colors"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => handleDeclineLeave(item.id)}
                              className="px-3 py-1 text-[10px] font-bold rounded border border-[#ff5b37] text-[#ff5b37] hover:bg-[#ff5b37]/5 transition-colors"
                            >
                              Decline
                            </button>
                          </>
                        ) : (
                          <span className={`px-2.5 py-1.5 rounded-md text-[10px] font-black tracking-wider uppercase text-center border ${statusBadgeClass}`}>
                            {displayStatus}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
          </TiltKpiCard>
          </div>

          {/* Card 4: Upcoming Outstation */}
          <TiltKpiCard fillHeight={false}>
          <Card className="kpi-interactive-card border border-slate-200 dark:border-slate-800 bg-card flex flex-col p-4 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <DayCardHeader title="Upcoming Outstation" />
            
            <div className="flex-1 space-y-4 max-h-[300px] overflow-y-auto custom-scrollbar pr-0.5">
              {upcomingOutstationList.length === 0 && !feedConnected && (
                <div className="space-y-3 py-2">
                  {Array.from({ length: 3 }).map((_, idx) => (
                    <div key={idx} className="flex items-center justify-between p-2 rounded-lg">
                      <div className="flex items-center gap-2.5">
                        <Skeleton className="w-8 h-8 rounded-full shrink-0" />
                        <div className="space-y-1.5">
                          <Skeleton className={`h-3.5 ${idx % 2 === 0 ? 'w-32' : 'w-24'} rounded`} />
                          <Skeleton className="h-2.5 w-20 rounded" />
                        </div>
                      </div>
                      <Skeleton className="h-5 w-14 rounded" />
                    </div>
                  ))}
                </div>
              )}
              {upcomingOutstationList.length === 0 && feedConnected && (
                <div className="flex flex-col items-center justify-center py-8 text-foreground">
                  <Plane className="w-6 h-6 opacity-40 mb-1" />
                  <p className="text-[10px] font-semibold">No upcoming outstations today!</p>
                </div>
              )}
              {(Array.isArray(upcomingOutstationList) ? upcomingOutstationList : []).map((item, idx) => {
                const borderColors = ['border-orange-500', 'border-cyan-500', 'border-pink-500', 'border-emerald-500'];
                const borderColor = borderColors[idx % borderColors.length];
                const displayEmps = item.employees.slice(0, 3);
                const extraCount = item.employees.length - 3;
                
                const formatDate = (ds: string) => {
                  if (!ds) return "";
                  const d = new Date(ds);
                  return d.toLocaleDateString("en-MY", { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
                };
                let dateDisplay = "";
                if (item.startDate) {
                  const sd = formatDate(item.startDate);
                  const ed = item.endDate ? formatDate(item.endDate) : sd;
                  dateDisplay = sd === ed ? sd : `${sd} - ${ed}`;
                }

                return (
                  <div key={item.id} className={`border-l-4 ${borderColor} pl-3 py-1 space-y-2`}>
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200">{item.title}</p>
                        <div className="mt-1 space-y-0.5">
                          {dateDisplay && (
                            <p className="text-[10px] text-foreground font-medium flex items-center gap-1">
                              <CalendarDays className="w-3 h-3 text-foreground shrink-0" /> {dateDisplay}
                            </p>
                          )}
                          <p className="text-[10px] text-foreground font-medium flex items-center gap-1">
                            <Clock className="w-3 h-3 text-foreground shrink-0" /> {item.time}
                          </p>
                          {item.destination && item.title !== item.destination && (
                            <p className="text-[10px] text-foreground font-medium flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-foreground shrink-0" /> {item.destination}
                            </p>
                          )}
                          {item.title === item.destination && (
                            <p className="text-[10px] text-foreground font-medium flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-foreground shrink-0" /> {item.destination}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex -space-x-1.5">
                        {(Array.isArray(displayEmps) ? displayEmps : []).map((e: any, i: number) => (
                          <div key={i} title={e.name} className={`w-5 h-5 rounded-full border border-white dark:border-slate-800 text-[8px] font-bold flex items-center justify-center shadow-sm ${getAvatarColor(e.name)}`}>
                            {e.initials}
                          </div>
                        ))}
                        {extraCount > 0 && (
                          <div className="w-5 h-5 rounded-full bg-indigo-500 border border-white dark:border-slate-800 text-[8px] font-bold text-white flex items-center justify-center shadow-sm">
                            +{extraCount}
                          </div>
                        )}
                      </div>
                    </div>

                  </div>
                );
              })}
            </div>
            
            <button onClick={() => navigate('/outstation/assignment')} className="text-xs font-semibold text-[#942392] hover:text-[#5c0073] text-center mt-4 flex items-center justify-center gap-1 w-full pt-2 border-t border-slate-100 dark:border-slate-800">
              View All <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </Card>
          </TiltKpiCard>

          </div>
          </>
        )}
        </div>
        ) : (
          <MonthViewDashboard data={data} branches={branches} clockInOut={clockInOut} absentList={absentList} tempAssignments={tempAssignments} outstationAssignments={outstationAssignments} upcomingOutstationList={upcomingOutstationList} outstationSummary={outstationSummary} feedConnected={feedConnected} liveMonthlyComp={liveMonthlyComp} liveHrAlerts={liveHrAlerts} liveLeaveTrend={liveLeaveTrend} month={month} year={year} day={day} liveWeeklyAttendanceTrend={liveWeeklyAttendanceTrend} trendLoading={trendLoading} trendWeekStart={trendWeekStart} setTrendWeekStart={setTrendWeekStart} weeklyTrendMetrics={weeklyTrendMetrics} onEmployeeClick={(id: string) => setSelectedStaffId(id)} viewMode={viewMode} />
        )}
  
      <StaffProfileDialog 
        employeeId={selectedStaffId} 
        isOpen={!!selectedStaffId} 
        onClose={() => setSelectedStaffId(null)} 
      />
    </div>
  );
}
function MonthViewDashboard({ data, branches = [], clockInOut, lateList, absentList, tempAssignments, outstationAssignments, upcomingOutstationList, pendingApprovalsList, feedConnected, outstationSummary, liveMonthlyComp, liveHrAlerts, liveLeaveTrend, month, year, day, liveWeeklyAttendanceTrend, trendLoading, trendWeekStart, setTrendWeekStart, weeklyTrendMetrics, onEmployeeClick, viewMode }: any) {
    const [selectedRegion, setSelectedRegion] = useState<string>('All Regions');
  const navigate = useNavigate();
  const { role: currentRole } = useRole();
  // HR Alerts and Workforce Movement hidden for HOD, Branch Leader, Operation Manager, Managing Director
  const isAdminOnly = ['head_of_department', 'hod', 'branch_leader', 'operation_manager', 'managing_director', 'md'].includes((currentRole || '').toLowerCase());
  const topKpi = data.topKpi || {};
  const monthlyComp = data.monthlyComparison || { attendance: {}, lateArrivals: {}, absences: {}, leaveRequests: {}, outstation: {} };
  
  let hrAlerts = data.hrAlerts ? [...data.hrAlerts] : [];
  if (feedConnected && pendingApprovalsList) {
    hrAlerts = hrAlerts.filter((a:any) => !a.title.toLowerCase().includes('leave request'));
    if (pendingApprovalsList.length > 0) {
      hrAlerts.unshift({
        title: `${pendingApprovalsList.length} Leave Request${pendingApprovalsList.length > 1 ? 's' : ''}`,
        description: 'Awaiting Approval (LIVE)',
        type: 'info'
      });
    }
  }
  const outstation = data.outstationAnalytics || { popularRoutes: [] };
  const computedOutstation = useMemo(() => {
    if (!Array.isArray(outstationAssignments) || outstationAssignments.length === 0) return null;
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
    const groups: Record<string, { eventName: string; destination: string; startDate: string; endDate: string; status: string; assignments: any[] }> = {};
    outstationAssignments.forEach((a: any) => {
      const rawName = (a.project && a.project.trim() !== '-' && a.project.trim() !== '')
        ? a.project.trim()
        : (a.meeting_title && a.meeting_title.trim() !== '-' && a.meeting_title.trim() !== '')
        ? a.meeting_title.trim()
        : (a.purpose && a.purpose.trim() !== '-' && a.purpose.trim() !== '')
        ? a.purpose.trim()
        : (a.destination ? `Trip to ${a.destination}` : 'General Event');
      const dest = (a.destination || '').trim();
      const sDate = a.start_date ? String(a.start_date).slice(0, 10) : '';
      const eDate = a.end_date ? String(a.end_date).slice(0, 10) : '';
      const key = `${rawName}:::${dest}:::${sDate}:::${eDate}`;
      if (!groups[key]) {
        groups[key] = { eventName: rawName, destination: dest, startDate: sDate, endDate: eDate, status: 'Upcoming', assignments: [] };
      }
      const g = groups[key];
      g.assignments.push(a);
      if (sDate && (!g.startDate || sDate < g.startDate)) g.startDate = sDate;
      if (eDate && (!g.endDate || eDate > g.endDate)) g.endDate = eDate;
    });

    const allEvents = Object.values(groups).map(g => {
      const s = g.startDate || today;
      const e = g.endDate || today;
      const allCancelled = g.assignments.length > 0 && g.assignments.every(a => a.status === 'Cancelled');
      let status = 'Upcoming';
      if (allCancelled) status = 'Cancelled';
      else if (today > e) status = 'Completed';
      else if (today >= s && today <= e) status = 'Active';
      else status = 'Upcoming';
      return { ...g, status };
    });

    const mNum = Number(month);
    const yNum = Number(year);
    const monthPrefix = `${yNum}-${String(mNum).padStart(2, '0')}`;
    const monthStart = `${monthPrefix}-01`;
    const daysInM = new Date(yNum, mNum, 0).getDate();
    const monthEnd = `${monthPrefix}-${String(daysInM).padStart(2, '0')}`;

    const monthEvents = allEvents.filter(ev => {
      const s = ev.startDate;
      const e = ev.endDate || ev.startDate;
      return (s >= monthStart && s <= monthEnd) || (e >= monthStart && e <= monthEnd) || (s <= monthStart && e >= monthEnd);
    });

    const completed = monthEvents.filter(ev => ev.status === 'Completed').length;
    const upcoming = monthEvents.filter(ev => ev.status === 'Upcoming' || ev.status === 'Active').length;
    const cancelled = monthEvents.filter(ev => ev.status === 'Cancelled').length;
    const upcomingEvents = allEvents
      .filter(ev => ev.status === 'Upcoming')
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
      .map(ev => ev.eventName);

    return { completed, upcoming, cancelled, upcomingEvents };
  }, [outstationAssignments, month, year]);
  const leave = data.leaveAnalytics || {};
  const movement = data.workforceMovement || {};
  
  const rawBranchMetrics = data.branchMetrics || [];
  const regionMap: Record<string, string> = {
    'AOR': 'Northern', 'Alor Setar': 'Northern', 'BTM': 'Northern', 'Bertam': 'Northern', 'IPH': 'Northern', 'Ipoh': 'Northern', 'KKS': 'Northern', 'Kuala Kangsar': 'Northern', 'MJG': 'Northern', 'Manjung': 'Northern',
    'HQ': 'Central', 'Rayhar HQ': 'Central', 'BBB': 'Central', 'Bandar Baru Bangi': 'Central', 'SHA': 'Central', 'Shah Alam': 'Central', 'KUL': 'Central', 'Kuala Lumpur': 'Central',
    'BPT': 'Southern', 'Batu Pahat': 'Southern', 'JHB': 'Southern', 'Johor Bahru': 'Southern', 'MLK': 'Southern', 'Melaka': 'Southern', 'SNS': 'Southern', 'Seremban': 'Southern',
    'KMM': 'East Coast', 'Kemaman': 'East Coast', 'CNH': 'East Coast', 'Cheneh': 'East Coast', 'DGN': 'East Coast', 'Dungun': 'East Coast', 'JTH': 'East Coast', 'Jertih': 'East Coast', 'KBG': 'East Coast', 'Kuala Berang': 'East Coast', 'TGG': 'East Coast', 'Kuala Terengganu': 'East Coast', 'KBR': 'East Coast', 'Kota Bharu': 'East Coast', 'MZM': 'East Coast', 'Muadzam Shah': 'East Coast', 'RMP': 'East Coast', 'Rompin': 'East Coast',
    'TWU': 'East Malaysia', 'Tawau': 'East Malaysia', 'RRR': 'East Coast'
  };
  const regionOrder = ['Central', 'Northern', 'Southern', 'East Coast', 'East Malaysia'];
  
  const FULL_BRANCH_NAMES: Record<string, string> = {
    "RMP": "RMP - Rompin", "CNH": "CNH - Cheneh", "KMM": "KMM - Kemaman", "IPH": "IPH - Ipoh",
    "TGG": "TGG - Kuala Terengganu", "AOR": "AOR - Alor Setar", "DGN": "DGN - Dungun",
    "KBR": "KBR - Kota Bharu", "JTH": "JTH - Jertih", "KBG": "KBG - Kuala Berang",
    "MZM": "MZM - Muadzam Shah", "TWU": "TWU - Tawau", "BTM": "BTM - Bertam",
    "KKS": "KKS - Kuala Kangsar", "MJG": "MJG - Manjung", "MLK": "MLK - Melaka",
    "SNS": "SNS - Seremban", "JHB": "JHB - Johor Bahru", "BPT": "BPT - Batu Pahat",
    "BBB": "BBB - Bandar Baru Bangi", "SHA": "SHA - Shah Alam", "KUL": "KUL - Kuala Lumpur",
    "HQ": "HQ"
  };

  const getBranchDisplayName = (code: string) => {
    if (!code) return '';
    if (FULL_BRANCH_NAMES[code]) return FULL_BRANCH_NAMES[code];
    if (BRANCH_NAMES[code]) return BRANCH_NAMES[code];
    const found = Array.isArray(branches) ? branches.find((b: any) => b.code === code || b.name === code) : null;
    if (found?.name) {
      return `${found.code || code} - ${toProperCase(found.name)}`;
    }
    return code;
  };

  

  const liveBranchRanking = useMemo(() => {
    const listSource = (Array.isArray(rawBranchMetrics) ? rawBranchMetrics : []).map((b:any) => ({ branch: b.name, totalEmployees: b.count || 0 }));
    
    const activeTempOnDate = (Array.isArray(tempAssignments) ? tempAssignments : []).filter((a: any) => {
      if (a.status !== 'Active') return false;
      const sd = new Date(a.start_date);
      const ed = new Date(a.end_date);
      const safeMonth = month === 'all' ? new Date().getMonth() : parseInt(month as string) - 1;
      const selDateObj = new Date(parseInt(year as string), safeMonth, parseInt(day as string));
      sd.setHours(0,0,0,0);
      ed.setHours(0,0,0,0);
      selDateObj.setHours(0,0,0,0);
      
      if (month === 'all') {
          return sd.getFullYear() <= parseInt(year as string) && ed.getFullYear() >= parseInt(year as string);
      }
      return selDateObj >= sd && selDateObj <= ed;
    }).map((a: any) => {
      const rawLoc = a.temp_branch || a.location;
      const normLoc = rawLoc ? rawLoc.split('-')[0].trim() : rawLoc;
      return {
        ...a,
        location: normLoc,
        temp_branch_normalized: normLoc
      };
    });

    activeTempOnDate.forEach((a: any) => {
       if (a.location && !listSource.find((b:any) => b.branch === a.location)) {
           if (currentRole !== "branch_leader") {
               listSource.push({ branch: a.location, totalEmployees: 0 });
           }
       }
    });

    return listSource
      .map((b:any) => {
        const permanentStaffCount = b.totalEmployees || 0;
        
        const temporaryOut = activeTempOnDate.filter((a: any) => {
            const pb = a.primary_branch === 'HQ' ? 'HQ' : (a.primary_branch || '');
            return pb === b.branch && a.location !== b.branch;
        }).length;
        
        const temporaryIn = activeTempOnDate.filter((a: any) => {
            const pb = a.primary_branch === 'HQ' ? 'HQ' : (a.primary_branch || '');
            return pb !== b.branch && a.location === b.branch;
        }).length;
        
        const expectedWorkforce = Math.max(0, permanentStaffCount - temporaryOut) + temporaryIn;

        const activePermanent = (Array.isArray(clockInOut) ? clockInOut : []).filter((emp:any) => emp.branch === b.branch && (!emp.temp_branch || emp.temp_branch === b.branch));
        const activeTemporary = (Array.isArray(clockInOut) ? clockInOut : []).filter((emp:any) => emp.branch !== b.branch && emp.temp_branch === b.branch);
        
        const isEmpOnTime = (emp: any) =>
          emp.status === 'Present (On Time)' ||
          emp.status === 'Present' ||
          emp.status_clock_in === 'Present (On Time)' ||
          ((emp.status === 'Missing Clock-Out' || emp.missing_clock_out || Boolean(emp.clock_in)) && !emp.is_late && emp.status !== 'Present (Late)' && emp.status_clock_in !== 'Present (Late)');

        const isEmpLate = (emp: any) =>
          emp.status === 'Present (Late)' ||
          emp.status_clock_in === 'Present (Late)' ||
          ((emp.status === 'Missing Clock-Out' || emp.missing_clock_out || Boolean(emp.clock_in)) && Boolean(emp.is_late));

        const isEmpPresent = (emp: any) => isEmpOnTime(emp) || isEmpLate(emp);

        const presentOnTime = activePermanent.filter(isEmpOnTime).length;
        const presentLate = activePermanent.filter(isEmpLate).length;
        const onLeave = activePermanent.filter((emp:any) => !isEmpPresent(emp) && (emp.status === 'On Leave' || emp.status === 'Approved Leave')).length;
        const companyLeave = activePermanent.filter((emp:any) => !isEmpPresent(emp) && emp.status === 'Company Leave').length;
        const outstation = activePermanent.filter((emp:any) => emp.status === 'Outstation' || emp.status_clock_in === 'Outstation').length;
        
        const tempPresent = activeTemporary.filter(isEmpOnTime).length;
        const tempLate = activeTemporary.filter(isEmpLate).length;
        const tempOnLeave = activeTemporary.filter((emp:any) => !isEmpPresent(emp) && (emp.status === 'On Leave' || emp.status === 'Approved Leave')).length;
        const tempCompanyLeave = activeTemporary.filter((emp:any) => !isEmpPresent(emp) && emp.status === 'Company Leave').length;
        const tempOutstation = activeTemporary.filter((emp:any) => emp.status === 'Outstation' || emp.status_clock_in === 'Outstation').length;

        const isFutureDateForBranch =
          viewMode === 'day' &&
          format(
            new Date(
              year ? parseInt(String(year), 10) : new Date().getFullYear(),
              (month ? parseInt(String(month), 10) : new Date().getMonth() + 1) - 1,
              day ? parseInt(String(day), 10) : new Date().getDate()
            ),
            "yyyy-MM-dd"
          ) > format(new Date(), "yyyy-MM-dd");

        const isWeekend = isFutureDateForBranch
          ? false
          : activePermanent.length > 0
            ? activePermanent.every((r:any) => r.status === "Weekend" || r.status === "Rest Day" || Boolean(r.is_rest_day))
            : (function() {
                const dateObj = new Date(year || new Date().getFullYear(), (month || new Date().getMonth() + 1) - 1, day || new Date().getDate());
                const dayOfWeek = dateObj.getDay();
                const isFirstWeek = (day || new Date().getDate()) <= 7;
                const zone = (b as any).operating_zone || (b as any).zone || (['AOR', 'KBR', 'TGG', 'DGN', 'KMM', 'CNH', 'KBG', 'JTH', 'HQ'].includes(b.branch) ? 'ZONE_A' : 'ZONE_B');
                if (zone === "ZONE_A") {
                  return dayOfWeek === 5 || (dayOfWeek === 6 && isFirstWeek);
                } else {
                  return dayOfWeek === 0 || (dayOfWeek === 6 && isFirstWeek);
                }
              })();

        const totalRecorded = presentOnTime + presentLate + onLeave + companyLeave + outstation + tempPresent + tempLate + tempOnLeave + tempCompanyLeave + tempOutstation;
        const absent = (isFutureDateForBranch || isWeekend) ? 0 : Math.max(0, expectedWorkforce - totalRecorded);
        
        let rate = 0;
        if (isFutureDateForBranch) {
          rate = 0;
        } else if (viewMode === 'day') {
          const expectedExcludingLeave = isWeekend ? 0 : expectedWorkforce;
          if (isWeekend) {
            rate = 100;
          } else if (expectedExcludingLeave > 0) {
            rate = Math.round(((presentOnTime + presentLate + outstation + tempPresent + tempLate + tempOutstation) / expectedExcludingLeave) * 100);
          }
        } else {
          const backendData = (Array.isArray(rawBranchMetrics) ? rawBranchMetrics : []).find((rb: any) => rb.name === b.branch);
          rate = backendData && backendData.attendanceRate !== undefined ? backendData.attendanceRate : 0;
        }

        return {
          branch: b.branch,
          rate,
          region: regionMap[b.branch] || "Unknown",
          totalEmployees: expectedWorkforce,
          permanentStaffCount,
          temporaryOut,
          temporaryIn,
          presentOnTime: isFutureDateForBranch ? 0 : presentOnTime,
          presentLate: isFutureDateForBranch ? 0 : presentLate,
          absent,
          onLeave: isFutureDateForBranch ? 0 : onLeave,
          companyLeave: isFutureDateForBranch ? 0 : companyLeave,
          outstation: isFutureDateForBranch ? 0 : outstation,
          tempPresent: isFutureDateForBranch ? 0 : tempPresent,
          tempLate: isFutureDateForBranch ? 0 : tempLate,
          tempOnLeave: isFutureDateForBranch ? 0 : tempOnLeave,
          tempCompanyLeave: isFutureDateForBranch ? 0 : tempCompanyLeave,
          tempOutstation: isFutureDateForBranch ? 0 : tempOutstation,
          isWeekend,
          isUpcoming: isFutureDateForBranch
        };
      })
      .filter((b:any) => selectedRegion === "All Regions" || b.region === selectedRegion || (b.branch === 'HQ' && selectedRegion === 'Central'))
      .filter((b:any) => b.permanentStaffCount > 0 || b.temporaryIn > 0 || b.temporaryOut > 0)
      .sort((a:any, b:any) => b.rate - a.rate)
      .map((d:any) => ({
         ...d,
         displayRate: d.isWeekend ? 100 : d.rate
      }));
  }, [rawBranchMetrics, clockInOut, tempAssignments, selectedRegion, year, month, day, viewMode]);

  const departmentMetrics = (Array.isArray(data.departmentMetrics) ? data.departmentMetrics : []).map((d: any) => ({ ...d, name: (d.name || '').toUpperCase() }));
  const topDepartments = [...departmentMetrics].sort((a:any,b:any)=>b.value-a.value).slice(0, 5);

  const attendanceTrend = data.attendanceOverview?.monthlyTrend || [];

  const leaveUtil = topKpi.leaveUtilization || Math.round(((leave.annual || 0) + (leave.medical || 0) + (leave.emergency || 0)) / 2) || 68;
  
  const leaveData = [
    { name: 'Annual/Emergency Leave', value: (leave.annual || 0) + (leave.emergency || 0), color: '#3b82f6' },
    { name: 'Replacement Leave', value: leave.replacement || 0, color: '#eab308' },
    { name: 'Sick Leave', value: leave.medical || 0, color: '#10b981' },
    { name: 'Unpaid Leave', value: leave.unpaid || 0, color: '#ef4444' }
  ];
  
  // exact total count
  const totalLeaveCount = leaveData.reduce((sum, item) => sum + item.value, 0);

  // Generate an empty-data placeholder for months ending at selected month (no random data)
  const monthsArr = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const targetMonthNum = parseInt(month) || new Date().getMonth() + 1; 
  const targetMonthIdx = targetMonthNum - 1;

  const emptyTrend = [];
  const mockAnnual = [12, 15, 10, 18, 22, 16];
  const mockSick = [4, 6, 3, 5, 8, 4];
  const mockReplacement = [2, 1, 3, 2, 4, 1];
  for (let i = 5; i >= 0; i--) {
    const mIdx = ((targetMonthIdx - i) + 12) % 12;
    emptyTrend.push({ 
      month: monthsArr[mIdx], 
      Annual: 0, Sick: 0, Replacement: 0 
    });
  }

  // Leave Utilization Trend Data — SSE real data only, no random fallback
  const leaveTrendData = liveLeaveTrend || data.leaveTrend || data.leaveAnalytics?.monthlyTrend || emptyTrend;

  const currentMonthSick = leaveTrendData.length > 0 ? (leaveTrendData[leaveTrendData.length - 1].Sick ?? leaveTrendData[leaveTrendData.length - 1].sick ?? 0) : 0;
  const prevMonthSick = leaveTrendData.length > 1 ? (leaveTrendData[leaveTrendData.length - 2].Sick ?? leaveTrendData[leaveTrendData.length - 2].sick ?? 0) : 0;
  const sickLeaveSpike = currentMonthSick > 0 && currentMonthSick >= prevMonthSick * 1.5;

  const todayYmd = format(new Date(), "yyyy-MM-dd");

  const baseTrendData = liveWeeklyAttendanceTrend || data?.attendanceOverview?.weeklyAttendanceTrend || [];
  const activeEmp = topKpi?.activeEmployees || data?.topKpi?.activeEmployees || 82;
  const trendDataWithWeekend = useMemo(() => {
    const dayOrderMap: Record<string, number> = {
      Sat: 0, Sun: 1, Mon: 2, Tue: 3, Wed: 4, Thu: 5, Fri: 6,
    };
    return (Array.isArray(baseTrendData) ? baseTrendData : []).map((dayItem: any, idx: number) => {
      const dayOffset = dayOrderMap[String(dayItem.name)] ?? idx;
      const barDateStr = dayItem.dateStr || format(addDays(trendWeekStart, dayOffset), "yyyy-MM-dd");
      const isFuture = Boolean(dayItem.isFuture) || barDateStr > todayYmd;
      if (isFuture) {
        return {
          ...dayItem,
          dateStr: barDateStr,
          isFuture: true,
          present: 0,
          late: 0,
          absent: 0,
          leave: 0,
          weekend: 0,
        };
      }
      const totalTracked = (dayItem.present || 0) + (dayItem.late || 0) + (dayItem.absent || 0) + (dayItem.leave || 0);
      return {
        ...dayItem,
        dateStr: barDateStr,
        isFuture: false,
        weekend: dayItem.weekend !== undefined ? dayItem.weekend : Math.max(0, activeEmp - totalTracked),
      };
    });
  }, [baseTrendData, activeEmp, trendWeekStart, todayYmd]);

  const topSegmentPerDay = useMemo(() => {
    return trendDataWithWeekend.map((d: any) => {
      if ((d.weekend || 0) > 0) return 'weekend';
      if ((d.leave || 0) > 0) return 'leave';
      if ((d.absent || 0) > 0) return 'absent';
      if ((d.late || 0) > 0) return 'late';
      if ((d.present || 0) > 0) return 'present';
      return '';
    });
  }, [trendDataWithWeekend]);

  const trendChartWrapRef = useRef<HTMLDivElement | null>(null);
  const [trendAnimKey, setTrendAnimKey] = useState(0);
  const prevTrendFilterRef = useRef<string>(`${year}-${month}-${format(trendWeekStart, "yyyy-MM-dd")}`);
  const prevTrendLoadingRef = useRef<boolean>(Boolean(trendLoading));

  useEffect(() => {
    const filterKey = `${year}-${month}-${format(trendWeekStart, "yyyy-MM-dd")}`;
    const wasLoading = prevTrendLoadingRef.current;
    prevTrendLoadingRef.current = Boolean(trendLoading);

    if (prevTrendFilterRef.current !== filterKey) {
      prevTrendFilterRef.current = filterKey;
      trendChartWrapRef.current?.removeAttribute("data-hovered-day");
      if (!trendLoading) {
        setTrendAnimKey((k) => k + 1);
      }
      return;
    }

    if (wasLoading && !trendLoading) {
      trendChartWrapRef.current?.removeAttribute("data-hovered-day");
      setTrendAnimKey((k) => k + 1);
    }
  }, [year, month, trendWeekStart, trendLoading, liveWeeklyAttendanceTrend]);

  const trendBarShapes = useMemo(() => {
    const makeShape = (segKey: string) => (props: any) => {
      const { index, fill, x, y, width, height, background } = props;
      if (!height || height <= 0) return null;
      const isTop = topSegmentPerDay[index] === segKey;
      const baselineY =
        background && typeof background.y === "number" && typeof background.height === "number"
          ? background.y + background.height
          : y + height;
      return (
        <g transform={`translate(0, ${baselineY})`}>
          <g
            className="trend-bar-col-anim"
            style={{ animationDelay: `${(index || 0) * 32}ms` }}
          >
            <g transform={`translate(0, ${-baselineY})`}>
              <Rectangle
                x={x}
                y={y}
                width={width}
                height={height}
                fill={fill}
                radius={isTop ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                className={`trend-bar-seg trend-bar-seg-${index}`}
              />
            </g>
          </g>
        </g>
      );
    };
    return {
      present: makeShape('present'),
      late: makeShape('late'),
      absent: makeShape('absent'),
      leave: makeShape('leave'),
      weekend: makeShape('weekend'),
    };
  }, [topSegmentPerDay]);

  const renderTrendXAxisTick = useMemo(() => {
    return (tickProps: any) => {
      const { x, y, payload, index } = tickProps;
      return (
        <text
          x={x}
          y={y + 16}
          textAnchor="middle"
          fontSize={11}
          className={`trend-xaxis-tick trend-xaxis-tick-${index}`}
        >
          {payload?.value}
        </text>
      );
    };
  }, []);

  const activeComp = liveMonthlyComp || monthlyComp;
  const attCurrent = Number(activeComp.attendance?.current ?? topKpi.attendanceRate ?? 0);
  const attPrev = Number(activeComp.attendance?.previous ?? 0);
  const absCurrent = Number(activeComp.absences?.current ?? data?.performance?.totalAbsenteeism ?? 0);
  const absPrev = Number(activeComp.absences?.previous ?? 0);
  const lateCurrent = Number(activeComp.lateArrivals?.current ?? data?.performance?.lateAttendance ?? 0);
  const latePrev = Number(activeComp.lateArrivals?.previous ?? 0);
  const avgHrsCurrent = Number(data?.performance?.avgWorkingHours ?? activeComp.workingHours?.current ?? 0);
  const avgHrsPrev = Number(activeComp.workingHours?.previous ?? 0);
  const maxHrsCurrent = Number(data?.performance?.maxWorkingHours ?? activeComp.workingHours?.max ?? 0);
  const leaveAppCurrent = totalLeaveCount || 0;
  const leaveApprovedCurrent = Number(activeComp.leaveRequests?.current ?? 0);
  const leaveApprovedPrev = Number(activeComp.leaveRequests?.previous ?? 0);
  const riskCurrent = Number(data?.performance?.attendanceRisk ?? 0);

  const renderMoMBadge = (cur: number, prev: number, opts?: { suffix?: string; decimals?: number; invert?: boolean }) => {
    const suffix = opts?.suffix || '';
    const decimals = opts?.decimals ?? 0;
    const diff = Number((cur - prev).toFixed(decimals));
    if (diff === 0) {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 whitespace-nowrap">
          0{suffix} vs last mo
        </span>
      );
    }
    const isGood = opts?.invert ? diff < 0 : diff > 0;
    const sign = diff > 0 ? '+' : '-';
    const absVal = Math.abs(diff).toFixed(decimals);
    return (
      <span
        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9px] font-bold whitespace-nowrap ${
          isGood
            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
            : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
        }`}
      >
        {diff > 0 ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
        {sign}{absVal}{suffix} vs last mo
      </span>
    );
  };

  return (
    <div key={`month-view-${year}-${month}`} className="workforce-insights-view space-y-6 analytics-panel-enter">
       {/* PRIMARY SECTION — Compact 1x6 Monthly KPI Grid */}
       <div>
         <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-5">
            {/* 1. Attendance Rate */}
            <TiltKpiCard kpiRgb="99, 102, 241">
            <Card className="kpi-interactive-card h-full p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 border border-indigo-200 dark:border-indigo-900/50 bg-card rounded-2xl shadow-sm">
              <div className="relative z-10 space-y-2.5">
                <div className="flex items-center gap-2 min-w-0 min-h-[2.25rem]">
                  <div className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                  <p className="text-[10px] text-foreground font-bold uppercase tracking-wider leading-tight">Attendance Rate</p>
                </div>
                <div>
                  <h3 className="text-2xl xl:text-3xl font-black text-slate-800 dark:text-slate-100 leading-none">{attCurrent}%</h3>
                  <p className="text-[10px] text-muted-foreground font-medium mt-1">Monthly Average</p>
                </div>
              </div>
              <div className="relative z-10">
                <div className="h-px w-full bg-slate-900/[0.08] dark:bg-white/[0.10] my-1.5" />
                <div className="pt-0.5">
                  {renderMoMBadge(attCurrent, attPrev, { suffix: '%', decimals: 1 })}
                </div>
              </div>
            </Card>
            </TiltKpiCard>

            {/* 2. Total Absenteeism */}
            <TiltKpiCard kpiRgb="239, 68, 68">
            <Card className="kpi-interactive-card h-full p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 border border-red-200 dark:border-red-900/50 bg-card rounded-2xl shadow-sm">
              <div className="relative z-10 space-y-2.5">
                <div className="flex items-center gap-2 min-w-0 min-h-[2.25rem]">
                  <div className="w-8 h-8 rounded-xl bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                    <XCircle className="w-4 h-4" />
                  </div>
                  <p className="text-[10px] text-foreground font-bold uppercase tracking-wider leading-tight">Total Absenteeism</p>
                </div>
                <div>
                  <h3 className="text-2xl xl:text-3xl font-black text-slate-800 dark:text-slate-100 leading-none">{absCurrent}</h3>
                  <p className="text-[10px] text-muted-foreground font-medium mt-1">Absent Days</p>
                </div>
              </div>
              <div className="relative z-10">
                <div className="h-px w-full bg-slate-900/[0.08] dark:bg-white/[0.10] my-1.5" />
                <div className="pt-0.5">
                  {renderMoMBadge(absCurrent, absPrev, { invert: true })}
                </div>
              </div>
            </Card>
            </TiltKpiCard>

            {/* 3. Late Attendance */}
            <TiltKpiCard kpiRgb="245, 158, 11">
            <Card className="kpi-interactive-card h-full p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 border border-amber-200 dark:border-amber-900/50 bg-card rounded-2xl shadow-sm">
              <div className="relative z-10 space-y-2.5">
                <div className="flex items-center gap-2 min-w-0 min-h-[2.25rem]">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                  <p className="text-[10px] text-foreground font-bold uppercase tracking-wider leading-tight">Late Attendance</p>
                </div>
                <div>
                  <h3 className="text-2xl xl:text-3xl font-black text-slate-800 dark:text-slate-100 leading-none">{lateCurrent}</h3>
                  <p className="text-[10px] text-muted-foreground font-medium mt-1">Late Records</p>
                </div>
              </div>
              <div className="relative z-10">
                <div className="h-px w-full bg-slate-900/[0.08] dark:bg-white/[0.10] my-1.5" />
                <div className="pt-0.5">
                  {renderMoMBadge(lateCurrent, latePrev, { invert: true })}
                </div>
              </div>
            </Card>
            </TiltKpiCard>

            {/* 4. Avg Working Hrs */}
            <TiltKpiCard kpiRgb="6, 182, 212">
            <Card className="kpi-interactive-card h-full p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 border border-cyan-200 dark:border-cyan-900/50 bg-card rounded-2xl shadow-sm">
              <div className="relative z-10 space-y-2.5">
                <div className="flex items-center gap-2 min-w-0 min-h-[2.25rem]">
                  <div className="w-8 h-8 rounded-xl bg-cyan-100 dark:bg-cyan-900/40 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <p className="text-[10px] text-foreground font-bold uppercase tracking-wider leading-tight">Avg Working Hrs</p>
                </div>
                <div>
                  <h3 className="text-2xl xl:text-3xl font-black text-slate-800 dark:text-slate-100 leading-none">{avgHrsCurrent} <span className="text-sm font-bold">Hrs</span></h3>
                  <p className="text-[10px] text-muted-foreground font-medium mt-1">Monthly Average / Day</p>
                </div>
              </div>
              <div className="relative z-10">
                <div className="h-px w-full bg-slate-900/[0.08] dark:bg-white/[0.10] my-1.5" />
                <div className="pt-0.5">
                  {renderMoMBadge(avgHrsCurrent, avgHrsPrev, { suffix: 'h', decimals: 1 })}
                </div>
              </div>
            </Card>
            </TiltKpiCard>

            {/* 5. Leave Utilization */}
            <TiltKpiCard kpiRgb="168, 85, 247">
            <Card className="kpi-interactive-card h-full p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 border border-purple-200 dark:border-purple-900/50 bg-card rounded-2xl shadow-sm">
              <div className="relative z-10 space-y-2.5">
                <div className="flex items-center gap-2 min-w-0 min-h-[2.25rem]">
                  <div className="w-8 h-8 rounded-xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
                    <CalendarDays className="w-4 h-4" />
                  </div>
                  <p className="text-[10px] text-foreground font-bold uppercase tracking-wider leading-tight">Leave Utilization</p>
                </div>
                <div>
                  <h3 className="text-2xl xl:text-3xl font-black text-slate-800 dark:text-slate-100 leading-none">{leaveAppCurrent}</h3>
                  <p className="text-[10px] text-muted-foreground font-medium mt-1">Leave Applications</p>
                </div>
              </div>
              <div className="relative z-10">
                <div className="h-px w-full bg-slate-900/[0.08] dark:bg-white/[0.10] my-1.5" />
                <div className="pt-0.5">
                  {renderMoMBadge(leaveApprovedCurrent, leaveApprovedPrev, { invert: true })}
                </div>
              </div>
            </Card>
            </TiltKpiCard>

            {/* 6. Attendance Risk */}
            <TiltKpiCard kpiRgb="244, 63, 94">
            <Card className="kpi-interactive-card h-full p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 border border-rose-200 dark:border-rose-900/50 bg-card rounded-2xl shadow-sm">
              <div className="relative z-10 space-y-2.5">
                <div className="flex items-center gap-2 min-w-0 min-h-[2.25rem]">
                  <div className="w-8 h-8 rounded-xl bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <p className="text-[10px] text-foreground font-bold uppercase tracking-wider leading-tight">Attendance Risk</p>
                </div>
                <div>
                  <h3 className="text-2xl xl:text-3xl font-black text-slate-800 dark:text-slate-100 leading-none">{riskCurrent}</h3>
                  <p className="text-[10px] text-muted-foreground font-medium mt-1">Need Attention</p>
                </div>
              </div>
              <div className="relative z-10">
                <div className="h-px w-full bg-slate-900/[0.08] dark:bg-white/[0.10] my-1.5" />
                <div className="pt-0.5">
                  <span
                    className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold whitespace-nowrap ${
                      riskCurrent > 0
                        ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                        : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {riskCurrent > 0 ? '3+ Lates / 2+ Absent' : 'All Clear'}
                  </span>
                </div>
              </div>
            </Card>
            </TiltKpiCard>
         </div>

         <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6 items-start">
           <div className="lg:col-span-2 flex flex-col gap-6">
            <TiltKpiCard fillHeight={false} disableTilt delayMs={220}>
            <Card className="kpi-interactive-card p-5 bg-card border border-slate-100 dark:border-slate-700 flex flex-col relative overflow-hidden rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4 mb-5 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div className="flex flex-col min-w-0">
                <CardTitle className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Attendance Trend</CardTitle>
                <div className="text-xs text-foreground mt-0.5 italic">Track workforce attendance patterns and daily attendance performance over time.</div>
              </div>
                
                {/* Weekly Navigator */}
                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 sm:gap-2 w-full sm:w-auto">
                  {trendWeekStart.getTime() !== startOfWeek(new Date(), { weekStartsOn: 6 }).getTime() && (
                      <Button
                        size="sm"
                        onClick={() => setTrendWeekStart(startOfWeek(new Date(), { weekStartsOn: 6 }))}
                        className="h-8 text-[11px] sm:text-xs font-bold px-3 sm:px-4 bg-[#FFFE00] hover:bg-[#E6E500] text-[#942392] hover:text-[#942392] border-2 border-[#942392] shadow-sm shadow-[#FFFE00]/20 transition-colors shrink-0"
                      >
                        This Week
                      </Button>
                    )}
                    <div className="flex items-center gap-1 ml-auto sm:ml-0">
                      <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" onClick={() => setTrendWeekStart(subDays(trendWeekStart, 7))}>
                        <ChevronLeft className="w-4 h-4 text-foreground" />
                      </Button>
                      <div className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-slate-50 border border-slate-200 dark:border-slate-700 dark:bg-slate-800/50 rounded-full shadow-sm">
                        <span className="text-[11px] sm:text-sm font-black text-[#942392] whitespace-nowrap">
                          {format(trendWeekStart, "dd MMM yyyy")} - {format(endOfWeek(trendWeekStart, { weekStartsOn: 6 }), "dd MMM yyyy")}
                        </span>
                      </div>
                      <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0" onClick={() => setTrendWeekStart(addDays(trendWeekStart, 7))}>
                        <ChevronRight className="w-4 h-4 text-foreground" />
                      </Button>
                    </div>
                </div>
              </div>
              
              <div className="flex flex-wrap justify-between items-center gap-x-4 gap-y-2.5 mb-5 px-1">
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-x-5 gap-y-2 w-full sm:w-auto">
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#2D9B2B] shrink-0" />
                    {trendLoading ? (
                      <Skeleton className="h-6 w-8 rounded-md" />
                    ) : (
                      <span className="text-lg sm:text-2xl font-black text-slate-800 dark:text-slate-100 leading-none tabular-nums">
                        {trendDataWithWeekend.reduce((sum: number, item: any) => sum + (item.isFuture ? 0 : (item.present || 0)), 0)}
                      </span>
                    )}
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">On Time</span>
                  </div>
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#FFD700] shrink-0" />
                    {trendLoading ? (
                      <Skeleton className="h-6 w-7 rounded-md" />
                    ) : (
                      <span className="text-lg sm:text-2xl font-black text-slate-800 dark:text-slate-100 leading-none tabular-nums">
                        {trendDataWithWeekend.reduce((sum: number, item: any) => sum + (item.isFuture ? 0 : (item.late || 0)), 0)}
                      </span>
                    )}
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Late</span>
                  </div>
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#E12C2C] shrink-0" />
                    {trendLoading ? (
                      <Skeleton className="h-6 w-8 rounded-md" />
                    ) : (
                      <span className="text-lg sm:text-2xl font-black text-slate-800 dark:text-slate-100 leading-none tabular-nums">
                        {trendDataWithWeekend.reduce((sum: number, item: any) => sum + (item.isFuture ? 0 : (item.absent || 0)), 0)}
                      </span>
                    )}
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Absent</span>
                  </div>
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6] shrink-0" />
                    {trendLoading ? (
                      <Skeleton className="h-6 w-7 rounded-md" />
                    ) : (
                      <span className="text-lg sm:text-2xl font-black text-slate-800 dark:text-slate-100 leading-none tabular-nums">
                        {trendDataWithWeekend.reduce((sum: number, item: any) => sum + (item.isFuture ? 0 : (item.leave || 0)), 0)}
                      </span>
                    )}
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Leave</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#9ca3af] shrink-0" />
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Weekend</span>
                </div>
              </div>

              <div className="flex flex-col lg:flex-row gap-4 sm:gap-6">
                <div ref={trendChartWrapRef} className="attendance-trend-chart w-full min-w-0 lg:flex-1 h-[260px] sm:h-[280px]">
                  {trendLoading ? (
                    <div className="h-full w-full flex flex-col justify-between pt-3 pb-1 px-2">
                      <div className="relative flex-1 flex items-end justify-around pl-6 pr-2 border-b border-slate-100 dark:border-slate-800/70">
                        <div className="absolute inset-0 left-6 flex flex-col justify-between pointer-events-none">
                          {[0, 1, 2, 3, 4].map((lineIdx) => (
                            <div key={lineIdx} className="w-full border-t border-dashed border-slate-100 dark:border-slate-800/80 relative">
                              <Skeleton className="absolute -left-6 -top-1.5 h-2.5 w-4 rounded" />
                            </div>
                          ))}
                        </div>
                        {[72, 82, 88, 68, 78, 65, 80].map((pct, barIdx) => (
                          <div key={barIdx} className="flex flex-col items-center justify-end h-full z-10">
                            <Skeleton className="w-4 rounded-t-md" style={{ height: `${pct}%` }} />
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center justify-around pl-6 pr-2 pt-2.5">
                        {["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"].map((dLabel) => (
                          <span key={dLabel} className="text-[11px] font-bold text-slate-400 dark:text-slate-500">
                            {dLabel}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                  <>
                  <style>{`
                    @keyframes trendBarStackRise {
                      0% {
                        opacity: 0;
                        transform: scaleY(0);
                      }
                      35% {
                        opacity: 1;
                      }
                      100% {
                        opacity: 1;
                        transform: scaleY(1);
                      }
                    }
                    .attendance-trend-chart .trend-bar-col-anim {
                      transform-origin: 0 0;
                      animation: trendBarStackRise 520ms cubic-bezier(0.22, 1, 0.36, 1) both;
                    }
                    @media (prefers-reduced-motion: reduce) {
                      .attendance-trend-chart .trend-bar-col-anim {
                        animation: none;
                      }
                    }
                    .attendance-trend-chart .trend-bar-seg {
                      opacity: 1;
                      transition: opacity 220ms cubic-bezier(0.4, 0, 0.2, 1);
                      cursor: pointer;
                    }
                    .attendance-trend-chart[data-hovered-day] .trend-bar-seg {
                      opacity: 0.34;
                    }
                    .attendance-trend-chart[data-hovered-day="0"] .trend-bar-seg-0,
                    .attendance-trend-chart[data-hovered-day="1"] .trend-bar-seg-1,
                    .attendance-trend-chart[data-hovered-day="2"] .trend-bar-seg-2,
                    .attendance-trend-chart[data-hovered-day="3"] .trend-bar-seg-3,
                    .attendance-trend-chart[data-hovered-day="4"] .trend-bar-seg-4,
                    .attendance-trend-chart[data-hovered-day="5"] .trend-bar-seg-5,
                    .attendance-trend-chart[data-hovered-day="6"] .trend-bar-seg-6 {
                      opacity: 1;
                    }
                    .attendance-trend-chart .trend-xaxis-tick {
                      fill: #64748b;
                      font-weight: 700;
                      transition: fill 200ms ease, opacity 200ms ease;
                    }
                    .dark .attendance-trend-chart .trend-xaxis-tick {
                      fill: #94a3b8;
                    }
                    .attendance-trend-chart[data-hovered-day] .trend-xaxis-tick {
                      opacity: 0.45;
                    }
                    .attendance-trend-chart[data-hovered-day="0"] .trend-xaxis-tick-0,
                    .attendance-trend-chart[data-hovered-day="1"] .trend-xaxis-tick-1,
                    .attendance-trend-chart[data-hovered-day="2"] .trend-xaxis-tick-2,
                    .attendance-trend-chart[data-hovered-day="3"] .trend-xaxis-tick-3,
                    .attendance-trend-chart[data-hovered-day="4"] .trend-xaxis-tick-4,
                    .attendance-trend-chart[data-hovered-day="5"] .trend-xaxis-tick-5,
                    .attendance-trend-chart[data-hovered-day="6"] .trend-xaxis-tick-6 {
                      opacity: 1;
                      fill: #0f172a;
                      font-weight: 800;
                    }
                    .dark .attendance-trend-chart[data-hovered-day="0"] .trend-xaxis-tick-0,
                    .dark .attendance-trend-chart[data-hovered-day="1"] .trend-xaxis-tick-1,
                    .dark .attendance-trend-chart[data-hovered-day="2"] .trend-xaxis-tick-2,
                    .dark .attendance-trend-chart[data-hovered-day="3"] .trend-xaxis-tick-3,
                    .dark .attendance-trend-chart[data-hovered-day="4"] .trend-xaxis-tick-4,
                    .dark .attendance-trend-chart[data-hovered-day="5"] .trend-xaxis-tick-5,
                    .dark .attendance-trend-chart[data-hovered-day="6"] .trend-xaxis-tick-6 {
                      fill: #f8fafc;
                    }
                  `}</style>
                  <ResponsiveContainer width="100%" height="100%" minHeight={240}>
                    <BarChart
                      key={`trend-${trendAnimKey}`}
                      data={trendDataWithWeekend}
                      margin={{ top: 10, right: 10, left: -20, bottom: 4 }}
                      barGap={4}
                      barSize={16}
                      onMouseMove={(state: any) => {
                        if (state && state.isTooltipActive && typeof state.activeTooltipIndex === "number") {
                          trendChartWrapRef.current?.setAttribute("data-hovered-day", String(state.activeTooltipIndex));
                        } else {
                          trendChartWrapRef.current?.removeAttribute("data-hovered-day");
                        }
                      }}
                      onMouseLeave={() => {
                        trendChartWrapRef.current?.removeAttribute("data-hovered-day");
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="name" tick={renderTrendXAxisTick} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b', fontWeight: 'bold' }} axisLine={false} tickLine={false} />
                      <RechartsTooltip
                        cursor={false}
                        isAnimationActive={true}
                        animationDuration={180}
                        animationEasing="ease-out"
                        offset={12}
                        wrapperStyle={{ outline: "none", zIndex: 30, pointerEvents: "none" }}
                        content={({ active, payload, label }: any) => {
                          if (!active || !payload || !payload.length) return null;
                          const row = payload[0]?.payload || {};
                          const daysMap: Record<string, number> = {
                            Sat: 0, Sun: 1, Mon: 2, Tue: 3, Wed: 4, Thu: 5, Fri: 6,
                          };
                          const dayOffset = daysMap[String(label)] ?? 0;
                          const barDate = addDays(trendWeekStart, dayOffset);
                          const dateFormatted = format(barDate, "EEE, dd MMM yyyy");
                          const barDateStr = row.dateStr || format(barDate, "yyyy-MM-dd");
                          const isFutureDate = Boolean(row.isFuture) || barDateStr > todayYmd;

                          if (isFutureDate) {
                            return (
                              <div className="bg-[#14161B] text-white rounded-xl px-3.5 py-2.5 shadow-[0_12px_30px_rgba(0,0,0,0.28)] border border-white/10 min-w-[140px]">
                                <p className="text-[10px] font-medium text-slate-400 leading-tight">
                                  {dateFormatted}
                                </p>
                                <div className="flex items-center gap-1.5 mt-1.5">
                                  <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                                  <span className="text-xs font-bold text-slate-200 leading-none">
                                    Upcoming
                                  </span>
                                </div>
                              </div>
                            );
                          }

                          const p = Number(row.present) || 0;
                          const l = Number(row.late) || 0;
                          const a = Number(row.absent) || 0;
                          const lv = Number(row.leave) || 0;
                          const wk = Number(row.weekend) || 0;
                          const tracked = p + l + a + lv;
                          const totalBar = tracked > 0 ? tracked : wk;
                          const presentPct = tracked > 0 ? Math.round(((p + l) / tracked) * 100) : null;

                          const items = tracked > 0
                            ? [
                                ...(p > 0 ? [{ label: "On Time", count: p, color: "#2D9B2B" }] : []),
                                ...(l > 0 ? [{ label: "Late", count: l, color: "#FFD700" }] : []),
                                ...(a > 0 ? [{ label: "Absent", count: a, color: "#E12C2C" }] : []),
                                ...(lv > 0 ? [{ label: "Leave", count: lv, color: "#3B82F6" }] : []),
                              ]
                            : wk > 0
                              ? [{ label: "Weekend", count: wk, color: "#9ca3af" }]
                              : [{ label: "No Records", count: 0, color: "#9ca3af" }];

                          return (
                            <div className="bg-[#14161B] text-white rounded-xl px-3.5 py-2.5 shadow-[0_12px_30px_rgba(0,0,0,0.28)] border border-white/10 min-w-[160px]">
                              <p className="text-[10px] font-medium text-slate-400 leading-tight">
                                {dateFormatted}
                              </p>
                              <div className="flex items-baseline gap-1.5 mt-1 mb-2">
                                <span className="text-[15px] font-black text-white leading-none tabular-nums">
                                  {totalBar}
                                </span>
                                <span className="text-xs font-semibold text-slate-400 leading-none">
                                  Staff
                                </span>
                                {presentPct !== null && (
                                  <span className="ml-1 text-[10px] font-bold text-emerald-400 leading-none tabular-nums">
                                    • {presentPct}% Present
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1.5 border-t border-white/10">
                                {items.map((it) => (
                                  <span key={it.label} className="inline-flex items-center gap-1 text-[11px] font-bold text-white whitespace-nowrap tabular-nums">
                                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: it.color }} />
                                    {it.count > 0 ? `${it.count} ` : ""}
                                    <span className="text-slate-400 font-medium">{it.label}</span>
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        }}
                      />

                      <Bar dataKey="present" name="Present (On Time)" stackId="a" fill="#2D9B2B" shape={trendBarShapes.present} isAnimationActive={false} />
                      <Bar dataKey="late" name="Present (Late)" stackId="a" fill="#FFD700" shape={trendBarShapes.late} isAnimationActive={false} />
                      <Bar dataKey="absent" name="Absent" stackId="a" fill="#E12C2C" shape={trendBarShapes.absent} isAnimationActive={false} />
                      <Bar dataKey="leave" name="Leave" stackId="a" fill="#3B82F6" shape={trendBarShapes.leave} isAnimationActive={false} />
                      <Bar dataKey="weekend" name="Weekend" stackId="a" fill="#9ca3af" shape={trendBarShapes.weekend} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                  </>
                  )}
                </div>
                
                {/* Metric Boxes */}
                {(() => {
                  const nonFuture = trendDataWithWeekend.filter((d: any) => !d.isFuture);
                  const totalAttended = nonFuture.reduce((sum: number, d: any) => sum + (Number(d.present) || 0) + (Number(d.late) || 0), 0);
                  const totalAbsent = nonFuture.reduce((sum: number, d: any) => sum + (Number(d.absent) || 0), 0);
                  const weeklyDenominator = totalAttended + totalAbsent;
                  const weeklyAvgRate = weeklyDenominator > 0 ? Math.round((totalAttended / weeklyDenominator) * 100) : 0;
                  const weeklyMaxHrs = weeklyTrendMetrics?.maxWorkingHours ?? 0;
                  const weeklyMissed = weeklyTrendMetrics?.missedPunches ?? 0;
                  const metricsLoading = Boolean(weeklyTrendMetrics?.loading);

                  return (
                    <div className="grid grid-cols-3 lg:flex lg:flex-col justify-between w-full lg:w-[200px] gap-2 sm:gap-3">
                      <div className="p-2.5 sm:p-4 border border-slate-200 dark:border-slate-700 rounded-xl flex flex-col items-center justify-center text-center bg-slate-50/50 dark:bg-slate-800/50 h-full">
                        <p className="text-[10px] sm:text-xs text-foreground font-bold mb-1 leading-tight">Max Working Hours</p>
                        {metricsLoading ? (
                          <Skeleton className="h-7 w-14 rounded-md" />
                        ) : (
                          <h3 className="text-lg sm:text-2xl font-black text-slate-800 dark:text-slate-100 tabular-nums whitespace-nowrap">{weeklyMaxHrs} hrs</h3>
                        )}
                      </div>
                      <div className="p-2.5 sm:p-4 border border-slate-200 dark:border-slate-700 rounded-xl flex flex-col items-center justify-center text-center bg-slate-50/50 dark:bg-slate-800/50 h-full">
                        <p className="text-[10px] sm:text-xs text-foreground font-bold mb-1 leading-tight">Missed Punches</p>
                        {metricsLoading ? (
                          <Skeleton className="h-7 w-10 rounded-md" />
                        ) : (
                          <h3 className="text-lg sm:text-2xl font-black text-slate-800 dark:text-slate-100 tabular-nums">{weeklyMissed}</h3>
                        )}
                      </div>
                      <div className="p-2.5 sm:p-4 border border-slate-200 dark:border-slate-700 rounded-xl flex flex-col items-center justify-center text-center bg-slate-50/50 dark:bg-slate-800/50 h-full">
                        <p className="text-[10px] sm:text-xs text-foreground font-bold mb-1 leading-tight">Weekly Avg</p>
                        {trendLoading ? (
                          <Skeleton className="h-7 w-12 rounded-md" />
                        ) : (
                          <h3 className="text-lg sm:text-2xl font-black text-slate-800 dark:text-slate-100 tabular-nums">{weeklyAvgRate}%</h3>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </Card>
            </TiltKpiCard>
           
           <TiltKpiCard fillHeight={false} delayMs={280}>
           <Card className="kpi-interactive-card p-5 border border-slate-200 dark:border-slate-800 bg-card flex flex-col rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
              <div className="flex items-center mb-6 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex flex-col">
                 <CardTitle className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Leave Utilization Trend vs. Previous Month</CardTitle>
                 <div className="text-xs text-foreground mt-0.5 italic">Analyze leave usage trends and compare monthly leave patterns.</div>
               </div>
              </div>
              <div className="h-[250px] w-full min-h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={leaveTrendData} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#94a3b8', fontWeight: 'bold' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8', fontWeight: 'bold' }} axisLine={false} tickLine={false} label={{ value: 'Leave Applications', angle: -90, position: 'insideLeft', style: { textAnchor: 'middle', fill: '#64748b', fontSize: 12, fontWeight: 'bold' } }} />
                    <RechartsTooltip contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 8px 30px rgba(0,0,0,0.12)' }} itemStyle={{ fontSize: '11px', fontWeight: 'bold' }} labelStyle={{ fontWeight: 'black', color: '#1e293b', marginBottom: '8px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px', fontWeight: 'bold', paddingTop: '10px' }} iconType="circle" />
                    <Line type="linear" dataKey="Annual" stroke="#3b82f6" strokeWidth={3} dot={{ r: 4, strokeWidth: 2, fill: '#fff' }} activeDot={{ r: 6, strokeWidth: 0 }} />
                    <Line type="linear" dataKey="Sick" stroke="#eab308" strokeWidth={3} dot={{ r: 4, strokeWidth: 2, fill: '#fff' }} activeDot={{ r: 6, strokeWidth: 0 }} />
                    <Line type="linear" dataKey="Replacement" stroke="#10b981" strokeWidth={3} dot={{ r: 4, strokeWidth: 2, fill: '#fff' }} activeDot={{ r: 6, strokeWidth: 0 }} />
                    <Line type="linear" dataKey="Unpaid" stroke="#ef4444" strokeWidth={3} dot={{ r: 4, strokeWidth: 2, fill: '#fff' }} activeDot={{ r: 6, strokeWidth: 0 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
            </TiltKpiCard>
           </div>
           
           
            <div className="lg:col-span-1 flex flex-col gap-6">
              <TiltKpiCard fillHeight={false} delayMs={250}>
              <Card className="kpi-interactive-card p-5 border border-slate-100 dark:border-slate-700 bg-card flex flex-col rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
              <div className="flex justify-between items-center mb-4 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex flex-col">
                 <CardTitle className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Monthly Comparison</CardTitle>
                 <div className="text-xs text-foreground mt-0.5 italic">Compare key workforce metrics against previous month performance.</div>
               </div>
              </div>
              <div className="overflow-x-auto flex-1">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-foreground bg-slate-100 dark:bg-slate-800/80 uppercase">
                    <tr className="border-b border-slate-200 dark:border-slate-700">
                      <th className="px-4 py-3 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Metric</th>
                      <th className="px-4 py-3 text-right border-l border-slate-200 dark:border-slate-700 text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">This Month {feedConnected && <span className="ml-1 text-[8px] bg-red-500 text-white px-1 rounded animate-pulse">LIVE</span>}</th>
                      <th className="px-4 py-3 text-right text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Last Month</th>
                      <th className="px-4 py-3 text-right text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Change</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {[
                      { label: 'Attendance Rate', cur: `${(liveMonthlyComp || monthlyComp).attendance?.current || 0}%`, prev: `${(liveMonthlyComp || monthlyComp).attendance?.previous || 0}%`, diff: ((liveMonthlyComp || monthlyComp).attendance?.current || 0) - ((liveMonthlyComp || monthlyComp).attendance?.previous || 0) },
                      { label: 'Late Arrivals', cur: (liveMonthlyComp || monthlyComp).lateArrivals?.current || 0, prev: (liveMonthlyComp || monthlyComp).lateArrivals?.previous || 0, diff: ((liveMonthlyComp || monthlyComp).lateArrivals?.current || 0) - ((liveMonthlyComp || monthlyComp).lateArrivals?.previous || 0), invert: true },
                      { label: 'Absences', cur: (liveMonthlyComp || monthlyComp).absences?.current || 0, prev: (liveMonthlyComp || monthlyComp).absences?.previous || 0, diff: ((liveMonthlyComp || monthlyComp).absences?.current || 0) - ((liveMonthlyComp || monthlyComp).absences?.previous || 0), invert: true },
                      { label: 'Leave Requests', cur: (liveMonthlyComp || monthlyComp).leaveRequests?.current || 0, prev: (liveMonthlyComp || monthlyComp).leaveRequests?.previous || 0, diff: ((liveMonthlyComp || monthlyComp).leaveRequests?.current || 0) - ((liveMonthlyComp || monthlyComp).leaveRequests?.previous || 0), invert: true },
                      { 
                        label: 'Outstation Trip', 
                        cur: computedOutstation ? (computedOutstation.completed + computedOutstation.upcoming) : outstationSummary ? ((outstationSummary.completed || 0) + (outstationSummary.upcoming || 0)) : ((liveMonthlyComp || monthlyComp).outstation?.current || 0), 
                        prev: 0, 
                        diff: computedOutstation ? (computedOutstation.completed + computedOutstation.upcoming) : outstationSummary ? ((outstationSummary.completed || 0) + (outstationSummary.upcoming || 0)) : (((liveMonthlyComp || monthlyComp).outstation?.current || 0) - ((liveMonthlyComp || monthlyComp).outstation?.previous || 0)) 
                      },

                    ].map((row, idx) => {
                      let isPositive = row.diff > 0;
                      if (row.invert) isPositive = row.diff < 0;
                      const isNeutral = row.diff === 0;
                      const diffFormatted = Math.abs(row.diff).toFixed(row.label.includes('Rate') ? 1 : 0);
                      return (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                          <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200">{row.label}</td>
                          <td className="px-4 py-3 text-slate-900 dark:text-slate-100 font-bold text-right border-l border-slate-200 dark:border-slate-700">{row.cur}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300 font-medium text-right">{row.prev}</td>
                          <td className="px-4 py-3 text-right">
                            {isNeutral ? <span className="text-foreground font-bold inline-block">-</span> : 
                             <span className={`inline-flex items-center gap-1 font-bold text-[11px] ${isPositive ? 'text-emerald-500' : 'text-red-500'}`}>
                               {row.diff > 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />} {diffFormatted}{row.label.includes('Rate') ? '%' : ''}
                             </span>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
               </table>
             </div>
             <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
               <button onClick={() => { if(!["branch_leader", "head_of_department"].includes(currentRole || "")) navigate("/employees"); }} className="text-xs font-bold text-foreground hover:text-[#942392] transition-colors flex items-center gap-1">Open Report <ChevronRight className="w-3 h-3" /></button>
             </div>
             </Card>
             </TiltKpiCard>
             
             {/* Missing Punch KPI Card */}
             {data?.performance?.missingPunchEmployees && (
               <TiltKpiCard kpiRgb="239, 68, 68" fillHeight={false} delayMs={300}>
               <MissingPunchCard 
                 employees={data.performance.missingPunchEmployees} 
                 indicator={data.performance.missingPunchIndicator || "Same as last month"} 
               />
               </TiltKpiCard>
             )}
             
             {/* Total Absent KPI Card */}
             {data?.performance?.absentEmployees && (
               <TiltKpiCard kpiRgb="239, 68, 68" fillHeight={false} delayMs={350}>
               <TotalAbsentCard 
                 employees={data.performance.absentEmployees} 
               />
               </TiltKpiCard>
             )}
           </div>
         </div>
       </div>

       {/* SECONDARY SECTION */}
       <div>
         {/* Employee Performance & Attendance Ranking (Month View Only) */}
         <TiltKpiCard fillHeight={false} delayMs={340} className="w-full mb-6">
         <Card className="kpi-interactive-card w-full border border-slate-200 dark:border-slate-800 bg-card rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
           <CardHeader className="p-5 border-b border-slate-100 dark:border-slate-800 pb-4">
             <CardTitle className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Employee Performance &amp; Attendance</CardTitle>
             <div className="text-xs text-foreground mt-0.5 italic">Monitor attendance trends and identify top and low-performing employees.</div>
           </CardHeader>
           <CardContent className="p-5 grid grid-cols-1 md:grid-cols-3 gap-6">
             <div>
               <h4 className="text-xs font-bold text-foreground uppercase tracking-wider mb-4 flex items-center gap-2">
                 <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Top Attendance Performers
               </h4>
               <div className="text-xs text-foreground mt-0.5 mb-2 italic">Employees with the highest attendance rates during the selected period.</div>
               <div className="space-y-3">
                 {data?.performance?.topAttendance?.length > 0 ? (Array.isArray(data.performance.topAttendance) ? data.performance.topAttendance : []).map((emp: any, i: number) => (
                   <div key={i} className="flex items-center justify-between p-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-md transition-colors">
                     <div className="flex items-center gap-3">
                       <div className="w-6 h-6 rounded bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
                         {i + 1}
                       </div>
                       <span className="text-sm font-medium text-slate-800 dark:text-slate-200">{emp.name}</span>
                     </div>
                     <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 shrink-0">{emp.attendanceRate}%</span>
                   </div>
                 )) : (
                   <p className="text-sm text-foreground">No attendance records found.</p>
                 )}
               </div>
             </div>

             <div>
               <h4 className="text-xs font-bold text-foreground uppercase tracking-wider mb-4 flex items-center gap-2">
                 <AlertTriangle className="w-4 h-4 text-red-500" /> Highest Late Arrivals
               </h4>
               <div className="text-xs text-foreground mt-0.5 mb-2 italic">Employees with the most recorded late arrivals.</div>
               <div className="space-y-3">
                 {data?.performance?.topLate?.length > 0 ? (Array.isArray(data.performance.topLate) ? data.performance.topLate : []).map((emp: any, i: number) => (
                   <div key={i} className="flex items-center justify-between p-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-md transition-colors">
                     <div className="flex items-center gap-3">
                       <div className="w-6 h-6 rounded bg-red-50 dark:bg-red-950/50 flex items-center justify-center text-xs font-bold text-red-600 dark:text-red-400 shrink-0">
                         {i + 1}
                       </div>
                       <span className="text-sm font-medium text-slate-800 dark:text-slate-200">{emp.name}</span>
                     </div>
                     <div className="flex items-center gap-1 shrink-0">
                       <span className="text-sm font-bold text-red-600 dark:text-red-400">{emp.lateCount}</span>
                       <span className="text-xs text-foreground">lates</span>
                     </div>
                   </div>
                 )) : (
                   <p className="text-sm text-foreground">No late arrivals recorded.</p>
                 )}
               </div>
             </div>

             <div>
               <h4 className="text-xs font-bold text-foreground uppercase tracking-wider mb-4 flex items-center gap-2">
                 <XCircle className="w-4 h-4 text-slate-500" /> Highest Absent
               </h4>
               <div className="text-xs text-foreground mt-0.5 mb-2 italic">Employees with the highest number of absence records.</div>
               <div className="space-y-3">
                 {data?.performance?.topAbsent?.length > 0 ? (Array.isArray(data.performance.topAbsent) ? data.performance.topAbsent : []).map((emp: any, i: number) => (
                   <div key={i} className="flex items-center justify-between p-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-md transition-colors">
                     <div className="flex items-center gap-3">
                       <div className="w-6 h-6 rounded bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
                         {i + 1}
                       </div>
                       <span className="text-sm font-medium text-slate-800 dark:text-slate-200">{emp.name}</span>
                     </div>
                     <div className="flex items-center gap-1 shrink-0">
                       <span className="text-sm font-bold text-slate-600 dark:text-slate-300">{emp.absentCount}</span>
                       <span className="text-xs text-foreground">days</span>
                     </div>
                   </div>
                 )) : (
                   <p className="text-sm text-foreground">No absent recorded.</p>
                 )}
               </div>
             </div>
           </CardContent>
         </Card>
         </TiltKpiCard>
         
         {/* Row 1: 2 Columns */}
         <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
           {currentRole !== 'branch_leader' && (
           /* Department Workforce Distribution */
           <TiltKpiCard className="lg:col-span-6">
           <Card className="kpi-interactive-card h-full p-4 border border-slate-100 dark:border-slate-700 bg-card flex flex-col rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
             <div className="flex justify-between items-center mb-4 border-b border-slate-100 dark:border-slate-800 pb-3">
               <div className="flex items-center gap-2">
                 <Building2 className="w-4 h-4 text-foreground" />
                 <div className="flex flex-col">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Department Workforce Distribution</h3>
                  <div className="text-xs text-foreground mt-0.5 italic">View employee distribution across departments and operational teams.</div>
                </div>
               </div>
             </div>
             
             <div className={`space-y-4 flex-1 pr-2 ${topDepartments.length > 5 ? 'overflow-y-auto custom-scrollbar max-h-[220px] custom-scrollbar' : 'overflow-y-visible'}`}>
               {topDepartments.sort((a:any, b:any) => b.attendanceRate - a.attendanceRate).map((dept: any, idx: number) => {
                 const deptRate = Math.max(0, Math.min(100, Number(dept.attendanceRate) || 0));
                 return (
                   <div key={idx} className="flex flex-col gap-1">
                     <div className="flex justify-between items-end">
                       <div className="flex flex-col">
                         <span className="text-[11px] font-bold text-[#1A1F36] dark:text-gray-200">{dept.name}</span>
                         <span className="text-[9px] text-foreground">{dept.count} Employees</span>
                       </div>
                       <span className={`text-[10px] font-black ${deptRate >= 90 ? 'text-emerald-500' : deptRate >= 75 ? 'text-amber-500' : 'text-red-500'}`}>{deptRate}%</span>
                     </div>
                     <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 flex overflow-hidden">
                       <div className={`h-full transition-all duration-500 ${deptRate >= 90 ? 'bg-emerald-500' : deptRate >= 75 ? 'bg-amber-500' : 'bg-[#ef4444]'}`} style={{ width: `${deptRate}%` }}></div>
                     </div>
                   </div>
                 );
               })}
             </div>
             
             <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center">
               <p className="text-[10px] font-semibold text-foreground flex items-center gap-1.5">
                 <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                 HQ operations represent {(departmentMetrics.reduce((sum:number,d:any)=>sum+d.value,0)/topKpi.totalHeadcount*100 || 0).toFixed(0)}% of workforce
               </p>
               <button className="text-xs font-bold text-foreground hover:text-[#942392] transition-colors flex items-center gap-1">View All <ChevronRight className="w-3 h-3" /></button>
             </div>
           </Card>
           </TiltKpiCard>
)}

        {/* Branch Workforce Distribution */}
        <TiltKpiCard fillHeight={false} className={currentRole === "branch_leader" ? "lg:col-span-12" : "lg:col-span-6"}>
        <Card className="kpi-interactive-card border border-slate-100 dark:border-slate-800/80 bg-card overflow-hidden flex flex-col h-fit rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
          <CardHeader className="pb-4 pt-5 px-6 border-b border-gray-100 dark:border-slate-800 flex flex-row items-start justify-between">
            <div className="flex flex-col">
              <CardTitle className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Average Attendance by Branch</CardTitle>
              <div className="text-xs text-foreground mt-0.5 italic">View average attendance performance across all company branches.</div>
            </div>

          </CardHeader>
          <CardContent className="pt-6 px-6 pb-6 flex-1 flex flex-col justify-between">
            <div className={`space-y-4 flex-1 pr-2 ${liveBranchRanking.length > 5 ? 'overflow-y-auto max-h-[220px]' : 'overflow-y-visible'}`}>
              <TooltipProvider>
                {liveBranchRanking.map((branch: any, idx: number) => {
                  return (
                    <div key={idx} className="flex flex-col gap-1">
                      <div className="flex justify-between items-end">
                        <div className="flex flex-col">
                          <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">{getBranchDisplayName(branch.branch)}</span>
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
                            ) : viewMode !== 'day' ? (
                              <div className={`h-full ${branch.rate >= 90 ? 'bg-emerald-500' : branch.rate >= 75 ? 'bg-amber-500' : 'bg-[#ef4444]'}`} style={{ width: `${Math.max(0, Math.min(100, branch.rate))}%` }}></div>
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
                          <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100 mb-2 border-b border-slate-100 dark:border-slate-800 pb-1">{getBranchDisplayName(branch.branch)}</p>
                          {branch.isUpcoming ? (
                            <p className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                              <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                              Upcoming
                            </p>
                          ) : (
                            <>
                              <div className="flex flex-col gap-1 text-[9px] text-slate-600 dark:text-slate-300 mb-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                                <p className="flex justify-between items-center gap-4"><span className="text-slate-600 dark:text-slate-300">Permanent Staff:</span> <span className="font-bold text-slate-800 dark:text-slate-200">{branch.permanentStaffCount}</span></p>
                                <p className="flex justify-between items-center gap-4"><span className="text-slate-600 dark:text-slate-300">Temporary In:</span> <span className="font-bold text-slate-800 dark:text-slate-200">{branch.temporaryIn}</span></p>
                                <p className="flex justify-between items-center gap-4"><span className="text-slate-600 dark:text-slate-300">Temporary Out:</span> <span className="font-bold text-slate-800 dark:text-slate-200">{branch.temporaryOut}</span></p>
                                <p className="flex justify-between items-center gap-4 font-black mt-1"><span className="text-slate-800 dark:text-slate-100">Expected Workforce:</span> <span className="font-bold text-slate-900 dark:text-white">{branch.totalEmployees}</span></p>
                              </div>
                              <div className="flex flex-col gap-1 text-[9px] text-slate-600 dark:text-slate-300">
                                {branch.isWeekend ? (
                                  <>
                                    <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-slate-400"></div>Weekend / Rest Day:</span> <span className="font-bold text-slate-700 dark:text-slate-300">{branch.totalEmployees}</span></p>
                                    <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-red-500"></div>Absent:</span> <span className="font-bold text-slate-700 dark:text-slate-300">0</span></p>
                                  </>
                                ) : (
                                  <>
                                    <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-[#10b981]"></div>Present (On Time):</span> <span className="font-bold text-emerald-600 dark:text-emerald-400">{branch.presentOnTime}</span></p>
                                    {branch.tempPresent > 0 && <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-[#8b4513]"></div>Temporary Present:</span> <span className="font-bold text-[#8b4513]">{branch.tempPresent}</span></p>}
                                    <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]"></div>Late {branch.tempLate > 0 && <span className="text-[8px] font-medium opacity-60">({branch.tempLate} Temp)</span>}:</span> <span className="font-bold text-amber-500 dark:text-amber-400">{branch.presentLate + branch.tempLate}</span></p>
                                    <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-pink-500"></div>Outstation:</span> <span className="font-bold text-pink-500 dark:text-pink-400">{branch.outstation}</span></p>
                                    <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-blue-500"></div>On Leave:</span> <span className="font-bold text-blue-500 dark:text-blue-400">{branch.onLeave}</span></p>
                                    <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-purple-500"></div>Company Leave:</span> <span className="font-bold text-purple-500 dark:text-purple-400">{branch.companyLeave}</span></p>
                                    <p className="flex justify-between items-center gap-4"><span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><div className="w-1.5 h-1.5 rounded-full bg-red-500"></div>Absent:</span> <span className="font-bold text-red-500 dark:text-red-400">{branch.absent}</span></p>
                                  </>
                                )}
                              </div>
                            </>
                          )}
                        </TooltipContent>
                      </UITooltip>
                    </div>
                  );
                })}
              </TooltipProvider>
              {liveBranchRanking.length === 0 && (
                <div className="text-center text-foreground text-xs py-10 font-medium">No branches found in this region.</div>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-gray-100 dark:border-slate-800 flex justify-between items-center">
              <p className="text-[10px] font-semibold text-foreground flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                Showing {liveBranchRanking.length} locations
                {liveBranchRanking.filter((b: any) => b.isWeekend).length > 0 && (
                  <span className="ml-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-foreground border border-slate-200 dark:border-slate-700">
                    {liveBranchRanking.filter((b: any) => b.isWeekend).length} on Weekend
                  </span>
                )}
              </p>
              <p 
                className="text-[10px] font-bold text-[#942392] cursor-pointer hover:underline flex items-center gap-1"
                onClick={() => navigate((currentRole === "head_of_department" || currentRole === "hod" || currentRole === "branch_leader") ? "/employees" : "/branches")}
              >
                View All <ChevronRight className="w-3 h-3" />
              </p>
            </div>
          </CardContent>
        </Card>
        </TiltKpiCard>
          </div>

         {/* Row 2: 3 Columns */}
         <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
           {/* Leave Distribution (Donut Chart) */}
           <TiltKpiCard>
           <Card className="kpi-interactive-card h-full p-4 border border-slate-100 dark:border-slate-700 bg-card flex flex-col rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
             <div className="flex justify-between items-start mb-2 border-b border-slate-100 dark:border-slate-800 pb-3">
               <div className="flex items-center gap-2">
                 <FileText className="w-4 h-4 text-foreground" />
                 <div className="flex flex-col">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Leave Distribution</h3>
                  <div className="text-xs text-foreground mt-0.5 italic">View employee leave usage breakdown by leave category.</div>
                </div>
               </div>
             </div>
             
             {totalLeaveCount > 0 ? (
                <div className="flex items-center flex-1 h-[140px]">
                  {(() => {
                    const pieSlices = (Array.isArray(leaveData) ? leaveData : []).filter(item => item.value > 0);
                    return (
                      <div className="w-[140px] h-[140px] relative">
                        <ResponsiveContainer width="100%" height="100%" minHeight={240}>
                          <PieChart>
                            <RechartsTooltip
                              wrapperStyle={{ zIndex: 100 }}
                              content={({ active, payload }) => {
                                if (active && payload && payload.length) {
                                  const slice = payload[0].payload;
                                  const count = slice.value;
                                  const pct = totalLeaveCount > 0 ? Math.round((count / totalLeaveCount) * 100) : 0;
                                  return (
                                    <div className="bg-slate-900/95 dark:bg-slate-800/95 text-white px-2.5 py-1.5 rounded-lg shadow-xl border border-slate-700/60 backdrop-blur-sm text-xs z-50 pointer-events-none">
                                      <div className="flex items-center gap-1.5 mb-0.5">
                                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: slice.color }} />
                                        <span className="font-bold text-slate-100">{slice.name}</span>
                                      </div>
                                      <div className="flex items-center justify-between gap-3 text-slate-300 text-[10px] font-medium">
                                        <span>Total: <b className="text-white font-black">{count}</b></span>
                                        <span className="text-emerald-400 font-bold">{pct}%</span>
                                      </div>
                                    </div>
                                  );
                                }
                                return null;
                              }}
                            />
                            <Pie
                              data={pieSlices}
                              innerRadius={45}
                              outerRadius={65}
                              paddingAngle={0}
                              dataKey="value"
                              stroke="none"
                            >
                              {pieSlices.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={entry.color} className="cursor-pointer outline-none hover:opacity-80 transition-opacity" />
                              ))}
                            </Pie>
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                          <span className="text-lg font-black text-slate-800 dark:text-slate-100 leading-none">{totalLeaveCount || 0}</span>
                          <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Total</span>
                        </div>
                      </div>
                    );
                  })()}
                  <div className="flex-1 pl-4 space-y-2">
                   {(Array.isArray(leaveData) ? leaveData : []).map((entry, idx) => (
                     <div key={idx} className="flex justify-between items-center">
                       <div className="flex items-center gap-1.5">
                         <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }}></span>
                         <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-200">{entry.name}</span>
                       </div>
                       <span className="text-[10px] font-black text-slate-800 dark:text-slate-100">{entry.value || 0}</span>
                     </div>
                   ))}
                 </div>
               </div>
             ) : (
               <div className="flex items-center justify-center flex-1 h-[140px] text-foreground text-xs italic bg-slate-50/50 dark:bg-slate-900/50 rounded-lg border border-slate-300 dark:border-slate-700 border-dashed">
                 No Leave Request History Available
               </div>
             )}

             <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
               <button className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#942392] dark:hover:text-purple-300 transition-colors flex items-center gap-1">View Details <ChevronRight className="w-3 h-3" /></button>
             </div>
           </Card>
           </TiltKpiCard>

           {/* Travel & Outstation Summary */}
           <TiltKpiCard>
           <Card className="kpi-interactive-card h-full p-5 border border-slate-200 dark:border-slate-800 flex flex-col relative bg-card rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
             {feedConnected && (
               <div className="absolute top-4 right-4 flex items-center gap-1 bg-red-500 text-white text-[9px] font-black px-2 py-1 rounded uppercase tracking-widest z-10 shadow-sm">
                 <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> LIVE
               </div>
             )}
             <div className="flex justify-between items-center mb-8 relative z-10 border-b border-slate-100 dark:border-slate-800 pb-3">
               <div className="flex flex-col">
                <CardTitle className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Travel & Outstation Summary</CardTitle>
                <div className="text-xs text-foreground mt-0.5 italic">Track employee movement, travel status, and outstation activities.</div>
              </div>
             </div>
             
             <div className="grid grid-cols-3 gap-2 mb-8">
               {(() => {
                 const currentOutstation = computedOutstation || outstationSummary || data.outstationAnalytics || {};
                 const completed = currentOutstation.completed ?? currentOutstation.completedEvents ?? currentOutstation.completedTrips ?? 0;
                 const upcoming = currentOutstation.upcoming ?? currentOutstation.upcomingEvents ?? currentOutstation.upcomingTrips ?? 0;
                 const cancelled = currentOutstation.cancelled ?? currentOutstation.cancelledEvents ?? currentOutstation.cancelledTrips ?? 0;
                 return (
                   <>
                     <div className="analytics-stat-pill flex flex-col items-center justify-center py-3 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50/50 dark:bg-slate-800/30">
                       <span className="text-[32px] font-black text-[#1E293B] dark:text-white leading-none mb-2">{completed}</span>
                       <span className="text-[10px] font-bold text-foreground uppercase tracking-widest text-center">Completed</span>
                     </div>
                     <div className="analytics-stat-pill flex flex-col items-center justify-center py-3 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50/50 dark:bg-slate-800/30">
                       <span className="text-[32px] font-black text-[#1E293B] dark:text-white leading-none mb-2">{upcoming}</span>
                       <span className="text-[10px] font-bold text-foreground uppercase tracking-widest text-center">Upcoming</span>
                     </div>
                     <div className="analytics-stat-pill flex flex-col items-center justify-center py-3 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50/50 dark:bg-slate-800/30">
                       <span className="text-[32px] font-black text-[#1E293B] dark:text-white leading-none mb-2">{cancelled}</span>
                       <span className="text-[10px] font-bold text-foreground uppercase tracking-widest text-center">Cancelled</span>
                     </div>
                   </>
                 );
               })()}
             </div>
             
             <p className="text-[10px] font-bold text-foreground uppercase tracking-widest mb-4">EVENT</p>
             <div className="space-y-4 flex-1 overflow-y-auto custom-scrollbar pr-1 mb-2">
               {(() => {
                 const upcomingEvents: string[] = computedOutstation?.upcomingEvents
                   || outstationSummary?.upcomingEvents
                   || data.outstationAnalytics?.upcomingEvents
                   || (Array.isArray(upcomingOutstationList) ? upcomingOutstationList.map((u: any) => u.title || u.project || u.destination).filter(Boolean) : []);
                 return upcomingEvents.length === 0 ? (
                 <div className="flex flex-col items-center justify-center h-full text-foreground py-4">
                   <Plane className="w-6 h-6 opacity-30 mb-2" />
                   <p className="text-[9px] font-bold uppercase tracking-widest">NO EVENTS RECORDED</p>
                 </div>
                 ) : upcomingEvents.map((eventName: string, i: number) => (
                   <div key={i} className="flex items-center gap-3">
                     <span className="text-[11px] font-bold text-[#3B66A7] truncate" title={eventName}>{eventName}</span>
                   </div>
                 ));
               })()}
             </div>

             <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-end items-center">
               <button onClick={() => navigate('/outstation/reports')} className="text-[11px] font-bold text-foreground hover:text-[#942392] transition-colors flex items-center gap-1">Explore <ChevronRight className="w-3 h-3" /></button>
             </div>
           </Card>
           </TiltKpiCard>

           {/* Workforce Movement */}
           <TiltKpiCard>
           <Card className="kpi-interactive-card h-full p-4 border border-slate-200 dark:border-slate-800 flex flex-col bg-card rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
             <div className="flex justify-between items-center mb-4 border-b border-slate-100 dark:border-slate-800 pb-3">
               <div className="flex items-center gap-2">
                 <Users className="w-4 h-4 text-foreground" />
                 <div className="flex flex-col">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Workforce Movement</h3>
                  <div className="text-xs text-foreground mt-0.5 italic">Monitor employee transfers, assignments, and workforce changes.</div>
                </div>
               </div>
             </div>
             
             <div className="grid grid-cols-2 gap-3 flex-1">
               <div className="analytics-stat-pill flex flex-col justify-center items-center py-2 bg-[#DCFCE7] dark:bg-emerald-950/40 border border-transparent dark:border-emerald-800/40 rounded-[24px] shadow-[0_4px_20px_rgb(0,0,0,0.04)]">
                 <span className="text-2xl font-black text-emerald-700 dark:text-emerald-300 mb-0.5">+{movement.newJoiners || 0}</span>
                 <p className="text-[10px] font-bold text-emerald-900 dark:text-emerald-200 uppercase tracking-wider">New Joiners</p>
                 <p className="text-[8px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">{month === 'all' ? year : new Date(parseInt(year), parseInt(month) - 1).toLocaleString('en-US', {month: 'short', year: 'numeric'})}</p>
               </div>
               <div className="analytics-stat-pill flex flex-col justify-center items-center py-2 bg-[#FEE2E2] dark:bg-rose-950/40 border border-transparent dark:border-rose-800/40 rounded-[24px] shadow-[0_4px_20px_rgb(0,0,0,0.04)]">
                 <span className="text-2xl font-black text-rose-700 dark:text-rose-300 mb-0.5">-{movement.resigned || 0}</span>
                 <p className="text-[10px] font-bold text-rose-900 dark:text-rose-200 uppercase tracking-wider">Resigned</p>
                 <p className="text-[8px] font-bold text-rose-600 dark:text-rose-400 mt-0.5">{month === 'all' ? year : new Date(parseInt(year), parseInt(month) - 1).toLocaleString('en-US', {month: 'short', year: 'numeric'})}</p>
               </div>
               <div className="analytics-stat-pill col-span-2 flex flex-col justify-center items-center py-2 bg-[#F8FAFC] dark:bg-slate-800/60 border border-transparent dark:border-slate-700 rounded-[24px] shadow-[0_4px_20px_rgb(0,0,0,0.04)] text-center">
                 <span className="text-xl font-black text-slate-700 dark:text-slate-200 mb-0.5">{movement.transferred || 0}</span>
                 <p className="text-[9px] font-bold text-foreground uppercase tracking-wider">Transferred</p>
               </div>
             </div>
             <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
               <button onClick={() => { if(!["branch_leader", "head_of_department"].includes(currentRole || "")) navigate("/employees"); }} className="text-xs font-bold text-foreground hover:text-[#942392] transition-colors flex items-center gap-1">Open Report <ChevronRight className="w-3 h-3" /></button>
             </div>
           </Card>
           </TiltKpiCard>
          </div>
          </div>

        {/* Row 3: Employees Requiring Attention */}
         <div className="w-full mb-6">
           <TiltKpiCard fillHeight={false} delayMs={420}>
           <EmployeesRequiringAttentionCard
             data={data.performance?.attentionEmployees || []}
             variant="grid"
             onEmployeeClick={(id: string) => onEmployeeClick?.(id)}
             className="kpi-interactive-card"
           />
           </TiltKpiCard>
         </div>
     </div>
  )
}
