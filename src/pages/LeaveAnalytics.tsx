import { writePrintDocument } from '@/utils/security';
import { useState, useEffect, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { useRole } from "@/contexts/RoleContext";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import { useNavigate } from "react-router-dom";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StaffProfileDialog } from '@/components/shared/StaffProfileDialog';
import { EmployeesRequiringAttentionCard } from '@/components/shared/EmployeesRequiringAttentionCard';
import { Badge } from "@/components/ui/badge";
import { Tooltip as RadixTooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { YearPopover } from "@/components/shared/YearPopover";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
  LabelList,
} from "recharts";
import {
  PieChart as PieChartIcon,
  Filter,
  Loader2,
  FileBarChart2,
  CheckCircle2,
  XCircle,
  TrendingUp,
  Award,
  Users,
  Download,
  RefreshCw,
  ChevronDown,
  FileText,
  FileSpreadsheet,
  CalendarCheck,
  BriefcaseMedical,
  CalendarDays,
  Umbrella,
  AlertCircle,
  MoreHorizontal,
  ArrowRight,
} from "lucide-react";
import { 
  BarChart3, Calendar as CalendarIcon, Clock, MapPin, Search, ShieldAlert, Check, X, ShieldCheck, HelpCircle, Layers, Building2, ChevronLeft, ChevronRight, CheckSquare, ListFilter, SlidersHorizontal, Activity, Sparkles 
} from "lucide-react";
import { API_BASE_URL } from "../config/api";
import { ExportDropdown } from "@/components/shared/ExportDropdown";
import PageActions, { PageToolbar } from "@/components/layout/PageActions";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

const getDisplayStatus = (status: string) => {
  switch (status) {
    case "Pending HOD":
    case "Pending Head of Department":
      return "Awaiting Head of Department Approval";
    case "Pending Operation":
    case "Pending Operation Manager":
    case "Pending Finance":
    case "Pending Finance Manager":
      return "Awaiting Operation Manager Approval";
    case "Pending MD":
    case "Pending Managing Director":
      return "Awaiting Managing Director Approval";
    case "Pending Branch Leader":
      return "Awaiting Branch Leader Approval";
    case "Pending Assure Leader":
    case "Pending Assure":
      return "Awaiting Assure Leader Approval";
    case "Pending Administrative Assistant":
    case "Pending Administrative Assistant Approval":
    case "Pending Administrative":
      return "Awaiting Administrative Assistant Approval";
    case "Pending General Manager":
    case "Pending General Manager Approval":
      return "Awaiting General Manager Approval";
    default:
      if (status && status.startsWith("Pending ")) {
        const rolePart = status.replace(/^Pending\s+/, "");
        return `Awaiting ${rolePart} Approval`;
      }
      return status;
  }
};

// ─── Types ────────────────────────────────────────────────────────────────────
interface LeaveRecord {
  leave_id: number;
  user_id: string;
  full_name: string;
  branch: string;
  department?: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  days: number;
  status: string;
  reason?: string;
  role?: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────
const LEAVE_TYPES = [
  "Annual/Emergency Leave",
  "Sick Leave",
  "Replacement Leave",
  "Unpaid Leave",
];

const PIE_COLORS: Record<string, string> = {
  "Annual/Emergency Leave": "#3B82F6", // Blue
  "Sick Leave": "#16A34A", // Emerald
  "Replacement Leave": "#EAB308", // Amber
  "Unpaid Leave": "#DC2626", // Red
};

const FALLBACK_COLORS = [
  "#3B82F6",
  "#16A34A",
  "#EAB308",
  "#DC2626",
  "#8B5CF6",
  "#64748B",
];

const leaveTypeStyles: Record<
  string,
  { color: string; barColor: string; bgColor: string; icon: any; label: string }
> = {
  "Sick Leave": {
    color: "text-[#16A34A]",
    barColor: "bg-[#16A34A]",
    bgColor: "bg-[#16A34A]/10",
    icon: BriefcaseMedical,
    label: "Medical Leave",
  },
  "Annual/Emergency Leave": {
    color: "text-[#3B82F6]",
    barColor: "bg-[#3B82F6]",
    bgColor: "bg-[#3B82F6]/10",
    icon: Umbrella,
    label: "Annual Vacation",
  },
  "Replacement Leave": {
    color: "text-[#EAB308]",
    barColor: "bg-[#EAB308]",
    bgColor: "bg-[#EAB308]/10",
    icon: RefreshCw,
    label: "Replacement Leave",
  },
  "Unpaid Leave": {
    color: "text-[#DC2626]",
    barColor: "bg-[#DC2626]",
    bgColor: "bg-[#DC2626]/10",
    icon: AlertCircle,
    label: "Unpaid Leave",
  },
};

const fallbackStyle = {
  color: "text-[#64748B]",
  barColor: "bg-[#64748B]",
  bgColor: "bg-[#64748B]/10",
  icon: MoreHorizontal,
  label: "Other Leave",
};

const MONTHS = [
  { value: "all", label: "All Months" },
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

const YEARS = ["2027", "2026", "2025", "2024"];

const BRANCH_NAMES: Record<string, string> = {
  HQ: "Rayhar HQ",
  KMM: "Kemaman",
  TGG: "Kuala Terengganu",
  CNH: "Cheneh",
  KBG: "Kuala Berang",
  DGN: "Dungun",
  JTH: "Jertih",
  KBR: "Kota Bharu",
  RMP: "Rompin",
  MZM: "Muadzam Shah",
  SHA: "Shah Alam",
  BBB: "Bandar Baru Bangi",
  KUL: "Kuala Lumpur",
  IPH: "Ipoh",
  MJG: "Manjung",
  MLK: "Melaka",
  KKS: "Kuala Kangsar",
  TWU: "Tawau",
  SNS: "Seremban",
  AOR: "Alor Setar",
  BTM: "Bertam",
  BTP: "Batu Pahat",
  JB: "Johor Bharu",
  JHB: "Johor Bharu",
  SEP: "Sepang",
  KUA: "Kuantan",
};

// Convert any string to Proper Case (title case), e.g. "SEPANG" -> "Sepang"
function toProperCase(str: string): string {
  if (!str) return str;
  return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

const BRANCHES = [
  "All Branches",
  "HQ",
  "KMM",
  "TGG",
  "CNH",
  "KBG",
  "DGN",
  "JTH",
  "KBR",
  "RMP",
  "MZM",
  "TWU",
  "AOR",
  "BTM",
  "KKS",
  "SHA",
  "BBB",
  "KUL",
  "IPH",
  "MJG",
  "MLK",
  "SNS",
  "JB",
  "BTP",
  "SEP",
];

// ─── Custom Pie Label ─────────────────────────────────────────────────────────
const renderCustomLabel = ({
  cx,
  cy,
  midAngle,
  outerRadius,
  percent,
  value,
}: any) => {
  if (percent < 0.05) return null;
  const RADIAN = Math.PI / 180;
  const r = outerRadius + 28;
  const x = cx + r * Math.cos(-midAngle * RADIAN);
  const y = cy + r * Math.sin(-midAngle * RADIAN);
  return (
    <text
      x={x}
      y={y}
      fill="currentColor"
      textAnchor={x > cx ? "start" : "end"}
      dominantBaseline="central"
      className="text-foreground"
      style={{ fontSize: 11, fontWeight: 900, textTransform: "uppercase" }}
    >
      {value}
    </text>
  );
};

// ─── Stat Card ────────────────────────────────────────────────────────────────
function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  badgeText,
  bgClass,
  borderClass,
  textClass,
  iconBgClass,
  badgeBgClass,
  loading,
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ElementType;
  badgeText?: string;
  bgClass: string;
  borderClass: string;
  textClass: string;
  iconBgClass: string;
  badgeBgClass: string;
  loading: boolean;
}) {
  return (
    <Card
      className={`relative overflow-hidden border border-gray-200 dark:border-slate-800/80 shadow-sm border-l-4 ${borderClass.replace('bg-', 'border-l-')} ${bgClass} rounded-[20px]`}
    >
      
      <CardContent className="p-4 sm:p-5 pl-5 sm:pl-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p
              className={`text-[10px] font-black uppercase tracking-[0.05em] ${textClass}`}
            >
              {label}
            </p>
            {loading ? (
              <div className="mt-2 h-7 w-16 bg-black/10 rounded-lg animate-pulse" />
            ) : (
              <p
                className={`mt-1.5 font-black leading-none ${textClass} ${
                  typeof value === "string" && value.length > 15
                    ? "text-xl sm:text-2xl leading-tight"
                    : "text-[28px] sm:text-[32px] tracking-tight"
                }`}
              >
                {value}
              </p>
            )}

            {(badgeText || sub) && (
              <div className="mt-3.5 space-y-1.5">
                {badgeText && (
                  <Badge
                    variant="outline"
                    className={`font-bold uppercase text-[9px] px-2 py-0.5 border-none ${badgeBgClass} ${textClass}`}
                  >
                    {badgeText}
                  </Badge>
                )}
                {sub && !loading && (
                  <p className="text-[9px] font-bold text-foreground/80 uppercase tracking-widest truncate">
                    {sub}
                  </p>
                )}
              </div>
            )}
          </div>
          <div
            className={`h-10 w-10 sm:h-11 sm:w-11 rounded-[14px] shrink-0 flex items-center justify-center ${iconBgClass} ${textClass}`}
          >
            <Icon className="w-[18px] sm:w-5 sm:h-5" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────
export default function LeaveAnalytics() {
  const { role, scopeType, hasPermission, userBranch, userDepartment, loading: roleLoading } = useRole();
  const { activeCompany } = useCompany();
  const navigate = useNavigate();

  // State to hold portal target
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [branchLimit, setBranchLimit] = useState<number>(10);
  const [branchPage, setBranchPage] = useState<number>(1);

  useEffect(() => {
    // Locate the portal target in the PageHeader after mount
    setPortalTarget(document.getElementById("page-header-actions"));
  }, []);

  // Identify scoped roles
  const isBranchLeader = scopeType === "Branch Data Only" || (!scopeType && role === "branch_leader");
  const isHOD = scopeType === "Department Data Only" || (!scopeType && role === "head_of_department");
  const isScopedRole = isBranchLeader || isHOD;

  // Redirect roles that are not allowed
  useEffect(() => {
    if (
      !roleLoading &&
      !hasPermission("analytics.leave") &&
      role !== "hr_admin" &&
      role !== "managing_director" &&
      role !== "operation_manager" &&
      role !== "branch_leader" &&
      role !== "head_of_department" &&
      scopeType !== "Branch Data Only" &&
      scopeType !== "Department Data Only" &&
      scopeType !== "Company Staff Data" &&
      scopeType !== "Parent Group Data"
    ) {
      navigate("/");
    }
  }, [role, scopeType, hasPermission, roleLoading, navigate]);



  // ─ Filter state ─
  const [viewType, setViewType] = useState<"day" | "month" | "year">("month");
  const [selectedMonth, setSelectedMonth] = useState("all");
  const [selectedYear, setSelectedYear] = useState(
    new Date().getFullYear().toString(),
  );
  const [selectedDate, setSelectedDate] = useState(() => {
    const tzOffset = new Date().getTimezoneOffset() * 60000;
    return (new Date(Date.now() - tzOffset)).toISOString().slice(0, 10);
  });
  const [selectedMonthYear, setSelectedMonthYear] = useState(() => {
    const tzOffset = new Date().getTimezoneOffset() * 60000;
    return (new Date(Date.now() - tzOffset)).toISOString().slice(0, 7);
  });
  const [selectedBranch, setSelectedBranch] = useState("All Branches");
  const [selectedType, setSelectedType] = useState("All Types");
  const [selectedStatus, setSelectedStatus] = useState("All");
  const [branchMap, setBranchMap] = useState<Record<string, string>>(BRANCH_NAMES);

  const fetchBranches = useCallback(() => {
    fetch(`${API_BASE_URL}/api/branches`)
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.branches)) {
          const map = { ...BRANCH_NAMES };
          d.branches.forEach((b: any) => {
            map[b.code] = b.name;
          });
          setBranchMap(map);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchBranches();
    window.addEventListener('app:refresh', fetchBranches);
    window.addEventListener('rayhar_branches_updated', fetchBranches);
    return () => {
      window.removeEventListener('app:refresh', fetchBranches);
      window.removeEventListener('rayhar_branches_updated', fetchBranches);
    };
  }, [fetchBranches]);

  const dynamicBranchList = useMemo(() => {
    const fromMap = Object.keys(branchMap);
    const combined = Array.from(new Set([...fromMap, ...BRANCHES.filter(b => b !== "All Branches")]));
    return ["All Branches", ...combined];
  }, [branchMap]);


  const monthLabel = selectedMonth === "all" ? "Monthly" : MONTHS.find((m) => m.value === selectedMonth)?.label || "Monthly";

  // ─ Data state ─
  const [records, setRecords] = useState<LeaveRecord[]>([]);
  const [allEmployees, setAllEmployees] = useState<any[]>([]);
  const [entitlements, setEntitlements] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const QUOTA_PER_EMPLOYEE = 14;
  const [lastFetched, setLastFetched] = useState<Date | null>(null);

  const [hoveredTrend, setHoveredTrend] = useState<string | null>(null);
  const [hoveredSeason, setHoveredSeason] = useState<string | null>(null);
  const [hoveredDept, setHoveredDept] = useState<string | null>(null);
  const [hoveredBranch, setHoveredBranch] = useState<string | null>(null);
  const [hoveredLeaveType, setHoveredLeaveType] = useState<any | null>(null);

  const [attendanceStats, setAttendanceStats] = useState({
    presentToday: 0,
    lateArrivals: 0,
    absentToday: 0,
    attendanceRate: 0,
    outstation: 0,
  });

  const [lists, setLists] = useState({
    present: [] as string[],
    onLeave: [] as string[],
    outstation: [] as string[],
    absent: [] as string[],
  });

  // ─ Fetch leave requests & attendance stats (scope-aware) ─────────────────
  const fetchData = async () => {
    setLoading(true);
    try {
      // Build params based on role scope
      const params = new URLSearchParams(
        isBranchLeader
          ? { role: "branch_leader", branch: userBranch, department: "" }
          : isHOD
          ? { role: "head_of_department", branch: userBranch, department: userDepartment }
          : { role: "hr_admin", branch: "", department: "" }
      );
      params.append('company_id', String(activeCompany?.id || 1));

      const statsQuery = (isBranchLeader
        ? `userId=ADMIN&role=branch_leader&branch=${encodeURIComponent(userBranch)}`
        : isHOD
        ? `userId=ADMIN&role=head_of_department&branch=${encodeURIComponent(userBranch)}&department=${encodeURIComponent(userDepartment)}`
        : `userId=ADMIN&role=hr_admin&branch=All`) + `&company_id=${activeCompany?.id || 1}`;

      const dateParam = new Date().toISOString().split('T')[0];
      const listQuery = (isBranchLeader
        ? `date=${dateParam}&role=branch_leader&branch=${encodeURIComponent(userBranch)}&department=`
        : isHOD
        ? `date=${dateParam}&role=head_of_department&branch=${encodeURIComponent(userBranch)}&department=${encodeURIComponent(userDepartment)}`
        : `date=${dateParam}&role=hr_admin&branch=&department=`) + `&company_id=${activeCompany?.id || 1}`;

      const empParams = (isBranchLeader
        ? `role=branch_leader&branch=${encodeURIComponent(userBranch)}&department=`
        : isHOD
        ? `role=head_of_department&branch=${encodeURIComponent(userBranch)}&department=${encodeURIComponent(userDepartment)}`
        : `role=hr_admin&branch=&department=`) + `&company_id=${activeCompany?.id || 1}`;

      const [leaveRes, statsRes, presentRes, absentRes, outstationRes, onLeaveRes, entRes, empRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/leave-requests?${params}`, { headers: { 'x-company-id': String(activeCompany?.id || 1) } }),
        fetch(`${API_BASE_URL}/api/dashboard-stats?${statsQuery}`, { headers: { 'x-company-id': String(activeCompany?.id || 1) } }),
        fetch(`${API_BASE_URL}/api/reports/daily-attendance?${listQuery}`, { headers: { 'x-company-id': String(activeCompany?.id || 1) } }),
        fetch(`${API_BASE_URL}/api/reports/absent-employees?${listQuery}`, { headers: { 'x-company-id': String(activeCompany?.id || 1) } }),
        fetch(`${API_BASE_URL}/api/outstation?${listQuery.replace(`date=${dateParam}&`, '')}`, { headers: { 'x-company-id': String(activeCompany?.id || 1) } }),
        fetch(`${API_BASE_URL}/api/reports/on-leave-employees?${listQuery}`, { headers: { 'x-company-id': String(activeCompany?.id || 1) } }),
        fetch(`${API_BASE_URL}/api/leave-entitlements?${params}`, { headers: { 'x-company-id': String(activeCompany?.id || 1) } }),
        fetch(`${API_BASE_URL}/api/employees?${empParams}&status=Active`, { headers: { 'x-company-id': String(activeCompany?.id || 1) } })
      ]);

      const data = await leaveRes.json();
      const statsData = await statsRes.json();
      
      const presentData = await presentRes.json().catch(() => ({ success: false }));
      const absentData = await absentRes.json().catch(() => ({ success: false }));
      const outstationData = await outstationRes.json().catch(() => ({ success: false }));
      const onLeaveData = await onLeaveRes.json().catch(() => ({ success: false }));
      const entData = await entRes.json().catch(() => ({ success: false }));
      const empData = await empRes.json().catch(() => ({ success: false }));

      if (empData.success && Array.isArray(empData.employees)) {
        setAllEmployees(empData.employees);
      }

      const entList = entData.entitlements || entData.data;
      const entMap: Record<string, any> = Object.create(null);
      if (entData.success && Array.isArray(entList)) {
        entList.forEach((e: any) => {
          const quota = Number(e.total_entitled ?? (Number(e.balance || 0) + Number(e.annual_days_used || 0)));
          if (e.user_id) entMap[e.user_id] = quota;
          if (e.employee) entMap[e.employee] = quota;
          if (e.id) entMap[e.id] = quota;
        });
      }
      if (empData.success && Array.isArray(empData.employees)) {
        empData.employees.forEach((emp: any) => {
          if (entMap[emp.user_id] === undefined) {
            const ent = Number(emp.annual_leave_entitlement ?? 14) + Number(emp.annual_adj || 0);
            entMap[emp.user_id] = ent;
          }
          if (emp.full_name && entMap[emp.full_name] === undefined) {
            entMap[emp.full_name] = entMap[emp.user_id];
          }
        });
      }
      setEntitlements(entMap);

      if (data.success && Array.isArray(data.leaveRequests)) {
        const formatted: LeaveRecord[] = (Array.isArray(data.leaveRequests) ? data.leaveRequests : []).map((r: any) => ({
          leave_id: r.leave_id,
          user_id: r.user_id,
          full_name: r.full_name || r.user_id,
          branch: r.branch || "HQ",
          department: r.department,
          leave_type: r.leave_type,
          start_date: r.start_date,
          end_date: r.end_date,
          days: Number(r.days || 0),
          status: r.status || "Pending HOD",
          reason: r.reason,
          role: r.role,
        }));
        setRecords(formatted);
        setLastFetched(new Date());
      }

      let newLists = { present: [] as string[], onLeave: [] as string[], outstation: [] as string[], absent: [] as string[] };
      if (presentData.success) {
        newLists.present = (Array.isArray(presentData.attendance) ? presentData.attendance : []).filter((a: any) => a.clock_in).map((a: any) => a.full_name);
      }
      if (absentData.success) {
        newLists.absent = (Array.isArray(absentData.data) ? absentData.data : []).map((a: any) => a.full_name);
      }
      if (outstationData.success) {
        newLists.outstation = (Array.isArray(outstationData.data) ? outstationData.data : []).map((a: any) => a.full_name);
      }
      if (onLeaveData.success) {
        newLists.onLeave = (Array.isArray(onLeaveData.data) ? onLeaveData.data : []).map((a: any) => a.full_name);
      }
      setLists(newLists);

      if (statsData.success && statsData.stats) {
        const s = statsData.stats;
        const total = s.totalEmployees || 0;
        const present = newLists.present.length > 0 ? newLists.present.length : (s.presentToday || 0);
        const late = s.lateArrivals || 0;
        const onLeave = newLists.onLeave.length > 0 ? newLists.onLeave.length : (s.onLeave || 0);
        const outstation = newLists.outstation.length > 0 ? newLists.outstation.length : (s.outstation || 0);
        const absent = newLists.absent.length > 0 ? newLists.absent.length : Math.max(0, total - present - onLeave - outstation);
        const rate =
          total - onLeave - outstation > 0
            ? Math.round((present / (total - onLeave - outstation)) * 100)
            : 0;

        setAttendanceStats({
          presentToday: present,
          lateArrivals: late,
          absentToday: absent,
          attendanceRate: rate,
          outstation: outstation,
        });
      }
    } catch (err) {
      console.error("LeaveAnalytics fetch error:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchData();
    const handleCompSwitch = () => {
      void fetchData();
    };
    window.addEventListener('rayhar_company_switched', handleCompSwitch);
    return () => window.removeEventListener('rayhar_company_switched', handleCompSwitch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, userBranch, userDepartment, activeCompany?.id]);

  // ─ Staff-level summary (for Branch Leader / HOD) ─────────────────────────
  const staffSummary = useMemo(() => {
    const map: Record<string, any> = Object.create(null);
    
    allEmployees.forEach(emp => {
      const annualEnt = entitlements[emp.user_id] ?? 
        ((emp.annual_leave_entitlement !== undefined && emp.annual_leave_entitlement !== null) 
          ? (Number(emp.annual_leave_entitlement) + Number(emp.annual_adj || 0))
          : QUOTA_PER_EMPLOYEE);

      map[emp.user_id] = {
        id: emp.user_id,
        name: emp.full_name,
        total: 0,
        approved: 0,
        rejected: 0,
        pending: 0,
        days: 0,
        annualDays: 0,
        department: emp.department || "General",
        branch: emp.branch || "HQ",
        quota: annualEnt,
        rawRole: emp.role || "employee"
      };
    });
    records.forEach((r) => {
      if (!map[r.user_id]) {
        const annualEnt = entitlements[r.user_id] || QUOTA_PER_EMPLOYEE;
        map[r.user_id] = { 
          id: r.user_id,
          name: r.full_name, 
          total: 0, 
          approved: 0, 
          rejected: 0, 
          pending: 0,
          days: 0,
          annualDays: 0,
          department: r.department || "General",
          branch: r.branch || "HQ",
          quota: annualEnt,
          rawRole: r.role || "employee"
        };
      }
      map[r.user_id].total++;
      if (r.status === "Approved") {
        map[r.user_id].approved++;
        map[r.user_id].days += r.days;
        const lt = (r.leave_type || "").toLowerCase();
        if (lt.includes("annual") || lt.includes("emergency") || lt.includes("tahunan") || lt.includes("kecemasan")) {
          map[r.user_id].annualDays += r.days;
        }
      } else if (r.status === "Rejected") {
        map[r.user_id].rejected++;
      } else {
        map[r.user_id].pending++;
      }
    });
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [records, entitlements, allEmployees]);

  // ─ Filter logic ─────────────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    return records.filter((r) => {
      const d = new Date(r.start_date);
      
      // Date filter based on viewType
      if (viewType === "day") {
        if (selectedDate) {
           // Local date string comparison
           const tzOffset = d.getTimezoneOffset() * 60000;
           const localISOTime = (new Date(d.getTime() - tzOffset)).toISOString().slice(0, 10);
           if (localISOTime !== selectedDate) return false;
        }
      } else if (viewType === "month") {
        if (selectedMonthYear) {
          const tzOffset = d.getTimezoneOffset() * 60000;
          const localMonthStr = (new Date(d.getTime() - tzOffset)).toISOString().slice(0, 7);
          if (selectedMonthYear.endsWith('-all')) {
            if (localMonthStr.split('-')[0] !== selectedMonthYear.split('-')[0]) return false;
          } else if (localMonthStr !== selectedMonthYear) {
            return false;
          }
        }
      } else if (viewType === "year") {
        if (selectedYear && d.getFullYear().toString() !== selectedYear) return false;
      }

      // Branch filter
      if (selectedBranch !== "All Branches" && r.branch !== selectedBranch)
        return false;
      // Type filter
      if (selectedType !== "All Types" && r.leave_type !== selectedType)
        return false;
      // Status filter
      if (selectedStatus === "Approved" && r.status !== "Approved")
        return false;
      if (selectedStatus === "Rejected" && r.status !== "Rejected")
        return false;
      if (selectedStatus === "Pending" && !r.status.startsWith("Pending"))
        return false;
      return true;
    });
  }, [
    records,
    viewType,
    selectedDate,
    selectedMonthYear,
    selectedMonth,
    selectedYear,
    selectedBranch,
    selectedType,
    selectedStatus,
  ]);

  // ─ Derived analytics ────────────────────────────────────────────────────────
  const total = filtered.length;
  const approved = filtered.filter((r) => r.status === "Approved").length;
  const rejected = filtered.filter((r) => r.status === "Rejected").length;
  const pending = filtered.filter((r) => (r.status || "").startsWith("Pending")).length;
  const totalDays = filtered.reduce((sum, r) => sum + r.days, 0);
  const uniqueEmployees = staffSummary.length;
  const avgLeaveDays = total > 0 && uniqueEmployees > 0 ? (totalDays / uniqueEmployees).toFixed(1) : "0";
  const sickLeaveRate = total > 0 ? Math.round((filtered.filter(r => r.leave_type === "Sick Leave").length / total) * 100) : 0;

  // Leave type distribution
  const typeDistribution = useMemo(() => {
    const counts: Record<string, any> = Object.create(null);
    filtered.forEach((r) => {
      counts[r.leave_type] = (counts[r.leave_type] || 0) + 1;
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, value]) => ({ name, value }));
  }, [filtered]);

  const mostCommonType = typeDistribution[0]?.name ?? "N/A";

  // Calculate applications submitted in the current real-world month
  const thisMonthCount = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    return records.filter((r) => {
      if (!r.start_date) return false;
      const d = new Date(r.start_date);
      return d.getFullYear() === currentYear && d.getMonth() === currentMonth;
    }).length;
  }, [records]);

  // Previous period records matching active filters (for accurate trend comparisons)
  const { prevFiltered, periodLabel } = useMemo(() => {
    let prevMatcher: (d: Date) => boolean;
    let label = "vs last month";

    if (viewType === "year") {
      const yr = parseInt(selectedYear, 10) || new Date().getFullYear();
      prevMatcher = (d: Date) => d.getFullYear() === yr - 1;
      label = "vs last year";
    } else if (viewType === "day") {
      const dObj = new Date(selectedDate);
      dObj.setDate(dObj.getDate() - 1);
      const tzOffset = dObj.getTimezoneOffset() * 60000;
      const prevDateStr = new Date(dObj.getTime() - tzOffset).toISOString().slice(0, 10);
      prevMatcher = (d: Date) => {
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().slice(0, 10) === prevDateStr;
      };
      label = "vs yesterday";
    } else {
      // Month view
      let yr: number;
      let mo: number;
      if (selectedMonthYear && !selectedMonthYear.endsWith("-all")) {
        const parts = selectedMonthYear.split("-");
        yr = parseInt(parts[0], 10);
        mo = parseInt(parts[1], 10);
      } else {
        const now = new Date();
        yr = now.getFullYear();
        mo = now.getMonth() + 1;
      }
      const prevYr = mo === 1 ? yr - 1 : yr;
      const prevMo = mo === 1 ? 12 : mo - 1;
      const prevStr = `${prevYr}-${String(prevMo).padStart(2, "0")}`;

      prevMatcher = (d: Date) => {
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().slice(0, 7) === prevStr;
      };
      label = "vs last month";
    }

    const prevList = records.filter((r) => {
      if (!r.start_date) return false;
      const d = new Date(r.start_date);
      if (isNaN(d.getTime()) || !prevMatcher(d)) return false;

      if (selectedBranch !== "All Branches" && r.branch !== selectedBranch) return false;
      if (selectedType !== "All Types" && r.leave_type !== selectedType) return false;
      if (selectedStatus === "Approved" && r.status !== "Approved") return false;
      if (selectedStatus === "Rejected" && r.status !== "Rejected") return false;
      if (selectedStatus === "Pending" && !(r.status && r.status.startsWith("Pending"))) return false;
      return true;
    });

    return { prevFiltered: prevList, periodLabel: label };
  }, [records, viewType, selectedYear, selectedDate, selectedMonthYear, selectedBranch, selectedType, selectedStatus]);

  // Top Growing Type (Leave category with highest volume increase compared to previous period)
  const topGrowingData = useMemo(() => {
    let curMatcher: (d: Date) => boolean;
    let prevMatcher: (d: Date) => boolean;
    let label = "vs last month";

    if (viewType === "year") {
      const yr = parseInt(selectedYear, 10) || new Date().getFullYear();
      curMatcher = (d: Date) => d.getFullYear() === yr;
      prevMatcher = (d: Date) => d.getFullYear() === yr - 1;
      label = "vs last year";
    } else if (viewType === "day") {
      const curDateStr = selectedDate;
      const dObj = new Date(selectedDate);
      dObj.setDate(dObj.getDate() - 1);
      const tzOffset = dObj.getTimezoneOffset() * 60000;
      const prevDateStr = new Date(dObj.getTime() - tzOffset).toISOString().slice(0, 10);
      curMatcher = (d: Date) => {
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().slice(0, 10) === curDateStr;
      };
      prevMatcher = (d: Date) => {
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().slice(0, 10) === prevDateStr;
      };
      label = "vs yesterday";
    } else {
      let yr: number;
      let mo: number;
      if (selectedMonthYear && !selectedMonthYear.endsWith("-all")) {
        const parts = selectedMonthYear.split("-");
        yr = parseInt(parts[0], 10);
        mo = parseInt(parts[1], 10);
      } else {
        const now = new Date();
        yr = now.getFullYear();
        mo = now.getMonth() + 1;
      }
      const prevYr = mo === 1 ? yr - 1 : yr;
      const prevMo = mo === 1 ? 12 : mo - 1;
      const curStr = `${yr}-${String(mo).padStart(2, "0")}`;
      const prevStr = `${prevYr}-${String(prevMo).padStart(2, "0")}`;

      curMatcher = (d: Date) => {
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().slice(0, 7) === curStr;
      };
      prevMatcher = (d: Date) => {
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().slice(0, 7) === prevStr;
      };
      label = "vs last month";
    }

    const branchMatch = (r: LeaveRecord) =>
      selectedBranch === "All Branches" || r.branch === selectedBranch;

    const allTypes = new Set<string>(LEAVE_TYPES);
    records.forEach((r) => {
      if (r.leave_type) allTypes.add(r.leave_type);
    });

    const categoryStats = Array.from(allTypes).map((type) => {
      let curCount = 0;
      let prevCount = 0;

      records.forEach((r) => {
        if (!r.start_date || !branchMatch(r) || r.leave_type !== type) return;
        const d = new Date(r.start_date);
        if (isNaN(d.getTime())) return;
        if (curMatcher(d)) curCount++;
        if (prevMatcher(d)) prevCount++;
      });

      const diff = curCount - prevCount;
      let pct = 0;
      if (prevCount > 0) {
        pct = Math.round((diff / prevCount) * 100);
      } else if (curCount > 0) {
        pct = 100;
      }

      return { type, curCount, prevCount, diff, pct };
    });

    const activeStats = categoryStats.filter((c) => c.curCount > 0 || c.prevCount > 0);

    if (activeStats.length === 0) {
      return {
        name: typeDistribution[0]?.name || "N/A",
        text: "—",
        colorClass: "text-slate-500",
        periodLabel: label,
      };
    }

    activeStats.sort((a, b) => {
      if (b.diff !== a.diff) return b.diff - a.diff;
      if (b.pct !== a.pct) return b.pct - a.pct;
      return b.curCount - a.curCount;
    });

    const top = activeStats[0];
    let text = "0%";
    let colorClass = "text-slate-500";

    if (top.prevCount === 0 && top.curCount > 0) {
      text = `+${top.curCount} new`;
      colorClass = "text-emerald-600";
    } else if (top.pct > 0) {
      text = `↑ ${top.pct}%`;
      colorClass = "text-emerald-600";
    } else if (top.pct < 0) {
      text = `↓ ${Math.abs(top.pct)}%`;
      colorClass = "text-rose-600";
    } else {
      text = "0%";
      colorClass = "text-slate-500";
    }

    return {
      name: top.type,
      text,
      colorClass,
      periodLabel: label,
    };
  }, [records, viewType, selectedYear, selectedDate, selectedMonthYear, selectedBranch, typeDistribution]);

  // Dynamic KPI trends compared to previous period
  const kpiTrends = useMemo(() => {
    const prevTotal = prevFiltered.length;
    const prevApproved = prevFiltered.filter((r) => r.status === "Approved").length;
    const prevRejected = prevFiltered.filter((r) => r.status === "Rejected").length;
    const prevPending = prevFiltered.filter((r) => (r.status || "").startsWith("Pending")).length;
    const prevTotalDays = prevFiltered.reduce((sum, r) => sum + r.days, 0);
    const prevAvgDays = prevTotal > 0 && uniqueEmployees > 0 ? (prevTotalDays / uniqueEmployees) : 0;
    const prevSickCount = prevFiltered.filter((r) => r.leave_type === "Sick Leave").length;
    const prevSickRate = prevTotal > 0 ? Math.round((prevSickCount / prevTotal) * 100) : 0;

    const curRate = total > 0 ? Math.round((approved / total) * 100) : 0;
    const prevRate = prevTotal > 0 ? Math.round((prevApproved / prevTotal) * 100) : 0;

    const curRejRate = total > 0 ? Math.round((rejected / total) * 100) : 0;
    const prevRejRate = prevTotal > 0 ? Math.round((prevRejected / prevTotal) * 100) : 0;

    const curAvgDaysNum = parseFloat(avgLeaveDays) || 0;

    let totalTrend = "—";
    if (prevTotal > 0) {
      const diff = total - prevTotal;
      const pct = Math.round((diff / prevTotal) * 100);
      totalTrend = pct > 0 ? `↑ ${pct}% ${periodLabel}` : pct < 0 ? `↓ ${Math.abs(pct)}% ${periodLabel}` : `0% ${periodLabel}`;
    } else if (total > 0) {
      totalTrend = `+${total} ${periodLabel}`;
    }

    let approvalTrend = "—";
    if (prevTotal > 0) {
      const diff = curRate - prevRate;
      approvalTrend = diff > 0 ? `↑ ${diff}% ${periodLabel}` : diff < 0 ? `↓ ${Math.abs(diff)}% ${periodLabel}` : `0% ${periodLabel}`;
    } else if (total > 0) {
      approvalTrend = `${curRate}% ${periodLabel}`;
    }

    let pendingTrend = "—";
    if (prevTotal > 0) {
      const diff = pending - prevPending;
      pendingTrend = diff > 0 ? `↑ ${diff} ${periodLabel}` : diff < 0 ? `↓ ${Math.abs(diff)} ${periodLabel}` : `0 ${periodLabel}`;
    } else if (pending > 0) {
      pendingTrend = `+${pending} ${periodLabel}`;
    }

    let rejectedTrend = "—";
    if (prevTotal > 0) {
      const diff = curRejRate - prevRejRate;
      rejectedTrend = diff > 0 ? `↑ ${diff}% ${periodLabel}` : diff < 0 ? `↓ ${Math.abs(diff)}% ${periodLabel}` : `0% ${periodLabel}`;
    } else if (total > 0) {
      rejectedTrend = `${curRejRate}% ${periodLabel}`;
    }

    let avgDaysTrend = "—";
    if (prevTotal > 0) {
      const diff = parseFloat((curAvgDaysNum - prevAvgDays).toFixed(1));
      avgDaysTrend = diff > 0 ? `↑ ${diff} ${periodLabel}` : diff < 0 ? `↓ ${Math.abs(diff)} ${periodLabel}` : `0 ${periodLabel}`;
    }

    let sickRateTrend = "—";
    if (prevTotal > 0) {
      const diff = sickLeaveRate - prevSickRate;
      sickRateTrend = diff > 0 ? `↑ ${diff}% ${periodLabel}` : diff < 0 ? `↓ ${Math.abs(diff)}% ${periodLabel}` : `0% ${periodLabel}`;
    } else if (total > 0) {
      sickRateTrend = `${sickLeaveRate}% ${periodLabel}`;
    }

    return {
      totalTrend,
      approvalTrend,
      pendingTrend,
      rejectedTrend,
      avgDaysTrend,
      sickRateTrend,
    };
  }, [prevFiltered, periodLabel, total, approved, rejected, pending, avgLeaveDays, sickLeaveRate, uniqueEmployees]);

  // Approved vs rejected by leave type
  const approvalByType = useMemo(() => {
    const map: Record<
      string,
      { type: string; approved: number; rejected: number; pending: number }
    > = {};
    filtered.forEach((r) => {
      if (!map[r.leave_type])
        map[r.leave_type] = {
          type: r.leave_type,
          approved: 0,
          rejected: 0,
          pending: 0,
        };
      if (r.status === "Approved") map[r.leave_type].approved++;
      else if (r.status === "Rejected") map[r.leave_type].rejected++;
      else map[r.leave_type].pending++;
    });
    return Object.values(map);
  }, [filtered]);

  // Monthly trend
  const monthlyTrend = useMemo(() => {
    const map: Record<
      string,
      { month: string; total: number; approved: number; rejected: number }
    > = {};
    filtered.forEach((r) => {
      const d = new Date(r.start_date);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const lbl = d.toLocaleString("en-MY", {
        month: "short",
        year: "2-digit",
      });
      if (!map[key])
        map[key] = { month: lbl, total: 0, approved: 0, rejected: 0 };
      map[key].total++;
      if (r.status === "Approved") map[key].approved++;
      if (r.status === "Rejected") map[key].rejected++;
    });
    return Object.entries(map)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);
  }, [filtered]);

  // Leave balance usage estimate
  const totalQuota = staffSummary.reduce((sum, s) => sum + s.quota, 0);
  const approvedDays = useMemo(
    () =>
      filtered
        .filter((r) => r.status === "Approved")
        .reduce((s, r) => s + r.days, 0),
    [filtered],
  );
  const balancePct =
    totalQuota > 0
      ? Math.min(100, Math.round((approvedDays / totalQuota) * 100))
      : 0;

  const getLeaveAnalyticsFilename = () => {
    const MONTH_NAMES = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December"
    ];

    if (viewType === "day") {
      return `Leave_Analytics_Report_${selectedDate}.csv`;
    }

    if (viewType === "month") {
      let monthName = "";
      let year = selectedYear;
      if (selectedMonthYear) {
        const parts = selectedMonthYear.split("-");
        if (parts.length === 2) {
          year = parts[0];
          const mIdx = parseInt(parts[1], 10) - 1;
          if (mIdx >= 0 && mIdx < 12) {
            monthName = MONTH_NAMES[mIdx];
          }
        }
      }
      if (!monthName && selectedMonth && selectedMonth !== "all") {
        const mIdx = parseInt(selectedMonth, 10) - 1;
        if (mIdx >= 0 && mIdx < 12) {
          monthName = MONTH_NAMES[mIdx];
        }
      }
      if (!monthName) {
        const now = new Date();
        monthName = MONTH_NAMES[now.getMonth()];
      }
      return `Leave_Analytics_Report_${monthName}_${year}.csv`;
    }

    return `Leave_Analytics_Report_${selectedYear}.csv`;
  };

  // CSV Export
  const handleExport = () => {
    const headers = [
      "Employee",
      "Branch",
      "Leave Type",
      "Start Date",
      "End Date",
      "Days",
      "Status",
    ];
    const rows = filtered.map((r) => [
      r.full_name,
      r.branch,
      r.leave_type,
      r.start_date?.slice(0, 10),
      r.end_date?.slice(0, 10),
      r.days,
      r.status,
    ]);
    const csv = [headers, ...rows].map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = getLeaveAnalyticsFilename();
    a.click();
  };

  // PDF Export
  const handleExportPDF = () => {
    if (filtered.length === 0) {
      alert("No data to export");
      return;
    }

    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      alert("Could not open print window. Please allow popups.");
      return;
    }

    const rowsHtml = filtered
      .map((r) => {
        const start = r.start_date
          ? new Date(r.start_date).toLocaleDateString()
          : "-";
        const end = r.end_date
          ? new Date(r.end_date).toLocaleDateString()
          : "-";
        const statusClass = r.status.toLowerCase().replace(/\s+/g, "-");
        return `
        <tr>
          <td>${r.full_name}</td>
          <td>${r.branch}</td>
          <td>${r.leave_type}</td>
          <td>${start}</td>
          <td>${end}</td>
          <td style="font-weight: 700;">${r.days}</td>
          <td><span class="badge badge-${statusClass}">${getDisplayStatus(r.status)}</span></td>
        </tr>
      `;
      })
      .join("");

    const monthNames = [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December",
    ];
    const periodName =
      selectedMonth === "all"
        ? `Year ${selectedYear}`
        : `${monthNames[parseInt(selectedMonth) - 1]} ${selectedYear}`;

    writePrintDocument(printWindow, `
      <html>
        <head>
          <title>Rayhar Staff Leave Report - ${periodName}</title>
          <style>
            body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #1e293b; padding: 40px; }
            h1 { color: #3B82F6; margin-bottom: 5px; font-size: 24px; font-weight: 800; }
            h2 { color: #64748b; font-size: 13px; margin-top: 0; font-weight: 600; margin-bottom: 30px; text-transform: uppercase; letter-spacing: 1px; }
            .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 40px; padding: 20px; background: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0; }
            .meta-item { font-size: 13px; }
            .meta-item strong { color: #475569; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th { background: #3B82F6; color: white; text-align: left; padding: 12px 16px; font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; }
            td { padding: 12px 16px; border-bottom: 1px solid #e2e8f0; font-size: 13px; }
            tr:nth-child(even) td { background: #f8fafc; }
            .badge { padding: 4px 8px; border-radius: 9999px; font-size: 10px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; white-space: nowrap; display: inline-block; }
            .badge-approved { background: #d1fae5; color: #065f46; }
            .badge-rejected { background: #fee2e2; color: #991b1b; }
            .badge-pending, .badge-pending-hod, .badge-pending-finance, .badge-pending-md, .badge-pending-branch-leader { background: #C2410C; color: white; }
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
              <h2 style="margin: 2px 0 24px 0; font-size: 13px; font-weight: 700; color: #64748b;">Staff Leave Summary Report</h2>
            </div>
            <button onclick="window.print();" style="background: #3B82F6; color: white; border: none; padding: 10px 20px; font-weight: 800; border-radius: 8px; cursor: pointer; font-size: 12px; transition: background 0.2s;">PRINT REPORT</button>
          </div>
          
          <div class="meta-grid">
            <div class="meta-item"><strong>Report Period:</strong> ${periodName}</div>
            <div class="meta-item"><strong>Total Records:</strong> ${filtered.length}</div>
            <div class="meta-item"><strong>Filtered Branch:</strong> ${selectedBranch}</div>
            <div class="meta-item"><strong>Filtered Status:</strong> ${selectedStatus}</div>
          </div>

          <table>
            <thead>
               <tr>
                 <th>Employee</th>
                 <th>Branch</th>
                 <th>Leave Type</th>
                 <th>Start Date</th>
                 <th>End Date</th>
                 <th>Days</th>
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

  // Tooltip style (shared)
  const tooltipStyle = {
    borderRadius: "16px",
    border: "1px solid hsl(var(--border))",
    boxShadow: "0 10px 30px rgba(0,0,0,0.15)",
    backgroundColor: "hsl(var(--card))",
    color: "hsl(var(--foreground))",
    backdropFilter: "blur(10px)",
    padding: "12px",
  };

  
  // --- NEW DERIVED METRICS ---
  
  // 1. Department Comparison
  const deptComparison = useMemo(() => {
    const counts: Record<string, any> = Object.create(null);
    filtered.forEach(r => {
      const d = r.department || "Unknown";
      if (d !== "Unknown") {
        counts[d] = (counts[d] || 0) + 1;
      }
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));
  }, [filtered]);

  // 2. Branch Comparison
  const branchComparison = useMemo(() => {
    const counts: Record<string, any> = Object.create(null);
    filtered.forEach(r => {
      const b = r.branch || "Unknown";
      counts[b] = (counts[b] || 0) + 1;
    });
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [filtered]);

  // 3. Leave Seasonality
  const seasonality = useMemo(() => {
    return (Array.isArray(monthlyTrend) ? monthlyTrend : []).map(m => ({
      name: m.month,
      approved: m.approved,
      rejected: m.rejected,
      pending: m.total - m.approved - m.rejected,
      total: m.total
    }));
  }, [monthlyTrend]);

  // 4. Daily Heatmap (Day of Week)
  const heatmapData = useMemo(() => {
    const counts = { Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0, Sun: 0 };
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    filtered.forEach(r => {
      if (r.start_date) {
        const day = days[new Date(r.start_date).getDay()];
        counts[day as keyof typeof counts]++;
      }
    });
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [filtered]);

  // 5. Leave Balance Risk
  const balanceRisk = useMemo(() => {
    let overQuota = 0;
    let highRisk = 0; // 90-100%
    let mediumRisk = 0; // 80-90%
    staffSummary.forEach(s => {
      const q = s.quota || QUOTA_PER_EMPLOYEE;
      const pct = q > 0 ? (s.annualDays / q) * 100 : 0;
      if (pct > 100) overQuota++;
      else if (pct >= 90) highRisk++;
      else if (pct >= 80) mediumRisk++;
    });
    return { overQuota, highRisk, mediumRisk };
  }, [staffSummary, QUOTA_PER_EMPLOYEE]);

  const attentionEmployees = useMemo(() => {
    return [...staffSummary]
      .sort((a, b) => (b.annualDays - a.annualDays) || (b.days - a.days) || a.name.localeCompare(b.name))
      .slice(0, 6)
      .map(s => ({
        id: s.id,
        name: s.name,
        role: (s.rawRole === "head_of_department" || s.rawRole === "hod") ? `Head Of Department (${s.department})` : s.rawRole === "branch_leader" ? "Branch Leader" : "Employee",
        dept: s.department,
        branch: s.branch,
        taken: s.annualDays,
        total: s.quota || QUOTA_PER_EMPLOYEE
      }));
  }, [staffSummary, QUOTA_PER_EMPLOYEE]);

  // 6. Upcoming Approved Leave
  const upcomingLeaves = useMemo(() => {
    const now = new Date();
    const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1);
    const nextWeek = new Date(now); nextWeek.setDate(nextWeek.getDate() + 7);
    const nextMonth = new Date(now); nextMonth.setDate(nextMonth.getDate() + 30);
    
    let tom = 0, week = 0, month = 0;
    filtered.filter(r => r.status === "Approved").forEach(r => {
      if (r.start_date) {
        const d = new Date(r.start_date);
        if (d >= now && d <= tomorrow) tom++;
        if (d >= now && d <= nextWeek) week++;
        if (d >= now && d <= nextMonth) month++;
      }
    });
    return { tomorrow: tom, nextWeek: week, nextMonth: month };
  }, [filtered]);

  // 7. Policy Compliance & Action Center (Mocks/Derivations)
  const policyCompliance = useMemo(() => {
    return {
      lateSubmissions: Math.floor(total * 0.05), // Mock derived
      lateMC: Math.floor(total * 0.02),
      rejectedPolicy: rejected,
      noMC: Math.floor(total * 0.01)
    };
  }, [total, rejected]);

  // AI Insight Gen
  const aiInsights = useMemo(() => {
    const insights = [];
    if (typeDistribution.length > 0) {
      insights.push(`${typeDistribution[0].name} has the highest request volume.`);
    }
    if (heatmapData.length > 0) {
      const highestDay = heatmapData.reduce((prev, curr) => (prev.value > curr.value) ? prev : curr);
      const fullDayNames: Record<string, string> = {
        'Mon': 'Mondays', 'Tue': 'Tuesdays', 'Wed': 'Wednesdays', 
        'Thu': 'Thursdays', 'Fri': 'Fridays', 'Sat': 'Saturdays', 'Sun': 'Sundays'
      };
      const dayName = fullDayNames[highestDay.name] || `${highestDay.name}days`;
      insights.push(`${dayName} receive the highest leave requests.`);
    }
    if (balanceRisk.overQuota > 0) {
      insights.push(`${balanceRisk.overQuota} employees may exhaust their leave quota this month.`);
    }
    if (deptComparison.length > 0) {
      insights.push(`${deptComparison[deptComparison.length - 1].name} department has the lowest leave utilization.`);
    }
    return insights.length > 0 ? insights : ["Analyzing workforce leave patterns..."];
  }, [typeDistribution, heatmapData, balanceRisk, deptComparison]);

  if (roleLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-500" />
      </div>
    );
  }

  const trendTitle = viewType === "day" ? "Hourly Trend" : (viewType === "month" ? "Daily Trend" : "Monthly Trend");
  const trendSubtitle = viewType === "day" ? "Leave distribution by hour" : (viewType === "month" ? "Leave distribution by day" : "Leave distribution by month");

  return (
    <div className="space-y-4 animate-in fade-in duration-500 max-w-[1600px] mx-auto pb-6">
      <PageToolbar>
        <div className="flex flex-wrap items-center justify-between gap-2">
        {/* LEFT: DAY | MONTH | YEAR View Toggle Bar */}
        <div className="flex sm:inline-flex w-full sm:w-auto items-center bg-slate-100 dark:bg-slate-900 p-1.5 rounded-xl shadow-inner border border-slate-200 dark:border-slate-800 shrink-0 gap-1">
          <button
            onClick={() => {
              setViewType("day");
              if (selectedMonth === "all") setSelectedMonth((new Date().getMonth() + 1).toString());
            }}
            className={`flex-1 sm:flex-none flex items-center justify-center h-8 px-5 text-[11px] font-black tracking-widest rounded-lg transition-all duration-300 ${
              viewType === "day"
                ? "bg-[#FFFE00] text-[#942392] shadow-md"
                : "text-foreground hover:text-slate-700 hover:bg-slate-200/50"
            }`}
          >
            DAY
          </button>
          <button
            onClick={() => {
              setViewType("month");
              if (selectedMonth === "all") setSelectedMonth((new Date().getMonth() + 1).toString());
            }}
            className={`flex-1 sm:flex-none flex items-center justify-center h-8 px-5 text-[11px] font-black tracking-widest rounded-lg transition-all duration-300 ${
              viewType === "month"
                ? "bg-[#FFFE00] text-[#942392] shadow-md"
                : "text-foreground hover:text-slate-700 hover:bg-slate-200/50"
            }`}
          >
            MONTH
          </button>
          <button
            onClick={() => {
              setViewType("year");
              setSelectedMonth("all");
            }}
            className={`flex-1 sm:flex-none flex items-center justify-center h-8 px-5 text-[11px] font-black tracking-widest rounded-lg transition-all duration-300 ${
              viewType === "year"
                ? "bg-[#FFFE00] text-[#942392] shadow-md"
                : "text-foreground hover:text-slate-700 hover:bg-slate-200/50"
            }`}
          >
            YEAR
          </button>
        </div>

        {/* RIGHT: Active Filter Controls (Year, Month, Branch, Leave Type, Export Button) */}
        <div className="flex flex-wrap items-center sm:justify-end gap-2 w-full sm:w-auto sm:ml-auto">
          {viewType === "day" && (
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
          )}
          {viewType === "month" && (
            <MonthPicker
              monthYear={selectedMonthYear}
              onSelectMonthYear={setSelectedMonthYear}
              className="appearance-none flex items-center justify-between px-3 py-2 bg-card border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-[11px] font-black rounded-md shadow-sm outline-none cursor-pointer tracking-widest h-9 gap-2 hover:border-[#942392]/40 w-[calc(50%-0.25rem)] sm:w-auto sm:min-w-[135px] shrink-0"
            />
          )}
          {viewType === "year" && (
            <YearPopover
              year={selectedYear}
              onSelectYear={setSelectedYear}
              className="appearance-none flex items-center justify-between px-3 py-2 bg-card border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-[11px] font-black uppercase tracking-widest rounded-md shadow-sm outline-none cursor-pointer h-9 gap-2 hover:border-[#942392]/40 w-[calc(50%-0.25rem)] sm:w-auto sm:min-w-[110px] shrink-0"
            />
          )}
          {!isScopedRole && (
            <Select value={selectedBranch} onValueChange={setSelectedBranch}>
              <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[175px] shrink-0 h-9 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shadow-none outline-none hover:border-[#942392]/40 hover:ring-1 hover:ring-[#942392]/40 hover:bg-[#942392]/5 dark:hover:border-[#942392]/60 dark:hover:ring-[#942392]/60 dark:hover:bg-[#942392]/20 transition-all duration-200 focus:ring-1 focus:ring-[#942392]">
                <SelectValue placeholder="All Branches" />
              </SelectTrigger>
              <SelectContent>
                {dynamicBranchList.map(b => (
                  <SelectItem key={b} value={b}>
                    {b === "All Branches" || b === "All"
                      ? "All Branches"
                      : (branchMap[b] || BRANCH_NAMES[b])
                      ? `${b} - ${toProperCase(branchMap[b] || BRANCH_NAMES[b])}`
                      : b}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select value={selectedType} onValueChange={setSelectedType}>
            <SelectTrigger className="flex-1 min-w-[120px] sm:flex-none sm:w-[140px] shrink-0 h-9 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shadow-none outline-none hover:border-[#942392]/40 hover:ring-1 hover:ring-[#942392]/40 hover:bg-[#942392]/5 dark:hover:border-[#942392]/60 dark:hover:ring-[#942392]/60 dark:hover:bg-[#942392]/20 transition-all duration-200 focus:ring-1 focus:ring-[#942392]">
              <SelectValue placeholder="Leave Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All Types">All Types</SelectItem>
              {LEAVE_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="shrink-0">
            <ExportDropdown onExportCSV={handleExport} onExportPDF={handleExportPDF} />
          </div>
        </div>
      </div>
      </PageToolbar>

      {/* 2. Executive KPI Cards (Row 1) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-4">
        {[
          { label: "Total Leave Applications", val: total, color: "text-blue-600", bg: "bg-blue-50", icon: <FileText className="w-5 h-5"/>, trend: kpiTrends.totalTrend },
          { label: "Approval Rate", val: `${total > 0 ? Math.round((approved / total) * 100) : 0}%`, color: "text-emerald-600", bg: "bg-emerald-50", icon: <CheckCircle2 className="w-5 h-5"/>, trend: kpiTrends.approvalTrend },
          { label: "Pending Approval", val: pending, color: "text-amber-600", bg: "bg-amber-50", icon: <AlertCircle className="w-5 h-5"/>, trend: kpiTrends.pendingTrend },
          { label: "Rejected Rate", val: `${total > 0 ? Math.round((rejected / total) * 100) : 0}%`, color: "text-rose-600", bg: "bg-rose-50", icon: <XCircle className="w-5 h-5"/>, trend: kpiTrends.rejectedTrend },
          { label: "Avg Leave Days / Employee", val: avgLeaveDays, color: "text-indigo-600", bg: "bg-indigo-50", icon: <CalendarIcon className="w-5 h-5"/>, trend: kpiTrends.avgDaysTrend },
          { label: "Sick Leave Rate", val: `${sickLeaveRate}%`, color: "text-pink-600", bg: "bg-pink-50", icon: <BriefcaseMedical className="w-5 h-5"/>, trend: kpiTrends.sickRateTrend },
        ].map((k, i) => (
          <Card key={i} className={`group border border-slate-200 dark:border-slate-800 bg-card rounded-[24px] shadow-sm p-4 flex flex-col justify-between transition-all duration-300 cursor-pointer hover:-translate-y-1 hover:shadow-lg ${
            k.color.includes('emerald') ? 'hover:border-emerald-500 hover:bg-emerald-50/50 dark:hover:bg-emerald-900/20' : 
            k.color.includes('amber') ? 'hover:border-amber-500 hover:bg-amber-50/50 dark:hover:bg-amber-900/20' : 
            k.color.includes('rose') ? 'hover:border-rose-500 hover:bg-rose-50/50 dark:hover:bg-rose-900/20' : 
            k.color.includes('blue') ? 'hover:border-blue-500 hover:bg-blue-50/50 dark:hover:bg-blue-900/20' : 
            k.color.includes('indigo') ? 'hover:border-indigo-500 hover:bg-indigo-50/50 dark:hover:bg-indigo-900/20' : 
            k.color.includes('pink') ? 'hover:border-pink-500 hover:bg-pink-50/50 dark:hover:bg-pink-900/20' : 
            'hover:border-slate-400 hover:bg-slate-50/50 dark:hover:bg-slate-800/50'
          }`}>
            <div className="flex items-start justify-between">
              <div className={`p-2 rounded-lg ${k.bg} ${k.color} transition-transform duration-300 group-hover:scale-110`}>
                <div className="transition-transform duration-300 group-hover:scale-125 group-hover:rotate-6">
                  {k.icon}
                </div>
              </div>
            </div>
            <div>
              <p className="text-2xl font-black text-slate-800 dark:text-slate-200 leading-none mt-2">{k.val}</p>
              <p className="text-[10px] font-semibold text-foreground dark:text-foreground uppercase tracking-wide mt-1 line-clamp-2 min-leading-tight">{k.label}</p>
              <p className={`text-[9px] font-medium mt-1 ${
                k.trend?.startsWith('↓')
                  ? 'text-rose-600'
                  : k.trend?.startsWith('↑') || k.trend?.startsWith('+')
                  ? 'text-emerald-600'
                  : 'text-foreground'
              }`}>
                {k.trend}
              </p>
            </div>
          </Card>
        ))}
      </div>

      
      {/* Dynamic Grid Layout for Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
{/* 3. Workforce Trends (Row 2) */}
      
        {/* Trend */}
        <Card className="border border-slate-200 dark:border-slate-800 bg-card rounded-xl shadow-sm p-4 flex flex-col w-full">
          <div className="flex items-center justify-between mb-6 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex flex-col">
              <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">{trendTitle}</h3>
              <div className="text-xs text-foreground mt-0.5 italic">{trendSubtitle}</div>
            </div>
          </div>
          <div className="flex-1 w-full min-h-[250px]">
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={monthlyTrend} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                <Tooltip 
                  cursor={{stroke: '#cbd5e1', strokeWidth: 1, strokeDasharray: '3 3'}} 
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length) {
                      return (
                        <div className="bg-card p-3 rounded-xl shadow-lg border border-slate-100 dark:border-slate-800">
                          <p className="font-bold text-slate-800 dark:text-slate-200 text-xs mb-2">{label}</p>
                          {(Array.isArray(payload) ? payload : []).map((entry: any, index: number) => (
                            <div key={index} className="flex justify-between items-center gap-4 text-xs font-semibold mb-1">
                              <span style={{ color: entry.color }}>{entry.name}</span>
                              <span className="text-slate-700 dark:text-slate-300">{entry.value}</span>
                            </div>
                          ))}
                        </div>
                      );
                    }
                    return null;
                  }} 
                />
                <Legend iconType="circle" wrapperStyle={{ fontSize: '10px' }} />
                <Line type="monotone" dataKey="total" name="Total Requests" stroke="#3B82F6" strokeWidth={3} dot={{ r: 4, fill: '#3B82F6' }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        {/* Seasonality */}
        <Card className="border border-slate-200 dark:border-slate-800 bg-card rounded-xl shadow-sm p-4 flex flex-col w-full">
          <div className="flex items-center justify-between mb-6 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex flex-col">
              <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Leave Seasonality</h3>
              <div className="text-xs text-foreground mt-0.5 italic">Leave distribution by month</div>
            </div>
          </div>
          <div className="flex-1 w-full min-h-[250px]">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={seasonality} layout="vertical" margin={{ top: 0, right: 20, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} width={40} />
                <Tooltip 
                  cursor={false} 
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length && hoveredSeason === label) {
                      return (
                        <div className="bg-card p-3 rounded-xl shadow-lg border border-slate-100 dark:border-slate-800 text-xs">
                          <p className="font-bold text-slate-800 dark:text-slate-200 mb-2">{label}</p>
                          {(Array.isArray(payload) ? payload : []).map((entry: any, index: number) => (
                            <div key={index} className="flex justify-between items-center gap-4 font-semibold mb-1">
                              <span style={{ color: entry.color }}>{entry.name}</span>
                              <span className="text-slate-700 dark:text-slate-300">{entry.value}</span>
                            </div>
                          ))}
                        </div>
                      );
                    }
                    return null;
                  }} 
                />
                <Legend iconType="circle" wrapperStyle={{ fontSize: '10px', paddingTop: '10px' }} />
                <Bar dataKey="approved" name="Approved" fill="#10B981" radius={[0,4,4,0]} barSize={6} onMouseEnter={(data: any) => setHoveredSeason(data.name)} onMouseLeave={() => setHoveredSeason(null)} />
                <Bar dataKey="rejected" name="Rejected" fill="#EF4444" radius={[0,4,4,0]} barSize={6} onMouseEnter={(data: any) => setHoveredSeason(data.name)} onMouseLeave={() => setHoveredSeason(null)} />
                <Bar dataKey="pending" name="Pending" fill="#F59E0B" radius={[0,4,4,0]} barSize={6} onMouseEnter={(data: any) => setHoveredSeason(data.name)} onMouseLeave={() => setHoveredSeason(null)} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>


      {/* 4. Leave Distribution (Row 3) */}
      
        {/* Type Breakdown */}
        <Card className="border border-slate-200 dark:border-slate-800 bg-card rounded-xl shadow-sm p-4 flex flex-col w-full">
          <div className="flex items-center justify-between mb-6 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex flex-col">
              <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Leave Type Breakdown</h3>
              <div className="text-xs text-foreground mt-0.5 italic">View leave requests distribution by leave category and usage pattern.</div>
            </div>
          </div>
          <div className="relative flex-1 w-full min-h-[250px] flex items-center justify-center">
            <ResponsiveContainer width="100%" height={250}>
              <PieChart onMouseLeave={() => setHoveredLeaveType(null)}>
                <Pie 
                  data={typeDistribution} 
                  cx="50%" 
                  cy="45%" 
                  innerRadius={58} 
                  outerRadius={82} 
                  paddingAngle={typeDistribution.length > 1 ? 3 : 0} 
                  dataKey="value" 
                  stroke="none"
                  onMouseEnter={(entry: any) => setHoveredLeaveType(entry)}
                  onMouseLeave={() => setHoveredLeaveType(null)}
                >
                  {typeDistribution.map((entry, idx) => (
                    <Cell key={`cell-${idx}`} fill={PIE_COLORS[entry.name] || FALLBACK_COLORS[idx % FALLBACK_COLORS.length]} className="cursor-pointer outline-none hover:opacity-85 transition-opacity" />
                  ))}
                </Pie>
                <Tooltip 
                  cursor={false}
                  wrapperStyle={{ zIndex: 100 }}
                  content={({ active, payload }) => {
                    if (active && payload && payload.length && hoveredLeaveType) {
                      const entry = payload[0].payload;
                      const total = typeDistribution.reduce((sum, d) => sum + (d.value || 0), 0);
                      const pct = total > 0 ? Math.round((entry.value / total) * 100) : 0;
                      return (
                        <div className="bg-slate-900/95 dark:bg-slate-800/95 text-white px-2.5 py-1.5 rounded-lg shadow-xl border border-slate-700/60 backdrop-blur-sm text-xs pointer-events-none">
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: PIE_COLORS[entry.name] || '#8B5CF6' }} />
                            <span className="font-bold text-slate-100">{entry.name}</span>
                          </div>
                          <div className="flex items-center justify-between gap-3 text-slate-300 text-[10px] font-medium">
                            <span>{entry.value === 1 ? "Application" : "Applications"}: <b className="text-white font-black">{entry.value}</b></span>
                            <span className="text-emerald-400 font-bold">{pct}%</span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend iconType="circle" wrapperStyle={{ fontSize: '10px', paddingTop: '8px' }} layout="horizontal" verticalAlign="bottom" />
              </PieChart>
            </ResponsiveContainer>
            {/* Center stat showing total applications like in Attendance Overview */}
            <div className="absolute top-[45%] left-[50%] -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center pointer-events-none z-0">
              <span className="text-[28px] font-black text-slate-900 dark:text-slate-100 leading-none">
                {typeDistribution.reduce((acc, curr) => acc + (curr.value || 0), 0)}
              </span>
              <span className="text-[8px] font-black uppercase tracking-widest text-slate-500 mt-1 max-w-[80px] text-center">
                Total Requests
              </span>
            </div>
          </div>
          <div className="mt-2 p-3 bg-slate-50 dark:bg-slate-900 rounded-lg flex items-center justify-between">
            <div>
              <div className="flex flex-col">
              <p className="text-[10px] text-foreground dark:text-foreground uppercase tracking-wide font-semibold">Top Growing Type</p>
              <div className="text-[9px] text-foreground mt-0.5 mb-1 italic">Identify leave categories with the highest increase compared to previous period.</div>
              <p className={`text-sm font-bold ${topGrowingData.colorClass}`}>{topGrowingData.name}</p>
            </div>
            </div>
            <div className="text-right">
              <p className={`text-sm font-bold ${topGrowingData.colorClass}`}>{topGrowingData.text}</p>
              <p className="text-[9px] text-foreground">{topGrowingData.periodLabel}</p>
            </div>
          </div>
        </Card>
        {/* Dept Compare */}
        {selectedBranch === "HQ" && (
        <Card className="border border-slate-200 dark:border-slate-800 bg-card rounded-xl shadow-sm p-4 flex flex-col w-full">
          <div className="flex items-center justify-between mb-6 border-b border-slate-100 dark:border-slate-800 pb-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Department Comparison</h3>
          </div>
          <div className="flex-1 min-overflow-hidden w-full">
            <ResponsiveContainer width="100%" height={Math.max(200, deptComparison.length * 30)}>
              <BarChart data={deptComparison} layout="vertical" margin={{ top: 0, right: 30, left: 0, bottom: 0 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} width={80} />
                <Tooltip 
                  cursor={false} 
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length && hoveredDept === label) {
                      return (
                        <div className="bg-card p-3 rounded-xl shadow-lg border border-slate-100 dark:border-slate-800 text-xs">
                          <p className="font-bold text-slate-800 dark:text-slate-200 mb-2">{label}</p>
                          {(Array.isArray(payload) ? payload : []).map((entry: any, index: number) => (
                            <div key={index} className="flex justify-between items-center gap-4 font-semibold mb-1">
                              <span style={{ color: '#8B5CF6' }}>{entry.name}</span>
                              <span className="text-slate-700 dark:text-slate-300">{entry.value}</span>
                            </div>
                          ))}
                        </div>
                      );
                    }
                    return null;
                  }} 
                />
                <Bar 
                  dataKey="value" 
                  name="Applications" 
                  fill="#8B5CF6" 
                  radius={[0,4,4,0]} 
                  barSize={12}
                  onMouseEnter={(data: any) => setHoveredDept(data.name)}
                  onMouseLeave={() => setHoveredDept(null)}
                >
                   <LabelList dataKey="value" position="right" style={{ fontSize: '10px', fill: '#8B5CF6', fontWeight: 'bold' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        )}
        {/* Branch Compare */}
        <Card className="border border-slate-200 dark:border-slate-800 bg-card rounded-xl shadow-sm p-4 flex flex-col w-full lg:col-span-2 xl:col-span-1">
          <div className="flex items-center justify-between mb-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <div className="flex flex-col">
              <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Leave Request By Branch</h3>
              <div className="text-xs text-foreground mt-0.5 italic">Compare leave application volume across different branch locations.</div>
            </div>
            </div>
            <Select
              value={branchLimit.toString()}
              onValueChange={(v) => { setBranchLimit(Number(v)); setBranchPage(1); }}
            >
              <SelectTrigger className="h-8 w-[72px] px-2 text-xs font-bold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-foreground dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#3B82F6] cursor-pointer shadow-xs">
                <SelectValue placeholder="10" />
              </SelectTrigger>
              <SelectContent className="min-w-[72px] rounded-lg">
                <SelectItem value="5" className="text-xs font-bold">5</SelectItem>
                <SelectItem value="10" className="text-xs font-bold">10</SelectItem>
                <SelectItem value="15" className="text-xs font-bold">15</SelectItem>
                <SelectItem value="20" className="text-xs font-bold">20</SelectItem>
                <SelectItem value="25" className="text-xs font-bold">25</SelectItem>
                <SelectItem value="50" className="text-xs font-bold">50</SelectItem>
              </SelectContent>
            </Select>
          </div>
          
          <div className="flex-1 flex flex-col justify-between gap-4 h-full">
            {branchComparison.length === 0 ? (
              <div className="py-6 text-center text-muted-foreground text-xs">No data available.</div>
            ) : (
              <>
                <TooltipProvider delayDuration={100}>
                  <div className="space-y-4 flex-1">
                    {(() => {
                      const totalPages = Math.ceil(branchComparison.length / branchLimit);
                      const startIdx = (branchPage - 1) * branchLimit;
                      const pageItems = branchComparison.slice(startIdx, startIdx + branchLimit);
                      return pageItems.map((item, index) => {
                      const maxVal = Math.max(...branchComparison.map(b => b.value));
                      const widthPercent = maxVal === 0 ? 0 : (item.value / maxVal) * 100;
                      const COLORS = ["bg-[#3B82F6]", "bg-[#10B981]", "bg-[#F59E0B]", "bg-[#8B5CF6]", "bg-[#EC4899]", "bg-[#06B6D4]"];
                      const uniqueValues = Array.from(new Set(branchComparison.map(b => b.value))).sort((a, b) => b - a);
                      const colorClass = COLORS[uniqueValues.indexOf(item.value) % COLORS.length];
                      return (
                        <RadixTooltip key={index}>
                          <TooltipTrigger asChild>
                            <div className="flex items-center justify-between gap-3 sm:gap-4 text-xs group cursor-default">
                              <div className="w-32 font-bold text-slate-800 dark:text-slate-200 text-xs truncate tracking-tight uppercase group-hover:text-[#3B82F6] transition-colors">
                                {item.name}
                              </div>
                              <div className="flex-1 bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                                <div
                                  className={`h-2.5 rounded-full ${colorClass} transition-all duration-500 opacity-90 group-hover:opacity-100`}
                                  style={{ width: `${widthPercent}%` }}
                                />
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 min-w-[30px] justify-end">
                                <span className="font-bold text-xs text-slate-800 dark:text-slate-200 group-hover:text-[#3B82F6] transition-colors">{item.value}</span>
                              </div>
                            </div>
                          </TooltipTrigger>
                          <TooltipContent
                            side="bottom"
                            sideOffset={6}
                            collisionPadding={{ top: 150, bottom: 16, left: 16, right: 16 }}
                            className="bg-slate-900/95 dark:bg-slate-800/95 text-white p-0 rounded-lg shadow-xl border border-slate-700/60 backdrop-blur-sm text-xs z-40 border-none overflow-hidden"
                          >
                            <div className="px-2.5 py-1.5">
                              <div className="flex items-center gap-1.5 mb-0.5">
                                <span className={`w-2 h-2 rounded-full shrink-0 ${colorClass}`} />
                                <span className="font-bold text-slate-100">{item.name}</span>
                              </div>
                              <div className="flex items-center justify-between gap-3 text-slate-300 text-[10px] font-medium mt-1">
                                <span>{item.value === 1 ? "Application" : "Applications"}: <b className="text-white font-black">{item.value}</b></span>
                              </div>
                            </div>
                          </TooltipContent>
                        </RadixTooltip>
                      );
                    });
                    })()}
                  </div>
                </TooltipProvider>

                {/* Pagination Controls */}
                {Math.ceil(branchComparison.length / branchLimit) > 1 && (
                  <div className="flex items-center justify-center gap-2 pt-2 mt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      onClick={() => setBranchPage(p => Math.max(1, p - 1))}
                      disabled={branchPage <= 1}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300 min-w-[60px] text-center">
                      {branchPage} / {Math.ceil(branchComparison.length / branchLimit)}
                    </span>
                    <button
                      onClick={() => setBranchPage(p => Math.min(Math.ceil(branchComparison.length / branchLimit), p + 1))}
                      disabled={branchPage >= Math.ceil(branchComparison.length / branchLimit)}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                
                <div className="mt-auto pt-2">
                  <div className="rounded-2xl bg-slate-50/80 dark:bg-slate-900/60 p-2.5 sm:p-3 flex items-center justify-between border border-slate-100 dark:border-slate-800/80">
                    <div className="flex items-center">
                      <div className="w-9 h-9 rounded-xl bg-blue-100/60 dark:bg-blue-950/50 flex items-center justify-center text-[#3B82F6] dark:text-blue-400 shrink-0">
                        <FileText className="w-4 h-4 text-[#3B82F6] dark:text-blue-400" />
                      </div>
                      <div className="h-7 w-[1px] bg-slate-200 dark:bg-slate-700 mx-3 shrink-0" />
                      <div className="flex flex-col">
                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tracking-wider uppercase">
                          TOTAL APPLICATION
                        </span>
                        <span className="text-base sm:text-lg font-extrabold text-[#3B82F6] dark:text-blue-300 leading-none mt-0.5">
                          {branchComparison.reduce((sum, item) => sum + item.value, 0)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        {/* Balance Risk */}
        <Card className="border border-slate-200 dark:border-slate-800 bg-card rounded-xl shadow-sm p-4 flex flex-col w-full">
          <div className="flex items-center justify-between mb-6 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex flex-col">
              <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Leave Balance Risk</h3>
              <div className="text-xs text-foreground mt-0.5 italic">Monitor employee leave balance levels and identify potential risks.</div>
            </div>
          </div>
          <div className="space-y-3 flex-1 flex flex-col justify-center">
            <div className="flex items-center justify-between p-3 rounded-lg border border-emerald-100 dark:border-emerald-900/40 bg-emerald-50 dark:bg-emerald-950/20">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-emerald-500" />
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">80% - 90% Balance</span>
              </div>
              <div className="text-right">
                <p className="text-sm font-black text-emerald-700 dark:text-emerald-300">{balanceRisk.mediumRisk}</p>
                <p className="text-[9px] text-emerald-600/70 dark:text-emerald-400/70 font-semibold uppercase">Employees</p>
              </div>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg border border-amber-100 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-950/20">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-amber-500" />
                <span className="text-xs font-bold text-amber-700 dark:text-amber-300">90% - 100% Balance</span>
              </div>
              <div className="text-right">
                <p className="text-sm font-black text-amber-700 dark:text-amber-300">{balanceRisk.highRisk}</p>
                <p className="text-[9px] text-amber-600/70 dark:text-amber-400/70 font-semibold uppercase">Employees</p>
              </div>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg border border-rose-100 dark:border-rose-900/40 bg-rose-50 dark:bg-rose-950/20">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-rose-500" />
                <span className="text-xs font-bold text-rose-700 dark:text-rose-300">Over Quota</span>
              </div>
              <div className="text-right">
                <p className="text-sm font-black text-rose-700 dark:text-rose-300">{balanceRisk.overQuota}</p>
                <p className="text-[9px] text-rose-600/70 dark:text-rose-400/70 font-semibold uppercase">Employees</p>
              </div>
            </div>
          </div>
        </Card>

        {/* Upcoming */}
        <Card className="border border-slate-200 dark:border-slate-800 bg-card rounded-xl shadow-sm p-4 flex flex-col w-full">
          <div className="flex items-center justify-between mb-6 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex flex-col">
              <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Upcoming Approved Leave <span className="text-[9px] font-normal text-foreground">(Forecast)</span></h3>
              <div className="text-xs text-foreground mt-0.5 italic">Preview upcoming employee leave schedules and workforce availability.</div>
            </div>
          </div>
          <div className="space-y-4 flex-1">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400"><CalendarIcon className="w-4 h-4"/></div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Tomorrow</span>
              </div>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{upcomingLeaves.tomorrow} Employees</span>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400"><CalendarIcon className="w-4 h-4"/></div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Next 7 Days</span>
              </div>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{upcomingLeaves.nextWeek} Employees</span>
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400"><CalendarIcon className="w-4 h-4"/></div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Next 30 Days</span>
              </div>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{upcomingLeaves.nextMonth} Employees</span>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">

        {/* Action Center */}
        <Card className="border border-slate-200 dark:border-slate-800 bg-card rounded-xl shadow-sm p-4 flex flex-col w-full">
          <div className="flex items-center justify-between mb-6 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex flex-col">
              <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">Action Center</h3>
              <div className="text-xs text-foreground mt-0.5 italic">Manage pending tasks and important leave-related actions.</div>
            </div>
          </div>
          <div className="space-y-3 flex-1 flex flex-col justify-center">
            <div 
              className="flex items-center justify-between p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 cursor-pointer hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-colors border border-amber-100 dark:border-amber-900/40"
              onClick={() => navigate("/leave/admin?tab=pending")}
            >
              <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">Pending Approval</span>
              <span className="text-sm font-black text-amber-700 dark:text-amber-300">{pending}</span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-900 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors border border-slate-200 dark:border-slate-800">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Expiring Leave</span>
              <span className="text-sm font-black text-slate-800 dark:text-slate-200">0</span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg bg-blue-50 dark:bg-blue-950/20 cursor-pointer hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors border border-blue-100 dark:border-blue-900/40">
              <span className="text-xs font-semibold text-blue-800 dark:text-blue-300">MC Verify</span>
              <span className="text-sm font-black text-blue-700 dark:text-blue-300">0</span>
            </div>
          </div>
        </Card>

        {/* HR Insights */}
        <Card className="border border-slate-200 dark:border-slate-800 bg-card rounded-xl shadow-sm p-4 flex flex-col w-full">
          <div className="flex flex-col mb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-500" />
                HR Insights
              </h3>
              <div className="text-xs text-foreground mt-0.5 italic">Discover key leave patterns and workforce availability insights.</div>
            </div>
          <div className="space-y-2 flex-1">
            {records.length > 0 ? (
              <>
                {(Array.isArray(aiInsights) ? aiInsights : []).map((insight, i) => (
                  <div key={i} className="flex items-start gap-2 p-2.5 rounded-lg bg-purple-50 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/40">
                    <div className="w-1.5 h-1.5 rounded-full bg-purple-500 mt-1.5 shrink-0" />
                    <p className="text-xs text-purple-800 dark:text-purple-300 font-medium leading-relaxed">{insight}</p>
                  </div>
                ))}
                <div className="flex items-start gap-2 p-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40">
                  <div className="w-1.5 h-1.5 rounded-full bg-blue-500 mt-1.5 shrink-0" />
                  <p className="text-xs text-blue-800 dark:text-blue-300 font-medium leading-relaxed">
                    Total <span className="font-black">{Number(totalDays || 0).toFixed(1)} Days</span> recorded across <span className="font-black">{uniqueEmployees}</span> employee(s).
                  </p>
                </div>
                <div className="flex items-start gap-2 p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                  <p className="text-xs text-emerald-800 dark:text-emerald-300 font-medium leading-relaxed">
                    Approval rate: <span className="font-black">{total > 0 ? Math.round((approved / total) * 100) : 0}%</span> — {approved} approved out of {total} applications.
                  </p>
                </div>
                {pending > 0 && (
                  <div 
                    className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/40 cursor-pointer hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-colors"
                    onClick={() => navigate("/leave/admin?tab=pending")}
                  >
                    <div className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 shrink-0" />
                    <p className="text-xs text-amber-800 dark:text-amber-300 font-medium leading-relaxed">
                      <span className="font-black">{pending}</span> application(s) still pending approval — action required.
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                <div className="w-1.5 h-1.5 rounded-full bg-slate-400 mt-1.5 shrink-0" />
                <p className="text-xs text-slate-600 dark:text-foreground font-medium leading-relaxed">No leave data for this period. Try adjusting the year or month filter.</p>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* 7. Employees Requiring Attention */}
      <div className="mb-4 w-full">
        <EmployeesRequiringAttentionCard data={attentionEmployees} variant="grid" onEmployeeClick={(id) => setSelectedStaffId(id)} />
      </div>

      <StaffProfileDialog 
        employeeId={selectedStaffId} 
        isOpen={!!selectedStaffId} 
        onClose={() => setSelectedStaffId(null)} 
      />
    </div>
  );
}

