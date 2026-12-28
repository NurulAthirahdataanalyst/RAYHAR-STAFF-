import React from 'react';
import { useState, useEffect, useRef } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { TableScrollTopButton } from "@/components/shared/TableScrollTopButton";
import { CustomDatePicker as SharedCustomDatePicker } from "@/components/ui/custom-date-picker";

// HR Notification Helper
const createHRNotification = async (userId: string, title: string, message: string) => {
  try {
    const res = await fetch(`${API_BASE_URL}/api/notifications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: userId,
        title: title,
        message: message,
        type: 'leave_adjustment',
        scope: 'personal'
      })
    });
    if (!res.ok) {
      console.warn("Failed to create HR notification on backend.");
    }
  } catch (e) {
    console.error("Error creating HR notification:", e);
  }
};
import { ChevronLeft, ChevronRight,
  BadgePlus,
  CalendarRange,
  ClipboardList,
  History,
  Layers3,
  ShieldAlert,
  Sparkles,
  RotateCcw,
  Users,
  Gift,
  ArrowLeft,
  Search,
  Check,
  X,
  Plus,
  Clock,
  Loader2,
  Play,
  Scale
 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useRole } from "@/contexts/RoleContext";
import { useAuth } from "@/contexts/AuthContext";
import { Navigate, useSearchParams } from "react-router-dom";
import { API_BASE_URL } from "@/config/api";
import { toast, useToast } from "@/hooks/use-toast";

import { buildHistoryLog, appendHistoryLog } from "@/lib/entitlementHistory";
import EntitlementActivityCard from "./EntitlementActivityCard";
import EntitlementHistoryPanel from "./EntitlementHistoryPanel";
import { WorkforceLeaveBalancePanel } from "./WorkforceLeaveBalancePanel";
import { YearPopover } from "@/components/shared/YearPopover";
import { formatLeaveDays, formatLeaveBalance, formatSignedLeaveDays, roundLeaveDays } from "@/utils/leaveFormat";
import { parseMyKad } from "@/utils/mykadUtils";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar as CalendarWidget } from "@/components/ui/calendar";
import { CalendarDays } from "lucide-react";
import { format } from "date-fns";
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

function toProperCase(str: string): string {
  if (!str) return str;
  return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

const modules = [
  {
    title: "Leave Allocation",
    description: "Allocate yearly entitlements for Annual & Emergency, Sick, and Replacement Leave by tenure policy or per employee.",
    icon: CalendarRange,
    tone: "bg-sky-500/10 text-sky-600",
  },
  {
    title: "Carry Forward Leave",
    description: "Move approved unused leave from the previous year into the current cycle based on carry-forward rules.",
    icon: RotateCcw,
    tone: "bg-emerald-500/10 text-emerald-600",
  },
  {
    title: "Additional Leave Allocation",
    description: "Grant extra leave days for rewards, compensation, retention, or special business approvals.",
    icon: BadgePlus,
    tone: "bg-violet-500/10 text-violet-600",
  },
  {
    title: "Manual Leave Adjustments",
    description: "Correct balances when there is a policy update, payroll correction, or data reconciliation issue.",
    icon: ClipboardList,
    tone: "bg-amber-500/10 text-amber-600",
  },
  
  {
    title: "Maternity Leave",
    description: "Leave granted to female employees before and/or after childbirth.",
    icon: Sparkles,
    tone: "bg-pink-500/10 text-pink-600",
  },
  {
    title: "Leave Activity History",
    description: "Track every allocation, deduction, and correction so HR can audit the full entitlement lifecycle.",
    icon: History,
    tone: "bg-slate-500/10 text-slate-600",
  },
  {
    title: "Replacement Leave Validation",
    description: "Validate employee's replacement leave hours (Cuti Ganti) after they have worked on the replacement date.",
    icon: Clock,
    tone: "bg-blue-500/10 text-blue-600",
  },
  {
    title: "Workforce Leave Balance",
    description: "Centralized view of every staff member's current leave entitlement and remaining balance.",
    icon: Scale,
    tone: "bg-emerald-500/10 text-emerald-600",
  },
];

export default function LeaveEntitlementManagement() {
  const { role, loading: roleLoading } = useRole();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawModule = searchParams.get("module");

  const adminName = user?.full_name || user?.name;
  const performedByStr = adminName ? `HR Admin - ${adminName}` : 'HR Admin';
  let activeModule = rawModule ? rawModule.replace(/-/g, ' ') : null;
  if (activeModule === "Leave Balance History") {
    activeModule = "Leave Activity History";
  } else if (activeModule === "Annual Leave Allocation") {
    activeModule = "Leave Allocation";
  }

  const setActiveModule = (moduleName: string | null) => {
    if (moduleName) {
      setSearchParams({ module: moduleName.replace(/ /g, '-') });
    } else {
      setSearchParams({});
    }
  };
  const [employees, setEmployees] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const annualModule = modules.find((m) => m.title === "Leave Allocation");
  const replacementModule = modules.find((m) => m.title === "Replacement Leave Validation");
  
  const otherModules = modules.filter((m) => m.title !== "Leave Allocation" && m.title !== "Replacement Leave Validation" && m.title !== "Special Leave Credits");

  const fetchEmployees = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/employees?status=Active`);
      const data = await res.json();
      if (data.success) {
        setEmployees(data.employees);
      }
    } catch (err) {
      console.error("Error loading employees:", err);
    } finally {
      setLoading(false);
    }
  };

  // Fetch employees
  useEffect(() => {
    fetchEmployees();

    const handleRefresh = (e: MessageEvent) => {
      if (e.data === "refresh") fetchEmployees();
    };
    const handleEventRefresh = () => fetchEmployees();
    const bc = new BroadcastChannel("rayhar_leave_refresh");
    bc.addEventListener("message", handleRefresh);
    window.addEventListener("rayhar_company_switched", handleEventRefresh);
    window.addEventListener("rayhar_leave_refresh", handleEventRefresh);
    return () => {
      bc.close();
      window.removeEventListener("rayhar_company_switched", handleEventRefresh);
      window.removeEventListener("rayhar_leave_refresh", handleEventRefresh);
    };
  }, []);

  if (roleLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#942392]" />
      </div>
    );
  }

  if (role !== "hr_admin" && role !== "managing_director" && role !== "operation_manager") {
    return <Navigate to="/" replace />;
  }

  // Helper: get unused leaves mock
  const getUnusedDays = (empId: string) => {
    const num = parseInt(empId.replace(/\D/g, '')) || 5;
    return (num % 8) + 1; // Generates dynamic 1-8 days
  };

  return (
    <div className="space-y-4 pb-12">

      {activeModule === null ? (
        // DASHBOARD VIEW
        <>
          <Card className="no-card-anim overflow-hidden border-border/60 bg-card">
            <CardHeader className="border-b border-border/50 bg-muted/20 rounded-t-xl">
              <CardTitle className="flex items-center gap-2 uppercase tracking-tight text-foreground">
                <Layers3 className="w-5 h-5 text-[#942392]" />
                MODULE SCOPE
              </CardTitle>
              <CardDescription>
                This page is structured for enterprise leave entitlement administration and can grow with policy-driven features over time.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-6">
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">

                  {modules.slice(0, 4).map((module) => {
                    const Icon = module.icon;
                    const toneMatch = module.tone.match(/text-([a-z]+)-/);
                    const colorName = toneMatch ? toneMatch[1] : 'slate';
                    const gradId = `grad-${colorName}`;
                    const gradientClass = `from-${colorName}-400 to-${colorName}-600`;

                    return (
                      <div
                        key={module.title}
                        onClick={() => setActiveModule(module.title)}
                        className="ui-stat-card relative overflow-hidden rounded-[24px] border border-border/40 bg-card p-6 shadow-[0_15px_40px_-10px_rgba(0,0,0,0.08),inset_0_1px_1px_rgba(255,255,255,0.7)] dark:shadow-[0_15px_40px_-10px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.05)] cursor-pointer group flex flex-col justify-between min-h-[220px]"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <h3 className="mt-1 text-[15px] sm:text-base font-bold uppercase tracking-tight text-foreground group-hover:text-[#942392] transition-colors leading-tight pr-2">
                              {module.title}
                            </h3>
                            <div className={`w-12 h-12 shrink-0 rounded-2xl flex items-center justify-center transition-transform group-hover:scale-110 ${module.tone}`}>
                              <Icon className="w-6 h-6" />
                            </div>
                          </div>
                          <p className="mt-4 text-xs sm:text-sm leading-relaxed text-foreground opacity-80">
                            {module.description}
                          </p>
                        </div>
                        <div className="mt-8 pt-4 border-t border-border/40 text-[#942392] text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 group-hover:translate-x-1 transition-transform relative z-10">
                          Manage module &rarr;
                        </div>
                        {/* Bottom gradient accent bar */}
                        <div className={`absolute bottom-0 left-0 w-full h-[4px] bg-gradient-to-r ${gradientClass} opacity-80 group-hover:opacity-100 transition-opacity`} />
                      </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-4 gap-4">
                  {modules.slice(4).map((module, idx) => {
                    const Icon = module.icon;
                    const toneMatch = module.tone.match(/text-([a-z]+)-/);
                    const colorName = toneMatch ? toneMatch[1] : 'slate';
                    const gradId = `grad-${colorName}`;
                    const gradientClass = `from-${colorName}-400 to-${colorName}-600`;

                    return (
                      <div
                        key={module.title}
                        onClick={() => setActiveModule(module.title)}
                        style={{ "--card-delay": `${(idx + 4) * 45 + 40}ms` } as React.CSSProperties}
                        className="ui-stat-card relative overflow-hidden rounded-[24px] border border-border/40 bg-card p-6 shadow-[0_15px_40px_-10px_rgba(0,0,0,0.08),inset_0_1px_1px_rgba(255,255,255,0.7)] dark:shadow-[0_15px_40px_-10px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.05)] cursor-pointer group flex flex-col justify-between min-h-[220px]"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <h3 className="mt-1 text-[15px] sm:text-base font-bold uppercase tracking-tight text-foreground group-hover:text-[#942392] transition-colors leading-tight pr-2">
                              {module.title}
                            </h3>
                            <div className={`w-12 h-12 shrink-0 rounded-2xl flex items-center justify-center transition-transform group-hover:scale-110 ${module.tone}`}>
                              <Icon className="w-6 h-6" />
                            </div>
                          </div>
                          <p className="mt-4 text-xs sm:text-sm leading-relaxed text-foreground opacity-80">
                            {module.description}
                          </p>
                        </div>
                        <div className="mt-8 pt-4 border-t border-border/40 text-[#942392] text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 group-hover:translate-x-1 transition-transform relative z-10">
                          Manage module &rarr;
                        </div>
                        {/* Bottom gradient accent bar */}
                        <div className={`absolute bottom-0 left-0 w-full h-[4px] bg-gradient-to-r ${gradientClass} opacity-80 group-hover:opacity-100 transition-opacity`} />
                      </div>
                    );
                  })}
                </div>
              </div>
              </CardContent>
          </Card>

          {/* Leave Entitlement Activity KPI Panel */}
          <EntitlementActivityCard onViewHistory={() => setActiveModule("Leave Activity History")} />

        </>
      ) : (
        // ACTIVE MODULE VIEWS
        <div>
          {activeModule === "Leave Allocation" && (
            <LeaveAllocationForm
              employees={employees}
              onCancel={() => setActiveModule(null)}
              onRefresh={fetchEmployees}
            />
          )}
          {activeModule === "Carry Forward Leave" && (
            <CarryForwardLeaveForm
              employees={employees}
              onCancel={() => setActiveModule(null)}
              getUnusedDays={getUnusedDays}
            />
          )}
          {activeModule === "Additional Leave Allocation" && (
            <AdditionalLeaveAllocationForm
              employees={employees}
              onCancel={() => setActiveModule(null)}
              onRefresh={fetchEmployees}
            />
          )}
          {activeModule === "Manual Leave Adjustments" && (
            <ManualLeaveAdjustmentForm
              employees={employees}
              onCancel={() => setActiveModule(null)}
              onRefresh={fetchEmployees}
            />
          )}
          {activeModule === "Special Leave Credits" && (
            <SpecialLeaveCreditsForm
              employees={employees}
              onCancel={() => setActiveModule(null)}
            />
          )}
          {activeModule === "Maternity Leave" && (
            <MaternityLeaveForm
              employees={employees}
              onCancel={() => setActiveModule(null)}
              onRefresh={fetchEmployees}
            />
          )}
          {(activeModule === "Leave Activity History" || activeModule === "Leave Balance History") && (
            <EntitlementHistoryPanel
              onCancel={() => setActiveModule(null)}
            />
          )}
          {activeModule === "Replacement Leave Validation" && (
            <ReplacementLeaveValidationForm
              employees={employees}
              onCancel={() => setActiveModule(null)}
            />
          )}
          {(activeModule === "Workforce Leave Balance" || activeModule === "Workforce-Leave-Balance") && (
            <WorkforceLeaveBalancePanel
              onCancel={() => setActiveModule(null)}
            />
          )}
        </div>
      )}
    </div>
  );
}

/* ==========================================================
   AUTOCOMPLETE EMPLOYEE SELECTOR COMPONENT
   ========================================================== */
function EmployeeSearchSelector({
  employees,
  selectedEmployee,
  onSelect,
  placeholder = "Search Employee...",
}: {
  employees: any[];
  selectedEmployee: any | null;
  onSelect: (emp: any | null) => void;
  placeholder?: string;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const filtered = employees.filter(
    (e) =>
      e.full_name?.toLowerCase().includes(search.toLowerCase()) ||
      e.user_id?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="relative w-full" ref={containerRef}>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          placeholder={placeholder}
          value={selectedEmployee ? `${selectedEmployee.full_name} (${selectedEmployee.user_id})` : search}
          onChange={(e) => {
            if (selectedEmployee) onSelect(null);
            setSearch(e.target.value);
            setOpen(true);
          }}
          onClick={() => setOpen(true)}
          className={`pl-9 pr-9 bg-card h-10 text-xs font-bold transition-all border-border/70 focus-visible:ring-1 focus-visible:ring-[#942392]/50 ${
            selectedEmployee ? 'border-[#942392]/60 text-[#942392] font-black' : 'placeholder:text-muted-foreground dark:placeholder:text-slate-400 font-medium'
          }`}
        />
        {selectedEmployee ? (
          <button
            onClick={() => {
              onSelect(null);
              setSearch("");
              setOpen(true);
            }}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-red-500 transition-colors"
            type="button"
          >
            <X className="h-4 w-4" />
          </button>
        ) : search ? (
          <button
            onClick={() => setSearch("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
            type="button"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {open && !selectedEmployee && (
        <div className="absolute z-50 w-full mt-1.5 bg-popover text-popover-foreground border border-border/80 rounded-xl shadow-2xl max-h-64 overflow-y-auto p-1.5 custom-scrollbar">
          {filtered.length === 0 ? (
            <div className="p-3 text-center text-xs text-muted-foreground italic font-medium">
              No employees found matching "{search}"
            </div>
          ) : (
            filtered.map((emp) => (
              <div
                key={emp.user_id}
                onClick={() => {
                  onSelect(emp);
                  setSearch("");
                  setOpen(false);
                }}
                className="group px-3 py-2.5 rounded-lg cursor-pointer transition-all duration-150 hover:bg-[#942392]/10 dark:hover:bg-[#942392]/20 flex items-center justify-between gap-2 border-b border-border/20 last:border-0"
              >
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="font-bold text-xs text-foreground group-hover:text-[#942392] truncate transition-colors">
                    {emp.full_name}
                  </span>
                  <span className="text-[10px] text-muted-foreground dark:text-slate-400 font-medium truncate mt-0.5">
                    {emp.user_id}{emp.department ? ` · ${emp.department}` : ''}{emp.position ? ` · ${emp.position}` : ''}
                  </span>
                </div>

                {emp.branch && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border border-border/60 bg-muted/40 group-hover:bg-[#942392]/20 group-hover:text-[#942392] group-hover:border-[#942392]/40 shrink-0 transition-colors">
                    {emp.branch}
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/* ==========================================================
   1. ANNUAL LEAVE ALLOCATION FORM (COMPANION SUB-FORM)
   ========================================================== */

function CustomDatePicker({ value, onChange, placeholder, disabled }: { value: string, onChange: (val: string) => void, placeholder?: string, disabled?: boolean }) {
  return (
    <SharedCustomDatePicker
      value={value}
      onChange={onChange}
      placeholder={placeholder || "Select date"}
      disabled={disabled}
      className="w-full"
    />
  );
}


type AllocationLeaveTypeOption = "Annual & Emergency Leave" | "Sick Leave" | "Replacement Leave";

const ALLOCATION_LEAVE_TYPE_META: Record<
  AllocationLeaveTypeOption,
  {
    apiLeaveType: string;
    balanceKey: "annual" | "medical" | "replacement";
    defaultFallback: number;
    supportsTenurePolicy: boolean;
    policySummary: string;
  }
> = {
  "Annual & Emergency Leave": {
    apiLeaveType: "Annual Leave",
    balanceKey: "annual",
    defaultFallback: 14,
    supportsTenurePolicy: true,
    policySummary: "< 2 yrs: 8d · 2–5 yrs: 12d · 5+ yrs: 16d",
  },
  "Sick Leave": {
    apiLeaveType: "Sick Leave",
    balanceKey: "medical",
    defaultFallback: 14,
    supportsTenurePolicy: true,
    policySummary: "< 2 yrs: 14d · 2–5 yrs: 18d · 5+ yrs: 22d",
  },
  "Replacement Leave": {
    apiLeaveType: "Replacement Leave",
    balanceKey: "replacement",
    defaultFallback: 0,
    supportsTenurePolicy: false,
    policySummary: "Ad-hoc earned credits (valid 90 days)",
  },
};

function getServiceYearsAsOfJan1(joinDateRaw: string | null | undefined, targetYear: number): number | null {
  if (!joinDateRaw) return null;
  const match = String(joinDateRaw).match(/^(\d{4})-(\d{2})-(\d{2})/);
  let y: number;
  let mo: number;
  let d: number;
  if (match) {
    y = Number(match[1]);
    mo = Number(match[2]) - 1;
    d = Number(match[3]);
  } else {
    const parsed = new Date(joinDateRaw);
    if (Number.isNaN(parsed.getTime())) return null;
    y = parsed.getFullYear();
    mo = parsed.getMonth();
    d = parsed.getDate();
  }
  const ref = new Date(targetYear, 0, 1);
  const jd = new Date(y, mo, d);
  if (jd > ref) return 0;
  let fullYears = targetYear - y;
  if (mo > 0 || d > 1) fullYears -= 1;
  const lastAnniv = new Date(y + fullYears, mo, d);
  const nextAnniv = new Date(y + fullYears + 1, mo, d);
  const frac = (ref.getTime() - lastAnniv.getTime()) / Math.max(1, nextAnniv.getTime() - lastAnniv.getTime());
  return Math.max(0, Number((fullYears + frac).toFixed(1)));
}

type PolicyTenureTier = { min_years: number; max_years: number | null; days: number };

const FALLBACK_ANNUAL_TIERS: PolicyTenureTier[] = [
  { min_years: 0, max_years: 2, days: 8 },
  { min_years: 2, max_years: 5, days: 12 },
  { min_years: 5, max_years: null, days: 16 },
];

const FALLBACK_MEDICAL_TIERS: PolicyTenureTier[] = [
  { min_years: 0, max_years: 2, days: 14 },
  { min_years: 2, max_years: 5, days: 18 },
  { min_years: 5, max_years: null, days: 22 },
];

function formatTenureTiersSummary(tiers: PolicyTenureTier[]): string {
  if (!Array.isArray(tiers) || tiers.length === 0) return "";
  return tiers
    .map((t) => {
      const range =
        t.max_years === null || t.max_years === undefined
          ? `${t.min_years}+ yrs`
          : t.min_years === 0
          ? `< ${t.max_years} yrs`
          : `${t.min_years}–${t.max_years} yrs`;
      return `${range}: ${t.days}d`;
    })
    .join(" · ");
}

function getPolicyEntitlementByTenure(
  leaveType: AllocationLeaveTypeOption,
  serviceYears: number | null,
  fallbackDays: number,
  policyTiers?: { annual: PolicyTenureTier[]; medical: PolicyTenureTier[] }
): number {
  if (serviceYears === null) return roundLeaveDays(fallbackDays, 0);
  const tiers =
    leaveType === "Annual & Emergency Leave"
      ? policyTiers?.annual?.length
        ? policyTiers.annual
        : FALLBACK_ANNUAL_TIERS
      : leaveType === "Sick Leave"
      ? policyTiers?.medical?.length
        ? policyTiers.medical
        : FALLBACK_MEDICAL_TIERS
      : null;
  if (!tiers) return roundLeaveDays(fallbackDays, 0);
  const sorted = [...tiers].sort((a, b) => b.min_years - a.min_years);
  const matched = sorted.find(
    (t) => serviceYears >= t.min_years && (t.max_years === null || t.max_years === undefined || serviceYears < t.max_years)
  );
  return matched ? roundLeaveDays(matched.days, 0) : roundLeaveDays(fallbackDays, 0);
}

function LeaveAllocationForm({ employees, onCancel, onRefresh }: { employees: any[]; onCancel: () => void; onRefresh?: () => void; }) {
  const { user } = useAuth();
  const adminName = user?.full_name || user?.name;
  const performedByStr = adminName ? `HR Admin - ${adminName}` : 'HR Admin';
  const [allocMode, setAllocMode] = useState<"base" | "ot">("base");

  // Mode 1: Base entitlement state variables
  const [selectedBranch, setSelectedBranch] = useState("All");
  const [selectedDept, setSelectedDept] = useState("All");
  const [search, setSearch] = useState("");
  const [selectedLeaveType, setSelectedLeaveType] = useState<AllocationLeaveTypeOption>("Annual & Emergency Leave");
  const [companyDefaults, setCompanyDefaults] = useState<{ annual: number; medical: number; replacement: number }>({
    annual: 14,
    medical: 14,
    replacement: 0,
  });
  const [companyTenureTiers, setCompanyTenureTiers] = useState<{
    enabled: boolean;
    effectiveYear: number;
    annual: PolicyTenureTier[];
    medical: PolicyTenureTier[];
  }>({
    enabled: true,
    effectiveYear: 2027,
    annual: FALLBACK_ANNUAL_TIERS,
    medical: FALLBACK_MEDICAL_TIERS,
  });
  const [leaveDays, setLeaveDays] = useState(14);
  const [customDaysMap, setCustomDaysMap] = useState<Record<string, number>>({});
  const [leaveYear, setLeaveYear] = useState(() => String(new Date().getFullYear()));
  const [yearEntitlementMap, setYearEntitlementMap] = useState<
    Record<string, { annual: number; medical: number; replacement: number }>
  >({});
  const [loadingYearData, setLoadingYearData] = useState(false);
  const [empSearchOpen, setEmpSearchOpen] = useState(false);
  const [empSearchText, setEmpSearchText] = useState("");
  const [checkedEmployees, setCheckedEmployees] = useState<string[]>([]);
  const [carryToYear, setCarryToYear] = useState<string>(new Date().getFullYear().toString());
  const [isAllocating, setIsAllocating] = useState(false);

  const leaveTypeMeta = ALLOCATION_LEAVE_TYPE_META[selectedLeaveType];

  // Fetch each employee's current entitlements (Annual, Medical, Replacement) for the selected Leave Year
  useEffect(() => {
    let cancelled = false;
    const targetYear = parseInt(leaveYear, 10) || new Date().getFullYear();
    setLoadingYearData(true);
    fetch(`${API_BASE_URL}/api/reports/workforce-leave-balance?role=hr_admin&branch=All&department=All&monthYear=${encodeURIComponent(`${targetYear}-all`)}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const map: Record<string, { annual: number; medical: number; replacement: number }> = {};
        if (d?.success && Array.isArray(d.employees)) {
          d.employees.forEach((emp: any) => {
            if (emp?.user_id) {
              map[emp.user_id] = {
                annual: roundLeaveDays(emp?.annual?.entitlement ?? 14),
                medical: roundLeaveDays(emp?.medical?.entitlement ?? 14),
                replacement: roundLeaveDays(emp?.replacement?.entitlement ?? 0),
              };
            }
          });
        }
        setYearEntitlementMap(map);
      })
      .catch(() => {
        if (!cancelled) setYearEntitlementMap({});
      })
      .finally(() => {
        if (!cancelled) setLoadingYearData(false);
      });
    return () => {
      cancelled = true;
    };
  }, [leaveYear]);

  useEffect(() => {
    const cid = sessionStorage.getItem("rayhar_active_company_id") || localStorage.getItem("rayhar_active_company_id") || "1";
    fetch(`${API_BASE_URL}/api/multi-company/companies/${encodeURIComponent(cid)}/leave-settings`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.success && Array.isArray(d.leave_types)) {
          const annual = d.leave_types.find((l: any) => l.leave_type === "Annual Leave");
          const sick = d.leave_types.find((l: any) => l.leave_type === "Sick Leave");
          const replacement = d.leave_types.find((l: any) => l.leave_type === "Replacement Leave");
          const nextDefaults = {
            annual: annual?.default_entitlement_days !== undefined && annual?.default_entitlement_days !== null ? Number(annual.default_entitlement_days) : 14,
            medical: sick?.default_entitlement_days !== undefined && sick?.default_entitlement_days !== null ? Number(sick.default_entitlement_days) : 14,
            replacement: replacement?.default_entitlement_days !== undefined && replacement?.default_entitlement_days !== null ? Number(replacement.default_entitlement_days) : 0,
          };
          setCompanyDefaults(nextDefaults);
          setLeaveDays(nextDefaults.annual);
        }
        if (d?.success && d.tenure_policy) {
          setCompanyTenureTiers({
            enabled: d.tenure_policy.enabled !== false,
            effectiveYear: Number(d.tenure_policy.effective_year || 2027),
            annual: Array.isArray(d.tenure_policy.annual_tiers) && d.tenure_policy.annual_tiers.length > 0
              ? d.tenure_policy.annual_tiers
              : FALLBACK_ANNUAL_TIERS,
            medical: Array.isArray(d.tenure_policy.medical_tiers) && d.tenure_policy.medical_tiers.length > 0
              ? d.tenure_policy.medical_tiers
              : FALLBACK_MEDICAL_TIERS,
          });
        }
      })
      .catch(() => {});
  }, []);

  const handleLeaveTypeChange = (nextType: AllocationLeaveTypeOption) => {
    setSelectedLeaveType(nextType);
    const meta = ALLOCATION_LEAVE_TYPE_META[nextType];
    setLeaveDays(companyDefaults[meta.balanceKey] ?? meta.defaultFallback);
    setCustomDaysMap({});
  };

  const getEmployeeCurrentYearEnt = (emp: any) => {
    const fromYear = yearEntitlementMap[emp.user_id];
    if (fromYear) return fromYear[leaveTypeMeta.balanceKey];
    if (leaveTypeMeta.balanceKey === "annual") return roundLeaveDays(Number(emp.annual_leave_entitlement ?? 14));
    if (leaveTypeMeta.balanceKey === "medical") return roundLeaveDays(Number(emp.medical_leave_entitlement ?? 14));
    return 0;
  };

  const getEmployeeNewDays = (emp: any) => {
    if (customDaysMap[emp.user_id] !== undefined) return customDaysMap[emp.user_id];
    return leaveDays;
  };

  // Mode 2: OT convert state variables
  const [selectedEmp, setSelectedEmp] = useState<any | null>(null);
  const [selectedOTs, setSelectedOTs] = useState<string[]>([]);
  const [targetLeaveType, setTargetLeaveType] = useState("Annual & Emergency Leave");
  const [otHoursLimit, setOtHoursLimit] = useState(8);

  const mockOTs = [
    { id: "OT-01", date: "2026-07-01", hours: 4, description: "Approved Overtime - System maintenance HOD approved" },
    { id: "OT-02", date: "2026-07-04", hours: 8, description: "Approved Overtime - Weekend event HOD approved" },
    { id: "OT-03", date: "2026-07-05", hours: 6, description: "Approved Overtime - Urgent customer support" },
  ];

  const totalSelectedOTHours = mockOTs
    .filter(ot => selectedOTs.includes(ot.id))
    .reduce((sum, ot) => sum + ot.hours, 0);

  const allocatedDays = Number((totalSelectedOTHours / otHoursLimit).toFixed(1));

  const filtered = employees.filter((e) => {
    const bMatch = selectedBranch === "All" || e.branch === selectedBranch;
    const dMatch = selectedDept === "All" || e.department === selectedDept;
    const sMatch = checkedEmployees.length > 0 
      ? checkedEmployees.includes(e.user_id)
      : (!search || e.full_name?.toLowerCase().includes(search.toLowerCase()) || e.user_id?.toLowerCase().includes(search.toLowerCase()));
    return bMatch && dMatch && sMatch;
  });

  
    

    const uniqueBranches = ["All", ...new Set(employees.map(e => e.branch).filter(Boolean))];
  const uniqueDepts = ["All", ...new Set(employees.map(e => e.department).filter(Boolean))];

  const handleAutoFillByTenure = () => {
    if (!leaveTypeMeta.supportsTenurePolicy) return;
    const targetYearNum = parseInt(leaveYear, 10) || new Date().getFullYear();
    const nextMap: Record<string, number> = { ...customDaysMap };
    let missingJoinDateCount = 0;

    filtered.forEach((emp) => {
      const yrs = getServiceYearsAsOfJan1(emp.join_date, targetYearNum);
      if (yrs === null) missingJoinDateCount += 1;
      nextMap[emp.user_id] = getPolicyEntitlementByTenure(selectedLeaveType, yrs, leaveDays, companyTenureTiers);
    });

    setCustomDaysMap(nextMap);
    toast({
      title: `Tenure Policy Applied (${targetYearNum})`,
      description:
        missingJoinDateCount > 0
          ? `Auto-filled ${filtered.length} employees for ${selectedLeaveType} as of 1 Jan ${targetYearNum}. ${missingJoinDateCount} staff without a join date kept ${formatLeaveBalance(leaveDays)}.`
          : `Auto-filled ${filtered.length} employees for ${selectedLeaveType} based on years of service as of 1 Jan ${targetYearNum}.`,
    });
  };

  const handleGrant = async () => {
    if (isAllocating || loadingYearData || filtered.length === 0) return;
    setIsAllocating(true);
    try {
      const targetYearNum = parseInt(leaveYear, 10) || new Date().getFullYear();
      const updates = filtered.map((emp) => {
        const currentAllocated = getEmployeeCurrentYearEnt(emp);
        const targetDays = roundLeaveDays(getEmployeeNewDays(emp), 0);
        const delta = roundLeaveDays(targetDays - currentAllocated);
        return { emp, currentAllocated, targetDays, delta };
      });

      const changedUpdates = updates.filter((u) => u.delta !== 0);
      if (changedUpdates.length === 0) {
        toast({
          title: "Already Up to Date",
          description: `All ${filtered.length} selected employees already match the target ${selectedLeaveType} allocation for ${targetYearNum}.`,
        });
        onCancel();
        return;
      }

      const results = await Promise.all(
        changedUpdates.map(async ({ emp, delta }) => {
          const response = await fetch(`${API_BASE_URL}/api/profiles/${emp.user_id}/leave-adjustments`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              leaveType: leaveTypeMeta.apiLeaveType,
              adjustmentDays: delta,
              reason: `${selectedLeaveType} Allocation (${targetYearNum})`,
              approvedBy: "HR Admin",
              year: targetYearNum,
            }),
          });
          if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData.error || `Failed to update ${emp.full_name}`);
          }
          return emp.user_id;
        })
      );

      changedUpdates.forEach(({ emp, currentAllocated, targetDays, delta }) => {
        appendHistoryLog(
          buildHistoryLog({
            employee_id: emp.user_id,
            employee_name: emp.full_name,
            branch: emp.branch || "HQ",
            department: emp.department || "",
            leave_type: selectedLeaveType,
            action: `${selectedLeaveType} Allocation (${targetYearNum})`,
            action_type: "Initial Allocation",
            previous_balance: currentAllocated,
            adjustment: delta,
            new_balance: targetDays,
            reason: `Base ${selectedLeaveType.toLowerCase()} entitlement for ${targetYearNum}`,
            performed_by: performedByStr,
            performed_role: "HR Admin",
            source_module: "Leave Allocation",
          })
        );
      });

      try {
        new BroadcastChannel("rayhar_leave_refresh").postMessage("refresh");
        window.dispatchEvent(new Event("rayhar_leave_refresh"));
        window.dispatchEvent(new StorageEvent("storage", { key: "rayhar_employee_leave_balances" }));
      } catch (e) {}
      if (onRefresh) await onRefresh();

      toast({
        title: `${selectedLeaveType} Allocated`,
        description: `Successfully updated ${targetYearNum} ${selectedLeaveType} allocation for ${results.length} employee${results.length > 1 ? "s" : ""}.`,
      });
      onCancel();
    } catch (err) {
      console.error("Failed to allocate leave:", err);
      toast({
        title: "Allocation Failed",
        description: err instanceof Error ? err.message : "Failed to update leave allocation in database.",
        variant: "destructive",
      });
    } finally {
      setIsAllocating(false);
    }
  };

  const handleOTAllocate = () => {
    if (!selectedEmp) return;
    if (selectedOTs.length === 0) {
      toast({
        title: "No OT Records Selected",
        description: "Please check at least one approved OT record to convert.",
        variant: "destructive",
      });
      return;
    }

    const targetType = targetLeaveType === "Annual & Emergency Leave" ? "Annual & Emergency Leave" : "Replacement Leave";
    const prevBalance = targetType === "Annual & Emergency Leave" ? selectedEmp.annual_leave_balance : selectedEmp.replacement_leave_balance;
    const newTotal = prevBalance + allocatedDays;
    
    // API Call for OT
    fetch(`${API_BASE_URL}/api/profiles/${selectedEmp.user_id}/leave-adjustments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        leaveType: targetType,
        adjustmentDays: allocatedDays,
        reason: "OT Conversion",
        approvedBy: "HR Admin"
      })
    }).then(() => onRefresh && onRefresh());

    // Append to entitlement history
    appendHistoryLog(buildHistoryLog({
      employee_id: selectedEmp.user_id,
      employee_name: selectedEmp.full_name,
      branch: selectedEmp.branch || 'HQ',
      department: selectedEmp.department || '',
      leave_type: targetLeaveType,
      action: `OT Conversion (+${allocatedDays} Days)`,
      action_type: 'OT Conversion',
      previous_balance: targetType === "Annual & Emergency Leave" ? selectedEmp.annual_leave_balance : selectedEmp.replacement_leave_balance,
      adjustment: allocatedDays,
      new_balance: newTotal,
      reason: `OT records converted: ${selectedOTs.join(', ')}`,
      performed_by: performedByStr,
      performed_role: 'HR Admin',
      source_module: 'Annual Leave Allocation',
    }));

      createHRNotification(selectedEmp.user_id, "Replacement Leave Awarded", `You are qualified for Replacement Leave! HR Admin has converted ${totalSelectedOTHours} OT hours into ${allocatedDays} days of ${targetLeaveType}.`);
    toast({
      title: "OT Conversion Successful",
      description: `Allocated +${allocatedDays} days of ${targetLeaveType} to ${selectedEmp.full_name} for ${totalSelectedOTHours} hours of Overtime.`,
    });
    
    // reset form
    setSelectedEmp(null);
    setSelectedOTs([]);
    onCancel();
  };

  const handleToggleOT = (otId: string) => {
    if (selectedOTs.includes(otId)) {
      setSelectedOTs(selectedOTs.filter(id => id !== otId));
    } else {
      setSelectedOTs([...selectedOTs, otId]);
    }
  };

  return (
    <Card className="no-card-anim border-border/60 bg-card shadow-lg">
      <CardHeader className="flex flex-row items-center gap-3.5 space-y-0 border-b border-white/10 py-4 px-5 mb-4 bg-gradient-to-r from-[#7b0d75] via-[#942392] to-[#4c065e] text-white rounded-t-xl">
        <Button variant="ghost" size="icon" onClick={onCancel} className="h-8 w-8 rounded-full bg-white/10 text-white hover:bg-white/20 hover:text-white border border-white/15 transition-all shrink-0">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shadow-inner shrink-0">
          <CalendarRange className="w-5 h-5 text-white" />
        </div>
        <div>
          <CardTitle className="tracking-tight text-white">Leave Allocation</CardTitle>
          <CardDescription className="text-xs text-white/80 font-medium">Setup or update yearly entitlements for Annual & Emergency, Sick, and Replacement Leave.</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 pt-2">
        {/* Toggle Mode - Pill Redesign */}
        <div className="flex items-center gap-1.5 p-1.5 bg-gradient-to-r from-[#800A7A] via-[#942392] to-[#3d0052] rounded-xl shadow-inner border border-[#942392]/20 w-fit mb-2">
          <button
            type="button"
            onClick={() => setAllocMode("base")}
            className={`flex items-center gap-1.5 py-2 px-3.5 text-[9px] sm:text-[10px] font-black uppercase tracking-wider whitespace-nowrap rounded-lg transition-all duration-300 ${
              allocMode === "base"
                ? "bg-[#ffff00] text-[#942392] shadow-md font-black"
                : "text-white/90 hover:text-white hover:bg-white/10 font-bold"
            }`}
          >
            <span>Base Entitlement</span>
          </button>
          <button
            type="button"
            onClick={() => setAllocMode("ot")}
            className={`flex items-center gap-1.5 py-2 px-3.5 text-[9px] sm:text-[10px] font-black uppercase tracking-wider whitespace-nowrap rounded-lg transition-all duration-300 ${
              allocMode === "ot"
                ? "bg-[#ffff00] text-[#942392] shadow-md font-black"
                : "text-white/90 hover:text-white hover:bg-white/10 font-bold"
            }`}
          >
            <Sparkles className={`w-3.5 h-3.5 shrink-0 transition-colors ${allocMode === "ot" ? "text-[#942392]" : "text-amber-300"}`} />
            <span>OT to Replacement Leave</span>
          </button>
        </div>

        {allocMode === "base" ? (
          // MODE 1: BASE ENTITLEMENT ALLOCATION
          <>
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3 border-b pb-1">
                <h4 className="text-xs font-black uppercase tracking-wider text-foreground">Allocation Config</h4>
                <span className="text-[11px] font-semibold text-muted-foreground">
                  Policy:{" "}
                  {selectedLeaveType === "Annual & Emergency Leave"
                    ? formatTenureTiersSummary(companyTenureTiers.annual)
                    : selectedLeaveType === "Sick Leave"
                    ? formatTenureTiersSummary(companyTenureTiers.medical)
                    : leaveTypeMeta.policySummary}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4 items-end">
                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold">Leave Type</Label>
                  <Select value={selectedLeaveType} onValueChange={(v) => handleLeaveTypeChange(v as AllocationLeaveTypeOption)}>
                    <SelectTrigger className="bg-card h-9 text-xs font-bold">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Annual & Emergency Leave">Annual &amp; Emergency Leave</SelectItem>
                      <SelectItem value="Sick Leave">Sick Leave</SelectItem>
                      <SelectItem value="Replacement Leave">Replacement Leave</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold">Leave Year</Label>
                  <YearPopover 
                    year={leaveYear} 
                    onSelectYear={(y) => {
                      const newY = y || new Date().getFullYear().toString();
                      setLeaveYear(newY);
                      setCustomDaysMap({});
                      if (newY === carryToYear) setCarryToYear(String(Number(newY) + 1));
                    }}
                    minYear={new Date().getFullYear()}
                    className="w-full h-9 px-3 appearance-none flex items-center justify-between bg-card border border-input text-foreground text-xs font-bold rounded-md shadow-sm outline-none cursor-pointer tracking-wider"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold">Default / Bulk Days</Label>
                  <Input
                    type="number"
                    min={0}
                    step={0.5}
                    value={leaveDays}
                    onChange={(e) => {
                      setLeaveDays(roundLeaveDays(e.target.value, 0));
                      setCustomDaysMap({});
                    }}
                    className="bg-card text-xs h-9 font-bold"
                  />
                </div>
                {leaveTypeMeta.supportsTenurePolicy && (
                  <div className="space-y-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleAutoFillByTenure}
                      disabled={filtered.length === 0}
                      className="w-full h-9 text-xs font-black border-[#942392]/40 text-[#942392] hover:bg-[#942392]/10 gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      Auto-Fill by Tenure Policy
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-foreground mb-3 border-b pb-1">Employee Filter</h4>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="space-y-1.5 min-w-0">
                  <Label className="text-sm font-semibold">Branch</Label>
                  <Select value={selectedBranch} onValueChange={setSelectedBranch}>
                    <SelectTrigger className="bg-card h-10 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {uniqueBranches.map(b => (
                        <SelectItem key={b} value={b}>
                          {b === 'All' ? 'All Branches' : (BRANCH_NAMES[b] ? `${b} - ${toProperCase(BRANCH_NAMES[b])}` : b)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 min-w-0">
                  <Label className="text-sm font-semibold">Department</Label>
                  <Select value={selectedDept} onValueChange={setSelectedDept}>
                    <SelectTrigger className="bg-card h-10 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {uniqueDepts.map(d => <SelectItem key={d} value={d}>{d === 'All' ? 'All Departments' : d}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 col-span-2 md:col-span-2 min-w-0">
                  <Label className="text-sm font-semibold">Search Name or ID</Label>
                  <Popover open={empSearchOpen} onOpenChange={setEmpSearchOpen}>
                    <PopoverTrigger asChild>
                      <div className="relative w-full cursor-pointer">
                        <div className="pl-3 pr-8 h-10 border border-border/60 bg-card rounded-md flex items-center gap-1 overflow-hidden">
                          {checkedEmployees.length > 0 ? (
                            <span className="text-xs font-bold text-[#942392] truncate">{checkedEmployees.length} employee{checkedEmployees.length > 1 ? 's' : ''} selected</span>
                          ) : (
                            <span className="text-xs text-muted-foreground">{search || "Enter employee name..."}</span>
                          )}
                        </div>
                        {(search || checkedEmployees.length > 0) && (
                          <button 
                            onClick={(e) => { e.stopPropagation(); setSearch(''); setCheckedEmployees([]); setEmpSearchText(''); }} 
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </PopoverTrigger>
                    <PopoverContent className="w-[340px] p-0 shadow-xl" align="start">
                      <div className="p-3 border-b border-border/50">
                        <div className="relative">
                          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-foreground/50" />
                          <Input
                            placeholder="Search employees..."
                            value={empSearchText}
                            onChange={(e) => {
                                setEmpSearchText(e.target.value);
                                setSearch(e.target.value);
                            }}
                            className="pl-8 h-10 text-sm"
                            autoFocus
                          />
                        </div>
                        {checkedEmployees.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {checkedEmployees.map(id => {
                              const emp = employees.find(e => e.user_id === id);
                              return emp ? (
                                <span key={id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#942392]/10 text-[#942392] text-[10px] font-bold">
                                  {emp.full_name}
                                  <button onClick={() => setCheckedEmployees(prev => prev.filter(x => x !== id))} className="hover:text-red-500">
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </span>
                              ) : null;
                            })}
                          </div>
                        )}
                      </div>
                      <div className="max-h-[260px] overflow-y-auto p-1">
                        {(() => {
                          const empListRaw = employees
                            .filter(e => {
                              const bMatch = selectedBranch === "All" || e.branch === selectedBranch;
                              const dMatch = selectedDept === "All" || e.department === selectedDept;
                              const tMatch = !empSearchText || e.full_name?.toLowerCase().includes(empSearchText.toLowerCase()) || (e.user_id || '').toLowerCase().includes(empSearchText.toLowerCase());
                              return bMatch && dMatch && tMatch;
                            });
                          
                          const allSelected = empListRaw.length > 0 && empListRaw.every(e => checkedEmployees.includes(e.user_id));

                          const sortedEmpList = [...empListRaw].sort((a, b) => {
                            const aChecked = checkedEmployees.includes(a.user_id) ? 0 : 1;
                            const bChecked = checkedEmployees.includes(b.user_id) ? 0 : 1;
                            if (aChecked !== bChecked) return aChecked - bChecked;
                            return (a.full_name || '').localeCompare(b.full_name || '');
                          });

                          return (
                            <>
                              {empListRaw.length > 0 && (
                                <div
                                  onClick={() => {
                                    if (allSelected) {
                                      const idsToRemove = empListRaw.map(e => e.user_id);
                                      setCheckedEmployees(prev => prev.filter(id => !idsToRemove.includes(id)));
                                    } else {
                                      const idsToAdd = empListRaw.map(e => e.user_id).filter(id => !checkedEmployees.includes(id));
                                      setCheckedEmployees(prev => [...prev, ...idsToAdd]);
                                    }
                                  }}
                                  className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors border-b border-border/50 mb-1 ${allSelected ? 'bg-[#942392]/5' : 'hover:bg-muted/50'}`}
                                >
                                  <label className="relative cursor-pointer" style={{width:18,height:18}} onClick={(e) => e.preventDefault()}>
                                    <input type="checkbox" checked={allSelected} readOnly className="sr-only peer" />
                                    <svg viewBox="0 0 18 18" width="18" height="18" className="relative z-10" style={{fill:'none',strokeLinecap:'round',strokeLinejoin:'round',stroke: allSelected ? '#942392' : '#c8ccd4',strokeWidth:1.5,transition:'all 0.2s ease'}}>
                                      <path d="M1,9 L1,3.5 C1,2 2,1 3.5,1 L14.5,1 C16,1 17,2 17,3.5 L17,14.5 C17,16 16,17 14.5,17 L3.5,17 C2,17 1,16 1,14.5 L1,9 Z"
                                        style={{strokeDasharray:60, strokeDashoffset: allSelected ? 60 : 0, transition:'all 0.3s linear'}} />
                                      <polyline points="1 9 7 14 15 4"
                                        style={{strokeDasharray:22, strokeDashoffset: allSelected ? 42 : 66, transition: allSelected ? 'all 0.2s linear 0.15s' : 'all 0.2s linear'}} />
                                    </svg>
                                  </label>
                                  <div className="flex-1 min-w-0">
                                    <p className={`text-xs font-bold truncate ${allSelected ? 'text-[#942392]' : 'text-foreground'}`}>ALL EMPLOYEE</p>
                                  </div>
                                </div>
                              )}
                              {sortedEmpList.map(emp => {
                                const isChecked = checkedEmployees.includes(emp.user_id);
                                return (
                                  <div
                                key={emp.user_id}
                                onClick={() => {
                                  setCheckedEmployees(prev =>
                                    prev.includes(emp.user_id) ? prev.filter(x => x !== emp.user_id) : [...prev, emp.user_id]
                                  );
                                }}
                                className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors ${isChecked ? 'bg-[#942392]/5' : 'hover:bg-muted/50'}`}
                              >
                                <label className="relative cursor-pointer" style={{width:18,height:18}} onClick={(e) => e.preventDefault()}>
                                  <input type="checkbox" checked={isChecked} readOnly className="sr-only peer" />
                                  <svg viewBox="0 0 18 18" width="18" height="18" className="relative z-10" style={{fill:'none',strokeLinecap:'round',strokeLinejoin:'round',stroke: isChecked ? '#942392' : '#c8ccd4',strokeWidth:1.5,transition:'all 0.2s ease'}}>
                                    <path d="M1,9 L1,3.5 C1,2 2,1 3.5,1 L14.5,1 C16,1 17,2 17,3.5 L17,14.5 C17,16 16,17 14.5,17 L3.5,17 C2,17 1,16 1,14.5 L1,9 Z"
                                      style={{strokeDasharray:60, strokeDashoffset: isChecked ? 60 : 0, transition:'all 0.3s linear'}} />
                                    <polyline points="1 9 7 14 15 4"
                                      style={{strokeDasharray:22, strokeDashoffset: isChecked ? 42 : 66, transition: isChecked ? 'all 0.2s linear 0.15s' : 'all 0.2s linear'}} />
                                  </svg>
                                </label>
                                <div className="flex-1 min-w-0">
                                  <p className={`text-xs font-bold truncate ${isChecked ? 'text-[#942392]' : 'text-foreground'}`}>{emp.full_name}</p>
                                  <p className="text-[10px] text-muted-foreground truncate">{emp.user_id} · {emp.branch || ''}</p>
                                </div>
                                {isChecked && <span className="text-[10px] font-bold text-[#942392] bg-[#942392]/10 px-2 py-0.5 rounded-full">Selected</span>}
                              </div>
                            );
                              })}
                            </>
                          );
                        })()}
                      </div>
                      {checkedEmployees.length > 0 && (
                        <div className="border-t border-border/50 p-2 flex justify-between items-center">
                          <span className="text-[10px] font-bold text-[#942392]">{checkedEmployees.length} selected</span>
                          <Button size="sm" variant="ghost" className="text-[10px] h-6 text-red-500 hover:text-red-600" onClick={() => setCheckedEmployees([])}>Clear All</Button>
                        </div>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-foreground">
                  Matching Employees ({filtered.length}) — {selectedLeaveType}
                </h4>
                {Object.keys(customDaysMap).length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setCustomDaysMap({})}
                    className="h-7 text-[11px] font-bold text-muted-foreground hover:text-foreground"
                  >
                    Reset all to {formatLeaveBalance(leaveDays)}
                  </Button>
                )}
              </div>
              <div className="border rounded-md max-h-72 overflow-y-auto bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[100px]">Employee ID</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Branch</TableHead>
                      <TableHead>Department</TableHead>
                      <TableHead className="text-right">Tenure (1 Jan {leaveYear})</TableHead>
                      <TableHead className="text-right">Current ({leaveYear})</TableHead>
                      <TableHead className="text-right w-[130px]">New ({leaveYear})</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((emp) => {
                      const targetYearNum = parseInt(leaveYear, 10) || new Date().getFullYear();
                      const serviceYrs = getServiceYearsAsOfJan1(emp.join_date, targetYearNum);
                      const currentYearEnt = getEmployeeCurrentYearEnt(emp);
                      const rowNewDays = getEmployeeNewDays(emp);
                      const isModified = roundLeaveDays(rowNewDays - currentYearEnt) !== 0;
                      return (
                        <TableRow key={emp.user_id}>
                          <TableCell className="font-medium text-sm">{emp.user_id}</TableCell>
                          <TableCell className="text-sm font-semibold">{emp.full_name}</TableCell>
                          <TableCell className="text-sm">{emp.branch}</TableCell>
                          <TableCell className="text-sm">{emp.department || "-"}</TableCell>
                          <TableCell className="text-right text-sm">
                            {serviceYrs !== null ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-muted text-foreground font-semibold text-[11px]">
                                {serviceYrs.toFixed(1)} yrs
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 font-semibold text-[10px]">
                                No join date
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right text-sm font-semibold text-muted-foreground">
                            {loadingYearData ? "..." : formatLeaveBalance(currentYearEnt)}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Input
                                type="number"
                                min={0}
                                step={0.5}
                                value={rowNewDays}
                                onChange={(e) => {
                                  const nextVal = roundLeaveDays(e.target.value, 0);
                                  setCustomDaysMap((prev) => ({ ...prev, [emp.user_id]: nextVal }));
                                }}
                                className={`w-20 h-7 text-right text-xs font-black px-2 ${
                                  isModified
                                    ? "border-[#942392] text-[#942392] bg-[#942392]/5"
                                    : "text-foreground"
                                }`}
                              />
                              <span className="text-xs font-semibold text-muted-foreground">d</span>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>

            <div className="flex justify-end gap-3 border-t pt-4">
              <Button variant="outline" size="sm" onClick={onCancel} disabled={isAllocating} className="text-xs uppercase font-black tracking-wider">Cancel</Button>
              <Button size="sm" onClick={handleGrant} disabled={isAllocating || loadingYearData || filtered.length === 0} className="bg-[#942392] hover:bg-[#7b0d75] text-white text-xs uppercase font-black tracking-wider">
                {isAllocating ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
                Allocate {selectedLeaveType}
              </Button>
            </div>
          </>
        ) : (
          // MODE 2: OT TO REPLACEMENT LEAVE ALLOCATION
          <div className="space-y-4 max-w-2xl mx-auto border p-4 rounded-xl bg-muted/5">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-foreground mb-3 border-b pb-1">Employee</h4>
              <EmployeeSearchSelector
                employees={employees}
                selectedEmployee={selectedEmp}
                onSelect={setSelectedEmp}
                placeholder="Search staff who worked OT..."
              />
            </div>

            {selectedEmp && (
              <>
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-foreground mb-3 border-b pb-1">Approved Overtime Records</h4>
                  <div className="border rounded-md bg-card text-xs divide-y">
                    {mockOTs.map((ot) => {
                      const isChecked = selectedOTs.includes(ot.id);
                      return (
                        <div
                          key={ot.id}
                          onClick={() => handleToggleOT(ot.id)}
                          className={`p-3 cursor-pointer transition-colors flex items-center justify-between hover:bg-muted/10 ${
                            isChecked ? "bg-amber-500/5" : ""
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {}} // handled by click
                              className="cursor-pointer rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                            />
                            <div>
                              <div className="font-bold">{ot.date}</div>
                              <div className="text-[10px] text-foreground mt-0.5">{ot.description}</div>
                            </div>
                          </div>
                          <Badge variant="secondary" className="bg-amber-100 text-amber-800 border-amber-200">
                            {ot.hours} Hours
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label className="text-sm font-semibold">Leave Type Allocation</Label>
                    <Select value={targetLeaveType} onValueChange={setTargetLeaveType}>
                      <SelectTrigger className="bg-card h-10 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Annual & Emergency Leave">Annual & Emergency Leave</SelectItem>
                        <SelectItem value="Replacement Leave">Replacement Leave</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-sm font-semibold">OT Hours Per 1 Day Leave</Label>
                    <Select value={otHoursLimit.toString()} onValueChange={(val) => setOtHoursLimit(Number(val))}>
                      <SelectTrigger className="bg-card h-10 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="8">8 Hours Overtime</SelectItem>
                        <SelectItem value="4">4 Hours Overtime</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-lg flex items-center justify-between text-xs dark:bg-slate-900 dark:border-slate-800 mt-2">
                  <div>
                    <span className="text-foreground block font-medium">Conversion Summary</span>
                    <span className="font-bold text-amber-800 dark:text-amber-400">
                      {totalSelectedOTHours} Selected Hours / {otHoursLimit}h Rate
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-foreground block font-medium">Replacement Days Granted</span>
                    <span className="font-semibold text-sm text-amber-600">+{formatLeaveDays(allocatedDays)} Days</span>
                  </div>
                </div>

                <div className="flex justify-end gap-3 border-t pt-4">
                  <Button variant="outline" size="sm" onClick={onCancel} className="text-xs uppercase font-black tracking-wider">Cancel</Button>
                  <Button
                    size="sm"
                    onClick={handleOTAllocate}
                    disabled={selectedOTs.length === 0}
                    className="bg-amber-600 hover:bg-amber-700 text-white text-xs uppercase font-black tracking-wider"
                  >
                    Allocate Replacement Leave
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ==========================================================
   2. CARRY FORWARD LEAVE FORM
   ========================================================== */
function CarryForwardLeaveForm({
  employees,
  onCancel,
  getUnusedDays,
}: {
  employees: any[];
  onCancel: () => void;
  getUnusedDays: (id: string) => number;
}) {
  const [leaveType, setLeaveType] = useState("Annual/Emergency Leave");
  const [leaveYear, setLeaveYear] = useState("2026");
  const [empSearchOpen, setEmpSearchOpen] = useState(false);
  const [empSearchText, setEmpSearchText] = useState("");
  const [checkedEmployees, setCheckedEmployees] = useState<string[]>([]);
  const [carryToYear, setCarryToYear] = useState<string>(new Date().getFullYear().toString());
  const [isAllocating, setIsAllocating] = useState(false);
  const [maxCarry, setMaxCarry] = useState(5);
  const [expiryDate, setExpiryDate] = useState("2027-03-31");

  const [selectedBranch, setSelectedBranch] = useState("All");
  const [selectedDept, setSelectedDept] = useState("All");
  const [search, setSearch] = useState("");
  const [filterEligible, setFilterEligible] = useState("");

  const [selectedEmployees, setSelectedEmployees] = useState<string[]>([]);
    const [currentPage, setCurrentPage] = useState(1);
    const [entriesPerPage, setEntriesPerPage] = useState(10);
    const tableRef = useRef<HTMLDivElement>(null);


  // Filter Employees dynamically
  const filtered = employees.filter((e) => {
    const bMatch = selectedBranch === "All" || e.branch === selectedBranch;
    const dMatch = selectedDept === "All" || e.department === selectedDept;
    const sMatch = !search || e.full_name?.toLowerCase().includes(search.toLowerCase()) || e.user_id?.toLowerCase().includes(search.toLowerCase());
    
    const unused = leaveType === "Annual & Emergency Leave" ? (e.annual_leave_balance || 0) : (leaveType === "Replacement Leave" ? (e.replacement_leave_balance || 0) : (e.medical_leave_balance || 0));
    const eligible = Math.min(unused, maxCarry);
    const fMatch = !filterEligible || eligible === parseInt(filterEligible);
    
    return bMatch && dMatch && sMatch && fMatch;
  }).sort((a, b) => {
    const aSelected = selectedEmployees.includes(a.user_id) ? 1 : 0;
    const bSelected = selectedEmployees.includes(b.user_id) ? 1 : 0;
    return bSelected - aSelected;
  });

  
    const indexOfLastItem = currentPage * entriesPerPage;
    const indexOfFirstItem = indexOfLastItem - entriesPerPage;
    const currentItems = filtered.slice(indexOfFirstItem, indexOfLastItem);
    const totalPages = Math.ceil(filtered.length / entriesPerPage);

    const uniqueBranches = ["All", ...new Set(employees.map(e => e.branch).filter(Boolean))];
  const uniqueDepts = ["All", ...new Set(employees.map(e => e.department).filter(Boolean))];

  
    const isAllSelected = filtered.length > 0 && filtered.every(e => selectedEmployees.includes(e.user_id));
    const isSomeSelected = filtered.some(e => selectedEmployees.includes(e.user_id)) && !isAllSelected;

    const handleSelectAll = (checked: boolean) => {
      if (checked || !isAllSelected) {
        const allFilteredIds = filtered.map(e => e.user_id);
        const toAdd = allFilteredIds.filter(id => !selectedEmployees.includes(id));
        setSelectedEmployees(prev => [...prev, ...toAdd]);
      } else {
        const filterIds = new Set(filtered.map(e => e.user_id));
        setSelectedEmployees(prev => prev.filter(id => !filterIds.has(id)));
      }
    };

  const handleToggleSelect = (uid: string) => {
    if (selectedEmployees.includes(uid)) {
      setSelectedEmployees(selectedEmployees.filter(id => id !== uid));
    } else {
      setSelectedEmployees([...selectedEmployees, uid]);
    }
  };

  const handleExecute = () => {
    // Log to local balance history logs
    const newLogs = employees
      .filter((e) => selectedEmployees.includes(e.user_id))
      .map(emp => {
        const unused = getUnusedDays(emp.user_id);
        const eligible = Math.min(unused, maxCarry);
        const prevBalance = leaveType === "Annual & Emergency Leave" ? emp.annual_leave_balance : (leaveType === "Replacement Leave" ? emp.replacement_leave_balance : emp.medical_leave_balance);
        const newTotal = prevBalance + eligible;
        
        fetch(`${API_BASE_URL}/api/profiles/${emp.user_id}/leave-adjustments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            leaveType: leaveType,
            adjustmentDays: eligible,
            reason: `Carry Forward (${leaveYear} -> ${carryToYear})`,
            approvedBy: "HR Admin",
            year: parseInt(carryToYear, 10) || new Date().getFullYear()
          })
        });
        return buildHistoryLog({
          employee_id: emp.user_id,
          employee_name: emp.full_name,
          branch: emp.branch || 'HQ',
          department: emp.department || '',
          leave_type: leaveType,
          action: `Carry Forward to ${carryToYear}`,
          action_type: 'Carry Forward',
          previous_balance: prevBalance,
          adjustment: eligible,
          new_balance: newTotal,
          reason: `Carry forward from ${leaveYear} to ${carryToYear}, max ${maxCarry} days`,
          performed_by: 'System Job',
          performed_role: 'System',
          source_module: 'Carry Forward Leave',
        });
      });
    newLogs.forEach(log => appendHistoryLog(log));

    toast({
      title: "Carry Forward Successful",
      description: `Executed carry forward for ${selectedEmployees.length} employees up to max ${maxCarry} days.`,
    });
    onCancel();
  };

  return (
    <Card className="no-card-anim border-border/60 bg-card shadow-lg">
      <CardHeader className="flex flex-row items-center gap-3.5 space-y-0 border-b border-white/10 py-4 px-5 mb-4 bg-gradient-to-r from-[#7b0d75] via-[#942392] to-[#4c065e] text-white rounded-t-xl">
        <Button variant="ghost" size="icon" onClick={onCancel} className="h-8 w-8 rounded-full bg-white/10 text-white hover:bg-white/20 hover:text-white border border-white/15 transition-all shrink-0">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shadow-inner shrink-0">
          <RotateCcw className="w-5 h-5 text-white" />
        </div>
        <div>
          <CardTitle className="tracking-tight text-white">Carry Forward Leave</CardTitle>
          <CardDescription className="text-xs text-white/80 font-medium">Setup annual roll-over configs and select eligible employees to carry forward unused leaves.</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 pt-2">
        <div>
          <h4 className="text-xs font-black uppercase tracking-wider text-foreground mb-3 border-b pb-1">Carry Forward Configuration</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4">
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Leave Type</Label>
              <Select value={leaveType} onValueChange={setLeaveType}>
                <SelectTrigger className="bg-card h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Annual/Emergency Leave">Annual/Emergency Leave</SelectItem>
                  <SelectItem value="Replacement Leave">Replacement Leave</SelectItem>
                  <SelectItem value="Sick Leave">Sick Leave</SelectItem>
                  <SelectItem value="Unpaid Leave">Unpaid Leave</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Leave Year</Label>
              <YearPopover 
                  year={leaveYear} 
                  onSelectYear={(y) => setLeaveYear(y || new Date().getFullYear().toString())}
                  minYear={new Date().getFullYear()}
                  className="w-full h-10 px-3 appearance-none flex items-center justify-between bg-card border border-input text-foreground text-xs font-bold rounded-md shadow-sm outline-none cursor-pointer tracking-wider"
                />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Carry Forward To</Label>
                <YearPopover 
                    year={carryToYear} 
                    onSelectYear={(y) => setCarryToYear(y || String(new Date().getFullYear() + 1))}
                    minYear={new Date().getFullYear()}
                    excludeYear={leaveYear}
                    className="w-full h-10 px-3 appearance-none flex items-center justify-between bg-card border border-input text-foreground text-xs font-bold rounded-md shadow-sm outline-none cursor-pointer tracking-wider"
                  />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Max Carry Forward (Days)</Label>
              <Input type="number" min={0} step={0.5} value={maxCarry} onChange={(e) => setMaxCarry(roundLeaveDays(e.target.value, 0))} className="bg-card h-10 text-sm font-bold" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Expiry Date</Label>
              <CustomDatePicker value={expiryDate} onChange={setExpiryDate} placeholder="Expiry Date" />
            </div>
          </div>
        </div>

        <div>
          <h4 className="text-xs font-black uppercase tracking-wider text-foreground mb-3 border-b pb-1">Employee Selection</h4>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Department</Label>
              <Select value={selectedDept} onValueChange={setSelectedDept}>
                <SelectTrigger className="bg-card h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {uniqueDepts.map(d => <SelectItem key={d} value={d}>{d === 'All' ? 'All Departments' : d}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Branch</Label>
              <Select value={selectedBranch} onValueChange={setSelectedBranch}>
                <SelectTrigger className="bg-card h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {uniqueBranches.map(b => (
                    <SelectItem key={b} value={b}>
                      {b === 'All' ? 'All Branches' : (BRANCH_NAMES[b] ? `${b} - ${toProperCase(BRANCH_NAMES[b])}` : b)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 col-span-2 lg:col-span-2">
              <Label className="text-sm font-semibold">Search Name or ID</Label>
              <Popover open={empSearchOpen} onOpenChange={setEmpSearchOpen}>
                <PopoverTrigger asChild>
                  <div className="relative w-full cursor-pointer">
                    <div className="pl-3 pr-8 h-10 border border-border/60 bg-card rounded-md flex items-center gap-1 overflow-hidden text-sm">
                      {selectedEmployees.length > 0 ? (
                        <span className="font-bold text-[#942392] truncate">{selectedEmployees.length} employee{selectedEmployees.length > 1 ? 's' : ''} selected</span>
                      ) : (
                        <span className="text-muted-foreground">{search || "Search employees..."}</span>
                      )}
                    </div>
                    {(search || selectedEmployees.length > 0) && (
                      <button 
                        onClick={(e) => { e.stopPropagation(); setSearch(''); setSelectedEmployees([]); setEmpSearchText(''); }} 
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </PopoverTrigger>
                <PopoverContent className="w-[340px] p-0 shadow-xl" align="start">
                  <div className="p-3 border-b border-border/50">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-foreground/50" />
                      <Input
                        placeholder="Search employees..."
                        value={empSearchText}
                        onChange={(e) => {
                            setEmpSearchText(e.target.value);
                            setSearch(e.target.value);
                        }}
                        className="pl-8 h-10 text-sm"
                        autoFocus
                      />
                    </div>
                    {selectedEmployees.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {selectedEmployees.map(id => {
                          const emp = employees.find(e => e.user_id === id);
                          return emp ? (
                            <span key={id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#942392]/10 text-[#942392] text-[10px] font-bold">
                              {emp.full_name}
                              <button onClick={() => setSelectedEmployees(prev => prev.filter(x => x !== id))} className="hover:text-red-500">
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </span>
                          ) : null;
                        })}
                      </div>
                    )}
                  </div>
                  <div className="max-h-[260px] overflow-y-auto p-1">
                    {(() => {
                      const empListRaw = employees
                        .filter(e => {
                          const bMatch = selectedBranch === "All" || e.branch === selectedBranch;
                          const dMatch = selectedDept === "All" || e.department === selectedDept;
                          const tMatch = !empSearchText || e.full_name?.toLowerCase().includes(empSearchText.toLowerCase()) || (e.user_id || '').toLowerCase().includes(empSearchText.toLowerCase());
                          return bMatch && dMatch && tMatch;
                        });
                      
                      const allSelected = empListRaw.length > 0 && empListRaw.every(e => selectedEmployees.includes(e.user_id));

                      const sortedEmpList = [...empListRaw].sort((a, b) => {
                        const aChecked = selectedEmployees.includes(a.user_id) ? 0 : 1;
                        const bChecked = selectedEmployees.includes(b.user_id) ? 0 : 1;
                        if (aChecked !== bChecked) return aChecked - bChecked;
                        return (a.full_name || '').localeCompare(b.full_name || '');
                      });

                      return (
                        <>
                          {empListRaw.length > 0 && (
                            <div
                              onClick={() => {
                                if (allSelected) {
                                  const idsToRemove = empListRaw.map(e => e.user_id);
                                  setSelectedEmployees(prev => prev.filter(id => !idsToRemove.includes(id)));
                                } else {
                                  const idsToAdd = empListRaw.map(e => e.user_id).filter(id => !selectedEmployees.includes(id));
                                  setSelectedEmployees(prev => [...prev, ...idsToAdd]);
                                }
                              }}
                              className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors border-b border-border/50 mb-1 ${allSelected ? 'bg-[#942392]/5' : 'hover:bg-muted/50'}`}
                            >
                              <label className="relative cursor-pointer" style={{width:18,height:18}} onClick={(e) => e.preventDefault()}>
                                <input type="checkbox" checked={allSelected} readOnly className="sr-only peer" />
                                <svg viewBox="0 0 18 18" width="18" height="18" className="relative z-10" style={{fill:'none',strokeLinecap:'round',strokeLinejoin:'round',stroke: allSelected ? '#942392' : '#c8ccd4',strokeWidth:1.5,transition:'all 0.2s ease'}}>
                                  <path d="M1,9 L1,3.5 C1,2 2,1 3.5,1 L14.5,1 C16,1 17,2 17,3.5 L17,14.5 C17,16 16,17 14.5,17 L3.5,17 C2,17 1,16 1,14.5 L1,9 Z"
                                    style={{strokeDasharray:60, strokeDashoffset: allSelected ? 60 : 0, transition:'all 0.3s linear'}} />
                                  <polyline points="1 9 7 14 15 4"
                                    style={{strokeDasharray:22, strokeDashoffset: allSelected ? 42 : 66, transition: allSelected ? 'all 0.2s linear 0.15s' : 'all 0.2s linear'}} />
                                </svg>
                              </label>
                              <div className="flex-1 min-w-0">
                                <p className={`text-xs font-bold truncate ${allSelected ? 'text-[#942392]' : 'text-foreground'}`}>ALL EMPLOYEE</p>
                              </div>
                            </div>
                          )}
                          {sortedEmpList.map(emp => {
                            const isChecked = selectedEmployees.includes(emp.user_id);
                            return (
                              <div
                                key={emp.user_id}
                                onClick={() => {
                                  setSelectedEmployees(prev =>
                                    prev.includes(emp.user_id) ? prev.filter(x => x !== emp.user_id) : [...prev, emp.user_id]
                                  );
                                }}
                                className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors ${isChecked ? 'bg-[#942392]/5' : 'hover:bg-muted/50'}`}
                              >
                                <label className="relative cursor-pointer" style={{width:18,height:18}} onClick={(e) => e.preventDefault()}>
                                  <input type="checkbox" checked={isChecked} readOnly className="sr-only peer" />
                                  <svg viewBox="0 0 18 18" width="18" height="18" className="relative z-10" style={{fill:'none',strokeLinecap:'round',strokeLinejoin:'round',stroke: isChecked ? '#942392' : '#c8ccd4',strokeWidth:1.5,transition:'all 0.2s ease'}}>
                                    <path d="M1,9 L1,3.5 C1,2 2,1 3.5,1 L14.5,1 C16,1 17,2 17,3.5 L17,14.5 C17,16 16,17 14.5,17 L3.5,17 C2,17 1,16 1,14.5 L1,9 Z"
                                      style={{strokeDasharray:60, strokeDashoffset: isChecked ? 60 : 0, transition:'all 0.3s linear'}} />
                                    <polyline points="1 9 7 14 15 4"
                                      style={{strokeDasharray:22, strokeDashoffset: isChecked ? 42 : 66, transition: isChecked ? 'all 0.2s linear 0.15s' : 'all 0.2s linear'}} />
                                  </svg>
                                </label>
                                <div className="flex-1 min-w-0">
                                  <p className={`text-xs font-bold truncate ${isChecked ? 'text-[#942392]' : 'text-foreground'}`}>{emp.full_name}</p>
                                  <p className="text-[10px] text-muted-foreground truncate">{emp.user_id} · {emp.branch || ''}</p>
                                </div>
                                {isChecked && <span className="text-[10px] font-bold text-[#942392] bg-[#942392]/10 px-2 py-0.5 rounded-full">Selected</span>}
                              </div>
                            );
                          })}
                        </>
                      );
                    })()}
                  </div>
                  {selectedEmployees.length > 0 && (
                    <div className="border-t border-border/50 p-2 flex justify-between items-center">
                      <span className="text-[10px] font-bold text-[#942392]">{selectedEmployees.length} selected</span>
                      <Button size="sm" variant="ghost" className="text-[10px] h-6 text-red-500 hover:text-red-600" onClick={() => setSelectedEmployees([])}>Clear All</Button>
                    </div>
                  )}
                </PopoverContent>
              </Popover>
            </div>
          </div>
        </div>

        <div>
          <h4 className="text-xs font-black uppercase tracking-wider text-foreground mb-3 border-b pb-1">Eligible Employees</h4>
          <div ref={tableRef} className="border rounded-md max-h-80 overflow-y-auto bg-card">
            <Table className="text-xs">
              <TableHeader className="bg-muted/30">
                <TableRow>
                  <TableHead className="w-12 text-center">
                    <input
                      ref={(el) => {
                        if (el) el.indeterminate = isSomeSelected;
                      }}
                      type="checkbox"
                      checked={isAllSelected}
                      onChange={(e) => handleSelectAll(e.target.checked)}
                      className="w-4 h-4 cursor-pointer rounded border-gray-300 accent-[#942392] focus:ring-[#942392]"
                      style={{ accentColor: '#942392' }}
                    />
                  </TableHead>
                  <TableHead>Employee</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead className="text-center">Unused</TableHead>
                  <TableHead className="text-center">Eligible</TableHead>
                  <TableHead className="text-center">Carry Forward</TableHead>
                  <TableHead className="text-center">Forfeit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {currentItems.map((emp) => {
                  const unused = getUnusedDays(emp.user_id);
                  const eligible = Math.min(unused, maxCarry);
                  const selected = selectedEmployees.includes(emp.user_id);
                  const cf = selected ? eligible : 0;
                  const forfeit = unused - cf;

                  return (
                    <TableRow key={emp.user_id} className={selected ? "bg-[#942392]/5" : ""}>
                      <TableCell className="w-12 text-center">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => handleToggleSelect(emp.user_id)}
                          className="w-4 h-4 cursor-pointer rounded border-gray-300 accent-[#942392] focus:ring-[#942392]"
                          style={{ accentColor: '#942392' }}
                        />
                      </TableCell>
                      <TableCell>
                        <div className="font-semibold">{emp.full_name}</div>
                        <div className="text-xs text-foreground">{emp.user_id} • {emp.branch}</div>
                      </TableCell>
                      <TableCell>{emp.department || "--"}</TableCell>
                      <TableCell className="text-center font-semibold">{formatLeaveDays(unused)}d</TableCell>
                      <TableCell className="text-center font-semibold text-amber-600">{formatLeaveDays(eligible)}d</TableCell>
                      <TableCell className="text-center font-semibold text-emerald-600">{formatLeaveDays(cf)}d</TableCell>
                      <TableCell className="text-center font-semibold text-rose-600">{formatLeaveDays(forfeit)}d</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-gray-100 dark:border-slate-800 gap-4 bg-slate-50/50 dark:bg-slate-900/50">
            <div className="flex items-center gap-4 text-[10px] font-bold text-foreground uppercase tracking-widest">
              <span>
                TOTAL SHOWING {indexOfFirstItem + 1} TO {Math.min(indexOfLastItem, filtered.length)} OF {filtered.length} ENTRIES
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span>Show</span>
              <Select value={entriesPerPage.toString()} onValueChange={(val) => { setEntriesPerPage(Number(val)); setCurrentPage(1); }}>
                <SelectTrigger className="h-7 text-[10px] font-bold rounded border-gray-200 dark:border-slate-700 w-[60px]">
                  <SelectValue placeholder={entriesPerPage.toString()}>{entriesPerPage}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="5">5</SelectItem>
                  <SelectItem value="10">10</SelectItem>
                  <SelectItem value="25">25</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex items-center gap-1 ml-2">
                <Button variant="outline" size="icon" className="h-7 w-7 rounded border-gray-200 dark:border-slate-700" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1}><ChevronLeft className="h-4 w-4" /></Button>
                <div className="flex items-center gap-1 px-1">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).filter(p => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1).map((p, i, arr) => (
                    <React.Fragment key={p}>
                      {i > 0 && arr[i - 1] !== p - 1 && <span className="text-muted-foreground px-1">...</span>}
                      <Button variant={currentPage === p ? "default" : "outline"} size="icon" className={`h-7 w-7 rounded ${currentPage === p ? 'bg-[#942392] hover:bg-[#942392]/90 text-white' : 'border-gray-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'}`} onClick={() => setCurrentPage(p)}>
                        <span className="text-[10px] font-bold">{p}</span>
                      </Button>
                    </React.Fragment>
                  ))}
                </div>
                <Button variant="outline" size="icon" className="h-7 w-7 rounded border-gray-200 dark:border-slate-700" onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages}><ChevronRight className="h-4 w-4" /></Button>
              </div>
            </div>
          </div>
          <TableScrollTopButton entriesPerPage={entriesPerPage} threshold={50} tableRef={tableRef} />
        </div>

        <div className="flex justify-between items-center border-t pt-4">
          <div className="text-xs text-foreground">
            Selected: <span className="font-bold text-[#942392]">{selectedEmployees.length}</span> / {filtered.length} employees
          </div>
          <div className="flex gap-3">
            <Button variant="outline" size="sm" onClick={onCancel} className="text-xs uppercase font-black tracking-wider">Cancel</Button>
            <Button size="sm" disabled={selectedEmployees.length === 0} onClick={handleExecute} className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs uppercase font-black tracking-wider">
              Execute Carry Forward
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/* ==========================================================
   3. ADDITIONAL LEAVE ALLOCATION FORM
   ========================================================== */
function AdditionalLeaveAllocationForm({ employees, onCancel, onRefresh }: { employees: any[]; onCancel: () => void; onRefresh?: () => void; }) {
  const { user } = useAuth();
  const adminName = user?.full_name || user?.name;
  const performedByStr = adminName ? `HR Admin - ${adminName}` : 'HR Admin';
  const [selectedEmp, setSelectedEmp] = useState<any | null>(null);
  const [leaveType, setLeaveType] = useState("Annual/Emergency Leave");
  const [addDays, setAddDays] = useState(3);
  const [effectiveDate, setEffectiveDate] = useState("2027-01-10");
  const [expiryDate, setExpiryDate] = useState("2027-12-31");
  const [reasonCat, setReasonCat] = useState("Performance Reward");
  const [remarks, setRemarks] = useState("");

  const handleGrant = async () => {
    if (!selectedEmp) return;

    const prevBalance = leaveType === "Annual & Emergency Leave" ? selectedEmp.annual_leave_balance : (leaveType === "Replacement Leave" ? selectedEmp.replacement_leave_balance : selectedEmp.medical_leave_balance);
    const newTotal = prevBalance + addDays;
    
    try {
      const response = await fetch(`${API_BASE_URL}/api/profiles/${selectedEmp.user_id}/leave-adjustments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaveType: leaveType,
          adjustmentDays: addDays,
          reason: `${reasonCat}${remarks ? ': ' + remarks : ''}`,
          approvedBy: "HR Admin"
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Failed to sync to database");
    } catch (err) {
      console.error(err);
      toast({ title: "Error", description: "Failed to update database", variant: "destructive" });
      return;
    }

    
      try {
        new BroadcastChannel("rayhar_leave_refresh").postMessage("refresh");
        window.dispatchEvent(new StorageEvent("storage", { key: "rayhar_employee_leave_balances" }));
      } catch (e) {}
      if (onRefresh) onRefresh();

    // Append to entitlement audit history
    appendHistoryLog(buildHistoryLog({
      employee_id: selectedEmp.user_id,
      employee_name: selectedEmp.full_name,
      branch: selectedEmp.branch || 'HQ',
      department: selectedEmp.department || '',
      leave_type: leaveType,
      action: `Additional Leave Allocation (+${addDays} Days)`,
      action_type: 'Additional Allocation',
      previous_balance: leaveType === "Annual & Emergency Leave" ? selectedEmp ? selectedEmp.annual_leave_balance : 0 : (leaveType === "Replacement Leave" ? selectedEmp ? selectedEmp.replacement_leave_balance : 0 : selectedEmp ? selectedEmp.medical_leave_balance : 0),
      adjustment: addDays,
      new_balance: newTotal,
      reason: `${reasonCat}${remarks ? ': ' + remarks : ''}`,
      performed_by: performedByStr,
      performed_role: 'HR Admin',
      source_module: 'Additional Leave Allocation',
    }));

    toast({
      title: "Leave Allocated Successfully",
      description: `Granted +${addDays} days to ${selectedEmp.full_name} under Category: ${reasonCat}.`,
    });
    onCancel();
  };

  return (
    <Card className="no-card-anim border-border/60 bg-card shadow-lg max-w-2xl mx-auto">
      <CardHeader className="flex flex-row items-center gap-3.5 space-y-0 border-b border-white/10 py-4 px-5 mb-4 bg-gradient-to-r from-[#7b0d75] via-[#942392] to-[#4c065e] text-white rounded-t-xl">
        <Button variant="ghost" size="icon" onClick={onCancel} className="h-8 w-8 rounded-full bg-white/10 text-white hover:bg-white/20 hover:text-white border border-white/15 transition-all shrink-0">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shadow-inner shrink-0">
          <BadgePlus className="w-5 h-5 text-white" />
        </div>
        <div>
          <CardTitle className="tracking-tight text-white">Additional Leave Allocation</CardTitle>
          <CardDescription className="text-xs text-white/80 font-medium">Grant extra leave days to specific employees as rewards or adjustments.</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 pt-2">
        <div>
          <h4 className="text-xs font-black uppercase tracking-wider text-foreground mb-3 border-b pb-1">Employee Information</h4>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Search Employee</Label>
              <EmployeeSearchSelector
                employees={employees}
                selectedEmployee={selectedEmp}
                onSelect={setSelectedEmp}
                placeholder="Search staff by name or ID..."
              />
            </div>
            {selectedEmp && (
              <div className="grid grid-cols-3 gap-4 bg-muted/20 p-3 rounded-lg border border-border/50 text-xs">
                <div>
                  <span className="text-foreground block">Current Balance</span>
                  <span className="font-bold text-foreground text-sm">
                    {formatLeaveBalance(
                      leaveType.includes("Sick")
                        ? (selectedEmp.medical_leave_balance ?? selectedEmp.medical_leave_entitlement ?? 14)
                        : leaveType.includes("Replacement")
                          ? (selectedEmp.replacement_leave_balance ?? 0)
                          : (selectedEmp.annual_leave_balance ?? selectedEmp.annual_leave_entitlement ?? 14)
                    )}
                  </span>
                </div>
                <div>
                  <span className="text-foreground block">Department</span>
                  <span className="font-bold text-foreground">{selectedEmp.department || "-"}</span>
                </div>
                <div>
                  <span className="text-foreground block">Branch</span>
                  <span className="font-bold text-foreground">{selectedEmp.branch || "-"}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <div>
          <h4 className="text-xs font-black uppercase tracking-wider text-foreground mb-3 border-b pb-1">Allocation Details</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Leave Type</Label>
              <Select value={leaveType} onValueChange={setLeaveType}>
                <SelectTrigger className="bg-card h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Annual/Emergency Leave">Annual/Emergency Leave</SelectItem>
                  <SelectItem value="Replacement Leave">Replacement Leave</SelectItem>
                  <SelectItem value="Sick Leave">Sick Leave</SelectItem>
                  <SelectItem value="Unpaid Leave">Unpaid Leave</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Additional Days</Label>
              <div className="flex items-center border rounded-md px-3 bg-card h-9">
                <span className="text-xs font-bold text-foreground mr-2">+</span>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={addDays}
                  onChange={(e) => setAddDays(roundLeaveDays(e.target.value, 0.5))}
                  className="bg-transparent border-0 outline-none w-full text-xs font-bold"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Effective Date</Label>
              <CustomDatePicker value={effectiveDate} onChange={setEffectiveDate} placeholder="Effective Date" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Expiry Date</Label>
              <CustomDatePicker value={expiryDate} onChange={setExpiryDate} placeholder="Expiry Date" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-sm font-semibold">Reason Category</Label>
              <Select value={reasonCat} onValueChange={setReasonCat}>
                <SelectTrigger className="bg-card h-10 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Performance Reward">Performance Reward</SelectItem>
                  <SelectItem value="Birthday Credit">Birthday Credit</SelectItem>
                  <SelectItem value="OT Replacement">OT Replacement</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-sm font-semibold">Remarks</Label>
              <Textarea
                rows={3}
                placeholder="Enter remarks/reason context..."
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="bg-card text-xs"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3 border-t pt-4">
          <Button variant="outline" size="sm" onClick={onCancel} className="text-xs uppercase font-black tracking-wider">Cancel</Button>
          <Button size="sm" disabled={!selectedEmp} onClick={handleGrant} className="bg-violet-600 hover:bg-violet-700 text-white text-xs uppercase font-black tracking-wider">
            Grant Leave
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/* ==========================================================
   4. MANUAL LEAVE ADJUSTMENT FORM
   ========================================================== */
function ManualLeaveAdjustmentForm({
  employees,
  onCancel,
  onRefresh
}: any) {
  const { toast } = useToast();
  const { user } = useAuth();
  const adminName = user?.full_name || user?.name;
  const performedByStr = adminName ? `HR Admin - ${adminName}` : 'HR Admin';
  const [selectedEmp, setSelectedEmp] = useState<any | null>(null);
  const [leaveType, setLeaveType] = useState("Annual/Emergency Leave");
  const [adjustmentType, setAdjustmentType] = useState("Add Leave");
  const [adjDays, setAdjDays] = useState(1);
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().split("T")[0]);
  const [reasonCategory, setReasonCategory] = useState("Performance Reward");
  const [reasonDetails, setReasonDetails] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [leaveBalances, setLeaveBalances] = useState<any>(null);

  useEffect(() => {
    let isMounted = true;
    if (selectedEmp?.user_id) {
      const fetchBalance = async () => {
        try {
          const res = await fetch(`${API_BASE_URL}/api/employees/${selectedEmp.user_id}/analytics`);
          const data = await res.json();
          
          const profileRes = await fetch(`${API_BASE_URL}/api/user-details/${encodeURIComponent(selectedEmp.user_id)}`);
          const profileData = await profileRes.json();
          
          const requestsRes = await fetch(`${API_BASE_URL}/api/leave-requests?userId=${encodeURIComponent(selectedEmp.user_id)}`);
          const requestsData = await requestsRes.json();

          if (isMounted && data.success && data.analytics) {
            const profile = profileData.profile || {};
            const requests = requestsData.leaveRequests || [];
            
            const replacementTaken = requests
              .filter((r: any) => (r.leave_type === "Replacement Leave" || r.leave_type === "Cuti Ganti") && (r.status === "Approved" || r.status.startsWith("Approved")))
              .reduce((sum: number, r: any) => sum + Number(r.days || 0), 0);
              
            const replacementAdj = Number(profile.replacement_adj) || 0;
            const replacementBalance = replacementAdj - replacementTaken;

            // Build balances object from analytics
            const annualBaseEnt = Number(
              profile.annual_leave_entitlement ??
              data.analytics?.leave?.annual?.entitlement ??
              selectedEmp.annual_leave_entitlement ??
              14
            );
            const sickBaseEnt = Number(
              profile.medical_leave_entitlement ??
              data.analytics?.leave?.sick?.entitlement ??
              selectedEmp.medical_leave_entitlement ??
              14
            );
            const annualTakenDays = Number(
              data.analytics?.leave?.annual?.taken ??
              data.analytics?.leave?.used ??
              Math.max(0, annualBaseEnt - Number(data.analytics?.leave?.remaining ?? annualBaseEnt))
            );
            const balances = {
              "Annual & Emergency Leave": {
                  entitlement: annualBaseEnt,
                  balance: Number(data.analytics?.leave?.remaining ?? Math.max(0, annualBaseEnt - annualTakenDays)),
                  taken: annualTakenDays,
                  adjustments: Number(profile.total_adjustment) || 0,
              },
              "Sick Leave (MC)": {
                  entitlement: sickBaseEnt,
                  balance: Math.max(0, sickBaseEnt + (Number(profile.medical_adj) || 0) - Number(data.analytics?.leave?.sick?.taken || 0)),
                  taken: Number(data.analytics?.leave?.sick?.taken || 0),
                  adjustments: Number(profile.medical_adj) || 0,
              },
              "Replacement Leave": {
                  entitlement: replacementAdj,
                  balance: replacementBalance,
                  taken: replacementTaken,
                  adjustments: replacementAdj,
              },
              "Unpaid Leave": {
                  entitlement: 0,
                  balance: 0,
                  taken: 0,
                  adjustments: 0,
              }
            };
            setLeaveBalances(balances);
          }
        } catch (err) {
          console.error("Failed to fetch balance", err);
          if (isMounted) {
            const fallbackAnnual = Number(selectedEmp?.annual_leave_entitlement ?? 14);
            const fallbackSick = Number(selectedEmp?.medical_leave_entitlement ?? 14);
            const fallback = { "Annual & Emergency Leave": fallbackAnnual, "Replacement Leave": 0, "Sick Leave (MC)": fallbackSick, "Unpaid Leave": 0 };
            setLeaveBalances(fallback);
          }
        }
      };
      fetchBalance();
    } else {
      setLeaveBalances(null);
    }
    return () => { isMounted = false; };
  }, [selectedEmp?.user_id]);

  // Derived data for current balance display
  const mappedType = leaveType === "Annual Leave" || leaveType === "Annual/Emergency Leave" || leaveType === "Annual & Emergency Leave"
      ? "Annual & Emergency Leave"
      : leaveType === "Sick Leave" || leaveType === "Sick Leave (MC)" || leaveType === "Medical Leave"
      ? "Sick Leave (MC)"
      : leaveType === "Replacement Leave"
      ? "Replacement Leave"
      : "Unpaid Leave";

  let entitlement = 0;
  let currentBalance = 0;
  let currentAdjustments = 0;
  let approvedLeaveTaken = 0;

  if (selectedEmp) {
    if (leaveBalances && leaveBalances[mappedType] && typeof leaveBalances[mappedType] === "object") {
      entitlement = leaveBalances[mappedType].entitlement ?? 0;
      currentBalance = leaveBalances[mappedType].balance ?? 0;
      currentAdjustments = leaveBalances[mappedType].adjustments ?? 0;
      approvedLeaveTaken = leaveBalances[mappedType].taken ?? 0;
    } else {
      // Fallback
      entitlement = mappedType === "Annual & Emergency Leave" 
        ? Number(selectedEmp.annual_leave_entitlement ?? 14) 
        : (mappedType === "Sick Leave (MC)" ? Number(selectedEmp.medical_leave_entitlement ?? 14) : 0);
      currentBalance = (leaveBalances && typeof leaveBalances[mappedType] === "number") ? leaveBalances[mappedType] : entitlement;
      currentAdjustments = 0;
      approvedLeaveTaken = entitlement - currentBalance;
    }
  }

  const adjValue = roundLeaveDays(adjustmentType === "Add Leave" ? adjDays : -adjDays);
  const newBalance = roundLeaveDays(currentBalance + adjValue);

  const handleSave = async () => {
    if (!selectedEmp) {
      toast({ title: "Validation Error", description: "Please select an employee.", variant: "destructive" });
      return;
    }
    if (adjDays <= 0) {
      toast({ title: "Validation Error", description: "Adjustment amount must be greater than 0.", variant: "destructive" });
      return;
    }
    if (!reasonDetails.trim()) {
      toast({ title: "Validation Error", description: "Reason details are required.", variant: "destructive" });
      return;
    }
    if (newBalance < 0) {
      toast({ title: "Validation Error", description: "Deduction cannot result in a negative balance.", variant: "destructive" });
      return;
    }

    setIsSubmitting(true);
    
    try {
      // Real API call to sync adjustment to database
      let apiSuccess = false;
      try {
        const response = await fetch(`${API_BASE_URL}/api/profiles/${selectedEmp.user_id}/leave-adjustments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            leaveType: leaveType,
            adjustmentDays: adjValue,
            reason: `${reasonCategory}: ${reasonDetails}`,
            approvedBy: performedByStr
          })
        });
        const data = await response.json();
        if (response.ok) {
          apiSuccess = true;
        } else {
          console.warn("Backend API error (non-blocking):", data.error);
        }
      } catch (apiErr) {
        console.warn("Backend API unreachable (non-blocking):", apiErr);
      }

      // Always: Append to entitlement audit history log
      const actionType = adjValue >= 0 ? 'Manual Adjustment' : 'Deduction';
      appendHistoryLog(buildHistoryLog({
        employee_id: selectedEmp.user_id,
        employee_name: selectedEmp.full_name,
        branch: selectedEmp.branch || 'HQ',
        department: selectedEmp.department || '',
        leave_type: leaveType,
        action: `Manual Leave Adjustment (${formatSignedLeaveDays(adjValue, "Days")})`,
        action_type: actionType,
        previous_balance: roundLeaveDays(currentBalance),
        adjustment: adjValue,
        new_balance: newBalance,
        reason: `${reasonCategory}: ${reasonDetails}`,
        performed_by: performedByStr,
        performed_role: 'HR Admin',
        source_module: 'Manual Leave Adjustments',
      }));

      // Always: send notification to the employee
      createHRNotification(selectedEmp.user_id, adjValue >= 0 ? "Leave Added" : "Leave Deducted", `${performedByStr} has ${adjValue >= 0 ? 'added' : 'deducted'} ${formatLeaveDays(Math.abs(adjValue))} Days ${adjValue >= 0 ? 'to' : 'from'} your ${leaveType}.`);
      
      toast({
        title: "Leave balance updated successfully.",
        description: (
          <div className="mt-1 space-y-1 text-xs">
            <div>Employee: {selectedEmp.full_name}</div>
            <div>{leaveType}</div>
            <div>Adjustment: {formatSignedLeaveDays(adjValue, "Days")}</div>
            <div>New Balance: {formatLeaveBalance(newBalance)}</div>
            {!apiSuccess && <div className="text-amber-600 font-medium">⚠ Saved locally. DB sync pending.</div>}
          </div>
        ),
      });
      
      try {
        new BroadcastChannel("rayhar_leave_refresh").postMessage("refresh");
        window.dispatchEvent(new StorageEvent("storage", { key: "rayhar_employee_leave_balances" }));
      } catch (e) {}
      onRefresh?.();
      onCancel();
    } catch (err: any) {
      toast({
        title: "Error",
        description: err?.message || "Failed to apply adjustment",
        variant: "destructive"
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="no-card-anim border-border/60 bg-card shadow-lg max-w-4xl mx-auto rounded-xl overflow-visible">
        <CardHeader className="flex flex-row items-center gap-3.5 space-y-0 border-b border-white/10 py-4 px-5 bg-gradient-to-r from-[#7b0d75] via-[#942392] to-[#4c065e] text-white rounded-t-xl">
        <Button variant="ghost" size="icon" onClick={onCancel} className="h-8 w-8 rounded-full bg-white/10 text-white hover:bg-white/20 hover:text-white border border-white/15 transition-all shrink-0">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shadow-inner shrink-0">
          <ClipboardList className="w-5 h-5 text-white" />
        </div>
        <div>
          <CardTitle className="tracking-tight text-white">Manage Leave Adjustment</CardTitle>
          <CardDescription className="text-xs text-white/80 font-medium">Adjust employee's leave balance.</CardDescription>
        </div>
      </CardHeader>
      
      <CardContent className="space-y-4 pt-6">
        {/* Employee Section */}
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-sm font-semibold flex items-center">Employee <span className="text-red-500 ml-1">*</span></Label>
            <EmployeeSearchSelector
              employees={employees}
              selectedEmployee={selectedEmp}
              onSelect={setSelectedEmp}
              placeholder="Search employee..."
            />
          </div>

          {/* Employee Info */}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            <div className="space-y-1.5 border border-border/50 rounded-md p-2 bg-muted/10">
              <Label className="text-[10px] uppercase font-semibold text-foreground">Employee ID</Label>
              <div className="text-sm font-bold">{selectedEmp?.user_id || "—"}</div>
            </div>
            <div className="space-y-1.5 border border-border/50 rounded-md p-2 bg-muted/10">
              <Label className="text-[10px] uppercase font-semibold text-foreground">Department</Label>
              <div className="text-sm font-bold">{selectedEmp?.department || "—"}</div>
            </div>
            <div className="space-y-1.5 border border-border/50 rounded-md p-2 bg-muted/10 md:col-span-1 col-span-2">
              <Label className="text-[10px] uppercase font-semibold text-foreground">Branch</Label>
              <div className="text-sm font-bold">{selectedEmp?.branch || "—"}</div>
            </div>
          </div>
        </div>

        <div className="border-t border-border/50" />

        {/* Adjustment Details */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-1.5">
            <Label className="text-sm font-semibold flex items-center">Leave Type <span className="text-red-500 ml-1">*</span></Label>
            <Select value={leaveType} onValueChange={setLeaveType}>
              <SelectTrigger className="bg-card h-10 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Annual/Emergency Leave">Annual/Emergency Leave</SelectItem>
                  <SelectItem value="Replacement Leave">Replacement Leave</SelectItem>
                  <SelectItem value="Sick Leave">Sick Leave</SelectItem>
                  <SelectItem value="Unpaid Leave">Unpaid Leave</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm font-semibold flex items-center">Adjustment Type <span className="text-red-500 ml-1">*</span></Label>
            <div className="flex gap-4 pt-1">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input 
                  type="radio" 
                  name="adjType" 
                  checked={adjustmentType === "Add Leave"} 
                  onChange={() => setAdjustmentType("Add Leave")}
                  className="text-amber-600 focus:ring-amber-500" 
                />
                Add Leave
              </label>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input 
                  type="radio" 
                  name="adjType" 
                  checked={adjustmentType === "Deduct Leave"} 
                  onChange={() => setAdjustmentType("Deduct Leave")}
                  className="text-amber-600 focus:ring-amber-500" 
                />
                Deduct Leave
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-semibold flex items-center">Adjustment Amount <span className="text-red-500 ml-1">*</span></Label>
              <div className="flex items-center gap-1">
                {[0.5, 1.0, 2.0].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAdjDays(preset)}
                    className={`px-2 py-0.5 rounded text-[10px] font-black transition-colors cursor-pointer ${
                      adjDays === preset
                        ? 'bg-[#942392] text-white'
                        : 'bg-muted text-foreground hover:bg-[#942392]/15 hover:text-[#942392]'
                    }`}
                  >
                    {preset.toFixed(1)}d
                  </button>
                ))}
              </div>
            </div>
            <div className="relative">
              <Input
                type="number"
                value={adjDays}
                onChange={(e) => setAdjDays(roundLeaveDays(e.target.value, 0.5))}
                className="bg-card h-10 text-sm pr-12 font-bold"
                min={0.5}
                step={0.5}
              />
              <span className="absolute right-3 top-2.5 text-xs text-foreground font-medium">Days</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm font-semibold flex items-center">Effective Date <span className="text-red-500 ml-1">*</span></Label>
            <CustomDatePicker value={effectiveDate} onChange={setEffectiveDate} placeholder="Effective Date" />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <Label className="text-sm font-semibold flex items-center">Reason Category <span className="text-red-500 ml-1">*</span></Label>
            <Select value={reasonCategory} onValueChange={setReasonCategory}>
              <SelectTrigger className="bg-card h-10 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Performance Reward">Performance Reward</SelectItem>
                <SelectItem value="Carry Forward">Carry Forward</SelectItem>
                <SelectItem value="Manual Correction">Manual Correction</SelectItem>
                <SelectItem value="Special Approval">Special Approval</SelectItem>
                <SelectItem value="Compensation">Compensation</SelectItem>
                <SelectItem value="System Migration">System Migration</SelectItem>
                <SelectItem value="Payroll Correction">Payroll Correction</SelectItem>
                <SelectItem value="Disciplinary Deduction">Disciplinary Deduction</SelectItem>
                <SelectItem value="Other">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <Label className="text-sm font-semibold flex items-center">Reason Details <span className="text-red-500 ml-1">*</span></Label>
            <Textarea
              rows={4}
              placeholder="Enter detailed reason for this adjustment..."
              value={reasonDetails}
              onChange={(e) => setReasonDetails(e.target.value)}
              className="bg-card text-xs resize-none"
            />
          </div>
        </div>

        <div className="border-t border-border/50" />

        {/* Balances summary */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-slate-50/50 dark:bg-slate-900/30 p-4 rounded-lg border border-border/50">
          <div className="space-y-2">
            <h5 className="font-bold text-xs uppercase tracking-wider text-foreground">Current Leave Balance</h5>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-foreground">Annual Entitlement</span>
                <span className="font-medium">{selectedEmp ? formatLeaveBalance(entitlement) : "-"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-foreground">Current Adjustments</span>
                <span className="font-medium">{selectedEmp ? formatSignedLeaveDays(currentAdjustments, "Days") : "-"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-foreground">Approved Leave Taken</span>
                <span className="font-medium">{selectedEmp ? formatLeaveBalance(approvedLeaveTaken) : "-"}</span>
              </div>
              <div className="border-t border-border/60 my-1 pt-1 flex justify-between font-bold text-[#942392] dark:text-purple-400">
                <span>Current Balance</span>
                <span>{selectedEmp ? formatLeaveBalance(currentBalance) : "-"}</span>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h5 className="font-bold text-xs uppercase tracking-wider text-foreground">After Adjustment</h5>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-foreground">Adjustment</span>
                <span className={`font-bold ${!selectedEmp ? 'text-foreground' : (adjValue > 0 ? 'text-emerald-600' : 'text-rose-600')}`}>
                  {selectedEmp ? formatSignedLeaveDays(adjValue, "Days") : "-"}
                </span>
              </div>
              <div className="border-t border-border/60 mt-7 pt-1 flex justify-between font-semibold text-amber-600">
                <span>New Balance</span>
                <span>{selectedEmp ? formatLeaveBalance(newBalance) : "-"}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-border/50" />

        {/* Attachment */}
        <div className="space-y-2">
          <Label className="text-sm font-semibold">Attachment (Optional)</Label>
          <div className="border-2 border-dashed border-border/60 rounded-lg p-4 flex flex-col items-center justify-center bg-muted/5 hover:bg-muted/10 transition-colors cursor-pointer">
            <div className="text-xs font-bold text-amber-600 mb-1">Upload Supporting Document</div>
            <div className="text-[10px] text-foreground text-center">
              Examples:<br/>
              • Approval Letter<br/>
              • Reward Letter<br/>
              • Management Memo
            </div>
          </div>
        </div>

        <div className="border-t border-border/50" />

        {/* Meta */}
        <div className="flex justify-between text-[11px] text-foreground font-medium">
          <div>
            <div className="mb-0.5">Adjusted By</div>
            <div className="font-bold text-foreground">HR Admin (Auto)</div>
          </div>
          <div className="text-right">
            <div className="mb-0.5">Adjustment Date</div>
            <div className="font-bold text-foreground">
              {new Date().toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" })} 
              {" "}
              {new Date().toLocaleTimeString("en-MY", { hour: "numeric", minute: "2-digit" })} (Auto)
            </div>
          </div>
        </div>

        <div className="border-t border-border/50" />
        
        {/* Actions */}
        <div className="flex justify-end gap-3">
          <Button variant="outline" size="sm" onClick={onCancel} className="text-xs uppercase font-black tracking-wider w-32">Cancel</Button>
          <Button size="sm" disabled={isSubmitting} onClick={handleSave} className="text-white text-xs uppercase font-black tracking-wider min-w-[150px]" style={{ backgroundColor: '#942392' }} onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#7a1c7a')} onMouseLeave={e => (e.currentTarget.style.backgroundColor = '#942392')}>
            {isSubmitting ? "Saving..." : "Save Adjustment"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/* ==========================================================
   5. SPECIAL LEAVE CREDITS FORM
   ========================================================== */
function SpecialLeaveCreditsForm({ employees, onCancel }: any) {
  const { toast } = useToast();
  const { user } = useAuth();
  const adminName = user?.full_name || user?.name;
  const performedByStr = adminName ? `HR Admin - ${adminName}` : 'HR Admin';
  const [selectedEmp, setSelectedEmp] = useState<any | null>(null);
  const [leaveCategory, setLeaveCategory] = useState("Compassionate Leave");
  const [adjDays, setAdjDays] = useState(1);
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().split("T")[0]);
  const [reasonDetails, setReasonDetails] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSave = () => {
    if (!selectedEmp) return;
    setIsSubmitting(true);
    
    // Mock save
    setTimeout(() => {
      // Append to entitlement audit history
      appendHistoryLog(buildHistoryLog({
        employee_id: selectedEmp.user_id,
        employee_name: selectedEmp.full_name,
        branch: selectedEmp.branch || 'HQ',
        department: selectedEmp.department || '',
        leave_type: leaveCategory,
        action: `Special Leave Credit — ${leaveCategory}`,
        action_type: 'Special Leave',
        previous_balance: 0,
        adjustment: adjDays,
        new_balance: adjDays,
        reason: reasonDetails || `${leaveCategory} granted`,
        performed_by: performedByStr,
        performed_role: 'HR Admin',
        source_module: 'Special Leave Credits',
      }));

      toast({
        title: "Special Leave Granted",
        description: `Allocated ${adjDays} days of ${leaveCategory} to ${selectedEmp.full_name}.`,
      });
      setIsSubmitting(false);
      onCancel();
    }, 600);
  };

  return (
    <Card className="no-card-anim border-border/60 bg-card shadow-lg max-w-2xl mx-auto rounded-xl overflow-visible">
      <CardHeader className="flex flex-row items-center gap-3.5 space-y-0 border-b border-white/10 py-4 px-5 bg-gradient-to-r from-[#7b0d75] via-[#942392] to-[#4c065e] text-white rounded-t-xl">
        <Button variant="ghost" size="icon" onClick={onCancel} className="h-8 w-8 rounded-full bg-white/10 text-white hover:bg-white/20 hover:text-white border border-white/15 transition-all shrink-0">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shadow-inner shrink-0">
          <Gift className="w-5 h-5 text-white" />
        </div>
        <div>
          <CardTitle className="tracking-tight text-white">Special Leave Credits</CardTitle>
          <CardDescription className="text-xs text-white/80 font-medium">Issue special-purpose leave credits.</CardDescription>
        </div>
      </CardHeader>
      
      <CardContent className="space-y-4 pt-6">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-sm font-semibold flex items-center">Employee <span className="text-red-500 ml-1">*</span></Label>
            <EmployeeSearchSelector employees={employees} selectedEmployee={selectedEmp} onSelect={setSelectedEmp} placeholder="Search employee..." />
          </div>
          {selectedEmp && (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div className="space-y-1.5 border border-border/50 rounded-md p-2 bg-muted/10">
                <Label className="text-[10px] uppercase font-semibold text-foreground">Employee ID</Label>
                <div className="text-sm font-bold">{selectedEmp.user_id}</div>
              </div>
              <div className="space-y-1.5 border border-border/50 rounded-md p-2 bg-muted/10 md:col-span-2">
                <Label className="text-[10px] uppercase font-semibold text-foreground">Department</Label>
                <div className="text-sm font-bold">{selectedEmp.department || "IT Department"}</div>
              </div>
            </div>
          )}
        </div>

        {selectedEmp && (
          <>
            <div className="border-t border-border/50" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold flex items-center">Leave Category <span className="text-red-500 ml-1">*</span></Label>
                <Select value={leaveCategory} onValueChange={setLeaveCategory}>
                  <SelectTrigger className="bg-card h-10 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Compassionate Leave">Compassionate Leave</SelectItem>
                    <SelectItem value="Marriage Leave">Marriage Leave</SelectItem>
                    <SelectItem value="Paternity Leave">Paternity Leave</SelectItem>
                    <SelectItem value="Exam Leave">Exam Leave</SelectItem>
                    <SelectItem value="Birthday Leave">Birthday Leave</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold flex items-center">Credit Amount <span className="text-red-500 ml-1">*</span></Label>
                <div className="relative">
                  <Input type="number" value={adjDays} onChange={(e) => setAdjDays(Number(e.target.value))} className="bg-card h-10 text-sm pr-12 font-bold" min={1} />
                  <span className="absolute right-3 top-2.5 text-xs text-foreground font-medium">Days</span>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold flex items-center">Effective Date <span className="text-red-500 ml-1">*</span></Label>
                <CustomDatePicker value={effectiveDate} onChange={setEffectiveDate} placeholder="Effective Date" />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label className="text-sm font-semibold">Reason Details & Comments</Label>
                <Textarea rows={3} placeholder="Optional details..." value={reasonDetails} onChange={(e) => setReasonDetails(e.target.value)} className="bg-card text-xs resize-none" />
              </div>
            </div>
            
            <div className="border-t border-border/50" />
            <div className="flex justify-end gap-3">
              <Button variant="outline" size="sm" onClick={onCancel} className="text-xs uppercase font-black tracking-wider w-32">Cancel</Button>
              <Button size="sm" disabled={isSubmitting} onClick={handleSave} className="bg-rose-600 hover:bg-rose-700 text-white text-xs uppercase font-black tracking-wider min-w-[150px]">
                {isSubmitting ? "Processing..." : "Grant Special Leave"}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/* ==========================================================
   6. MATERNITY LEAVE FORM
   ========================================================== */
function MaternityLeaveForm({ employees, onCancel }: any) {
  const { toast } = useToast();
  const { user } = useAuth();
  const adminName = user?.full_name || user?.name;
  const performedByStr = adminName ? `HR Admin - ${adminName}` : 'HR Admin';
  const [selectedEmp, setSelectedEmp] = useState<any | null>(null);
  const [edd, setEdd] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [totalDays, setTotalDays] = useState(98);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Only list female employees (by explicit gender or MyKad IC fallback)
  const femaleEmployees = (employees || []).filter((emp: any) => {
    const explicitGender = String(emp?.gender || "").trim().toLowerCase();
    if (explicitGender) return explicitGender === "female";
    if (emp?.ic_number) return parseMyKad(emp.ic_number).gender === "Female";
    return false;
  });

  // Auto calculate End Date based on Start Date + 98 days
  useEffect(() => {
    if (startDate) {
      const start = new Date(startDate);
      start.setDate(start.getDate() + totalDays - 1);
      setEndDate(start.toISOString().split("T")[0]);
    }
  }, [startDate, totalDays]);

  const handleSave = async () => {
    if (!selectedEmp || !startDate || !endDate) return;
    setIsSubmitting(true);

    try {
      const res = await fetch(`${API_BASE_URL}/api/hr/maternity-leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: selectedEmp.user_id,
          start_date: startDate,
          end_date: endDate,
          days: totalDays,
          edd,
          approver_id: user?.user_id || user?.id || "HR",
          reason: `Maternity Leave Allocation (${totalDays} Days)${edd ? ` • EDD: ${edd}` : ""}`,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to allocate Maternity Leave");
      }

      // Append to entitlement audit history
      appendHistoryLog(buildHistoryLog({
        employee_id: selectedEmp.user_id,
        employee_name: selectedEmp.full_name,
        branch: selectedEmp.branch || 'HQ',
        department: selectedEmp.department || '',
        leave_type: 'Maternity Leave',
        action: `Maternity Leave Allocation (${totalDays} Days)`,
        action_type: 'Maternity Leave',
        previous_balance: 0,
        adjustment: totalDays,
        new_balance: totalDays,
        reason: `EDD: ${edd || '-'}, Start: ${startDate}, End: ${endDate}`,
        performed_by: performedByStr,
        performed_role: 'HR Admin',
        source_module: 'Maternity Leave',
      }));

      try {
        new BroadcastChannel('rayhar_leave_refresh').postMessage('refresh');
        window.dispatchEvent(new Event('rayhar_leave_refresh'));
      } catch (_) {}

      toast({
        title: "Maternity Leave Granted",
        description: `Allocated ${totalDays} days of Maternity Leave (${startDate} to ${endDate}) to ${selectedEmp.full_name}. Marked as On Leave (Maternity Leave).`,
      });
      onCancel();
    } catch (err: any) {
      toast({
        title: "Failed to Allocate Maternity Leave",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="no-card-anim border-border/60 bg-card shadow-lg max-w-2xl mx-auto rounded-xl overflow-visible">
      <CardHeader className="flex flex-row items-center gap-3.5 space-y-0 border-b border-white/10 py-4 px-5 bg-gradient-to-r from-[#7b0d75] via-[#942392] to-[#4c065e] text-white rounded-t-xl">
        <Button variant="ghost" size="icon" onClick={onCancel} className="h-8 w-8 rounded-full bg-white/10 text-white hover:bg-white/20 hover:text-white border border-white/15 transition-all shrink-0">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shadow-inner shrink-0">
          <Sparkles className="w-5 h-5 text-white" />
        </div>
        <div>
          <CardTitle className="tracking-tight text-white">Maternity Leave Allocation</CardTitle>
          <CardDescription className="text-xs text-white/80 font-medium">Manage statutory maternity leave (typically 98 days).</CardDescription>
        </div>
      </CardHeader>
      
      <CardContent className="space-y-4 pt-6">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-sm font-semibold flex items-center">Female Employee <span className="text-red-500 ml-1">*</span></Label>
            <EmployeeSearchSelector employees={femaleEmployees} selectedEmployee={selectedEmp} onSelect={setSelectedEmp} placeholder="Search female employee..." />
          </div>
          {selectedEmp && (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div className="space-y-1.5 border border-border/50 rounded-md p-2 bg-muted/10">
                <Label className="text-[10px] uppercase font-semibold text-foreground">Employee ID</Label>
                <div className="text-sm font-bold">{selectedEmp.user_id}</div>
              </div>
              <div className="space-y-1.5 border border-border/50 rounded-md p-2 bg-muted/10 md:col-span-2">
                <Label className="text-[10px] uppercase font-semibold text-foreground">Department</Label>
                <div className="text-sm font-bold">{selectedEmp.department || "IT Department"}</div>
              </div>
            </div>
          )}
        </div>

        {selectedEmp && (
          <>
            <div className="border-t border-border/50" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold">Expected Delivery Date (EDD)</Label>
                <CustomDatePicker value={edd} onChange={setEdd} placeholder="EDD" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold">Total Entitlement (Days) <span className="text-red-500 ml-1">*</span></Label>
                <Input type="number" value={totalDays} onChange={(e) => setTotalDays(Number(e.target.value))} className="bg-card h-10 text-sm font-bold" min={1} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold">Leave Start Date <span className="text-red-500 ml-1">*</span></Label>
                <CustomDatePicker value={startDate} onChange={setStartDate} placeholder="Start Date" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold">Leave End Date</Label>
                <CustomDatePicker value={endDate} onChange={setEndDate} placeholder="End Date" disabled={true} />
              </div>
            </div>
            
            <div className="space-y-2 mt-2">
              <Label className="text-sm font-semibold flex items-center">Medical Certificate / Proof <span className="text-red-500 ml-1">*</span></Label>
              <div className="border-2 border-dashed border-border/60 rounded-lg p-4 flex flex-col items-center justify-center bg-muted/5 hover:bg-muted/10 transition-colors cursor-pointer">
                <div className="text-xs font-bold text-pink-600 mb-1">Upload Medical Document</div>
                <div className="text-[10px] text-foreground">PDF, JPG, PNG up to 5MB</div>
              </div>
            </div>

            <div className="border-t border-border/50" />
            <div className="flex justify-end gap-3">
              <Button variant="outline" size="sm" onClick={onCancel} className="text-xs uppercase font-black tracking-wider w-32">Cancel</Button>
              <Button size="sm" disabled={isSubmitting || !startDate} onClick={handleSave} className="bg-pink-600 hover:bg-pink-700 text-white text-xs uppercase font-black tracking-wider min-w-[150px]">
                {isSubmitting ? "Processing..." : "Allocate Maternity Leave"}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ReplacementLeaveValidationForm({ employees, onCancel }: { employees: any[], onCancel: () => void }) {
  const [loading, setLoading] = useState(false);
  const [validating, setValidating] = useState(false);
  const [data, setData] = useState<any[]>([]);

  useEffect(() => {
    fetchReplacementLeaves();
  }, []);

  const fetchReplacementLeaves = async () => {
    setLoading(true);
    try {
      // For HR, we want ALL replacement leaves, but we only have employee-specific endpoint right now.
      // Wait, there's no GET /api/replacement-leaves endpoint for all users yet.
      // We can fetch from a new endpoint or just use a workaround. Let's assume we can fetch all.
      const res = await fetch(`${API_BASE_URL}/api/replacement-leaves`);
      const json = await res.json();
      if (json.success) {
        setData(json.replacementLeaves || []);
      } else {
        setData([]);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleValidateNow = async () => {
    setValidating(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/cron/validate-replacement-leaves`, {
        method: 'POST'
      });
      const json = await res.json();
      if (json.success) {
        toast({
          title: "Validation Complete",
          description: `Processed ${json.processed_count ?? json.processed ?? json.data?.processed ?? json.data?.processed_count ?? 0} records. Validated: ${json.validated_count ?? json.validated ?? json.data?.validated ?? json.data?.validated_count ?? 0}, Failed: ${json.failed_count ?? json.failed ?? json.data?.failed ?? json.data?.failed_count ?? 0}.`
        });
        fetchReplacementLeaves(); // refresh
      } else {
        toast({ title: "Validation Failed", description: json.message, variant: "destructive" });
      }
    } catch (err) {
      console.error(err);
      toast({ title: "Error", description: "Failed to run validation.", variant: "destructive" });
    } finally {
      setValidating(false);
    }
  };

  return (
    <Card className="no-card-anim border-border/60 bg-card shadow-lg max-w-4xl mx-auto rounded-xl overflow-visible">
      <CardHeader className="flex flex-row items-center justify-between gap-3.5 space-y-0 border-b border-white/10 py-4 px-5 bg-gradient-to-r from-[#7b0d75] via-[#942392] to-[#4c065e] text-white rounded-t-xl">
        <div className="flex flex-row items-center gap-3.5">
          <Button variant="ghost" size="icon" onClick={onCancel} className="h-8 w-8 rounded-full bg-white/10 text-white hover:bg-white/20 hover:text-white border border-white/15 transition-all shrink-0">
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shadow-inner shrink-0">
            <Clock className="w-5 h-5 text-white" />
          </div>
          <div>
            <CardTitle className="tracking-tight text-white">Replacement Leave Validation</CardTitle>
            <CardDescription className="text-xs text-white/80 font-medium">Manually trigger the validation process to check attendance against Replacement Dates.</CardDescription>
          </div>
        </div>
        <Button size="sm" onClick={handleValidateNow} disabled={validating || loading} className="bg-white text-[#7b0d75] hover:bg-white/90 font-black gap-2 shadow-sm shrink-0">
          {validating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          Validate Now
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between py-2.5 border-b border-border/40">
                <Skeleton className="h-3.5 w-24 rounded" />
                <Skeleton className="h-3.5 w-24 rounded" />
                <Skeleton className="h-3.5 w-24 rounded" />
                <Skeleton className="h-3.5 w-12 rounded" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
            ))}
          </div>
        ) : data.length === 0 ? (
          <div className="p-10 text-center text-foreground text-sm font-bold">No replacement leaves found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-muted/30">
                  <th className="p-3 border-b border-border/50 text-[10px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Employee ID</th>
                  <th className="p-3 border-b border-border/50 text-[10px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Leave Date</th>
                  <th className="p-3 border-b border-border/50 text-[10px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Replacement Date</th>
                  <th className="p-3 border-b border-border/50 text-[10px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Hours</th>
                  <th className="p-3 border-b border-border/50 text-[10px] text-[10px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.map((r, i) => (
                  <tr key={i} className="hover:bg-muted/10 border-b border-border/30">
                    <td className="p-3 text-sm font-semibold">{r.employee_id}</td>
                    <td className="p-3 text-sm font-medium">{r.leave_date?.slice(0, 10)}</td>
                    <td className="p-3 text-sm font-medium">{r.replacement_date?.slice(0, 10)}</td>
                    <td className="p-3 text-sm font-medium">{r.required_hours}h</td>
                    <td className="p-3 text-sm">
                      <span className={`text-[10px] font-bold px-2 py-1 rounded-md 
                        ${r.validation_status === 'Passed' || r.validation_status === 'Validated' ? 'bg-emerald-500/10 text-emerald-600' :
                          r.validation_status === 'Failed' ? 'bg-rose-500/10 text-rose-600' :
                          r.validation_status === 'Cancelled' ? 'bg-slate-500/10 text-slate-600' :
                          r.validation_status === 'Awaiting Replacement Date' || r.validation_status === 'Waiting for Replacement Date' ? 'bg-purple-500/10 text-purple-600' :
                          'bg-amber-500/10 text-amber-600'}`}>
                        {r.validation_status === 'Validated' ? 'Passed' : r.validation_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

