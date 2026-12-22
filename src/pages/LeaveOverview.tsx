import { useEffect, useMemo, useState } from "react";
import { ApprovalStatusTracker } from "@/components/leave/ApprovalStatusTracker";
import { TablePagination } from "@/components/leave/ApprovalHistoryTimeline";
import { useNavigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import PageActions from "@/components/layout/PageActions";
import { YearPopover } from "@/components/shared/YearPopover";
import { Check, X, CheckCircle2, Clock3, FileText, Plus, XCircle, Calendar } from "lucide-react";
import { useRole } from "@/contexts/RoleContext";
import { API_BASE_URL } from "../config/api";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import {
  getLeaveFormFileName,
  getLeaveRequests,
  getUsedLeaveDays,
  leaveTypeLabels,
  type LeaveRequest,
  type LeaveType,
  
} from "@/lib/leaveStorage";
import {
  formatLeaveDays,
  formatLatestApplicationDate,
  getCompactSessionBadge,
  getLatestApplicationBySubmission,
  getLeaveSubmissionDateValue,
  isExpiredPendingLeave,
  resolveEffectiveLeaveStatus,
  ensureAutoRejectApprovalHistory,
} from "@/utils/leaveFormat";

const leaveTypes: Array<{ type: LeaveType; total?: number }> = [
  { type: "Annual/Emergency Leave", total: 14 },
  { type: "Replacement Leave" },
  { type: "Unpaid Leave" },
  { type: "Sick Leave" },
];

const statusVariant = (status: string) => {
  switch (status) {
    case "Approved": return "default";
    case "Rejected": return "destructive";
    default: return "secondary";
  }
};

const getDisplayStatus = (status: string, branch?: string, companyName?: string) => {
  const isRayRent = 
    (branch && branch.toUpperCase() === "RAYRENT") || 
    (companyName && companyName.toLowerCase().includes("rayrent"));

  const isRayharVacation = 
    (branch && branch.toUpperCase().includes("RV")) || 
    (companyName && companyName.toLowerCase().includes("vacation"));

  if (isRayRent && (status === "Pending MD" || status === "Pending Managing Director")) {
    return "Awaiting Branch Leader Approval";
  }

  if (isRayharVacation && (
    status === "Pending Travel Consultant" || 
    status === "Pending Travel Consultant Approval" || 
    status === "Pending MD" || 
    status === "Pending Managing Director" || 
    status === "Pending HOD"
  )) {
    return "Awaiting Administrative Assistant Approval";
  }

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

const approvalProgress = (status: string, approverRole?: string) => {
  const role = String(approverRole || "").toLowerCase();
  let step = 0;
  if (role.includes("branch") || role.includes("hod")) step = 1;
  else if (role.includes("operation") || role.includes("finance")) step = 2;
  else if (role.includes("md") || role.includes("managing")) step = 3;
  
  if (status === "Approved") return 100;
  if (status === "Rejected") {
    if (step === 1) return 33;
    if (step === 2) return 66;
    if (step === 3) return 100;
    return 33; // Fallback
  }
  
  // Pending
  if (step === 1) return 33;
  if (step === 2) return 66;
  if (step === 3) return 100;
  return 33; // Fallback
};

const approvalStatusIcon = (status: string) => {
  switch (status) {
    case "Approved": return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
    case "Rejected": return <XCircle className="h-4 w-4 text-red-600" />;
    default: return <Clock3 className="h-4 w-4 text-amber-600" />;
  }
};

const formatDate = (value: string) => value ? value.slice(0, 10) : "";
const YEARS = ["2027", "2026", "2025", "2024"];

export default function LeaveOverview() {
  const navigate = useNavigate();
  const { userId, userName } = useRole();
  const { activeCompany } = useCompany();
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [selectedYear, setSelectedYear] = useState<string>(new Date().getFullYear().toString());
  const [leaveTypeFilter, setLeaveTypeFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [refreshKey, setRefreshKey] = useState(0);
  const [recentPage, setRecentPage] = useState(1);
  const [recentLimit, setRecentLimit] = useState(10);
  const [approvalPage, setApprovalPage] = useState(1);
  const [approvalLimit, setApprovalLimit] = useState(5);
  const [rlStats, setRlStats] = useState<{ available: number; earned: number; used: number; latestEarned: string | null }>({
    available: 0,
    earned: 0,
    used: 0,
    latestEarned: null,
  });

  useEffect(() => {
    setRecentPage(1);
    setApprovalPage(1);
  }, [selectedYear, leaveTypeFilter, statusFilter]);

  useEffect(() => {
    if (!userId) return;
    fetch(`${API_BASE_URL}/api/replacement-leave-stats?user_id=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.success && data.stats) {
          setRlStats({
            available: Number(data.stats.available) || 0,
            earned: Number(data.stats.earned) || 0,
            used: Number(data.stats.used) || 0,
            latestEarned: data.stats.latestEarned || null,
          });
        } else if (data.success) {
          setRlStats({
            available: Number(data.available_credits || data.available) || 0,
            earned: Number(data.total_earned || data.earned) || 0,
            used: Number(data.total_used || data.used) || 0,
            latestEarned: data.latest_earned || data.latestEarned || null,
          });
        }
      })
      .catch(console.error);
  }, [userId, refreshKey, activeCompany?.id]);

  const filteredLeaveRequests = useMemo(() => {
    return leaveRequests.filter(req => {
      if (!req.from) return false;
      return req.from.startsWith(selectedYear);
    });
  }, [leaveRequests, selectedYear]);

  const tableLeaveRequests = useMemo(() => {
    return filteredLeaveRequests.filter((req) => {
      // Leave Type Filter
      if (leaveTypeFilter !== "all") {
        const typeLabel = leaveTypeLabels[req.type] || "";
        if (leaveTypeFilter === "Annual/Emergency Leave" && typeLabel !== "ANNUAL/EMERGENCY LEAVE") {
          return false;
        }
        if (leaveTypeFilter === "Sick Leave" && typeLabel !== "SICK LEAVE") {
          return false;
        }
        if (leaveTypeFilter === "Replacement Leave" && typeLabel !== "REPLACEMENT LEAVE") {
          return false;
        }
        if (leaveTypeFilter === "Unpaid Leave" && typeLabel !== "UNPAID LEAVE") {
          return false;
        }
      }

      // Status Filter
      if (statusFilter !== "all") {
        if (statusFilter === "Approved" && req.status !== "Approved") {
          return false;
        }
        if (statusFilter === "Rejected" && req.status !== "Rejected") {
          return false;
        }
        if (statusFilter === "Pending" && (req.status === "Approved" || req.status === "Rejected")) {
          return false;
        }
      }

      return true;
    });
  }, [filteredLeaveRequests, leaveTypeFilter, statusFilter]);

  const paginatedLeaveRequests = useMemo(() => {
    const start = (recentPage - 1) * recentLimit;
    return tableLeaveRequests.slice(start, start + recentLimit);
  }, [tableLeaveRequests, recentPage, recentLimit]);

  const paginatedApprovalRequests = useMemo(() => {
    const start = (approvalPage - 1) * approvalLimit;
    return filteredLeaveRequests.slice(start, start + approvalLimit);
  }, [filteredLeaveRequests, approvalPage, approvalLimit]);

  useEffect(() => {
    const fetchLeaveRequests = async () => {
      if (!userId) {
        setLeaveRequests(getLeaveRequests());
        return;
      }

      try {
        const response = await fetch(`${API_BASE_URL}/api/leave-requests?userId=${encodeURIComponent(userId)}&company_id=${activeCompany?.id || 1}`);
        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(data.error || "Unable to load leave requests");
        }

        const formattedRequests = data.leaveRequests.map((request: any) => {
          const type = request.leave_type as LeaveType;
          const appliedAt = request.created_at || request.submitted_date || request.applied_at || "";
          const reqBranch = request.branch || "HQ";
          const reqCompany = request.company_name || (reqBranch.toUpperCase() === "RAYRENT" ? "RayRent" : "Rayhar Travels");

          const hasDynamicSteps = Array.isArray(request.workflow_steps) && request.workflow_steps.length > 0;
          let reqStatus = request.status;
          if (!reqStatus) {
            if (reqBranch.toUpperCase().includes('RV') || (reqCompany && reqCompany.toLowerCase().includes('vacation'))) {
              reqStatus = "Pending Administrative Assistant";
            } else if (reqBranch.toUpperCase() === "RAYRENT" || (reqCompany && reqCompany.toLowerCase().includes('rayrent'))) {
              reqStatus = "Pending Branch Leader";
            } else if (reqBranch.toUpperCase() === "HQ") {
              reqStatus = "Pending HOD";
            } else {
              reqStatus = "Pending Branch Leader";
            }
          }
          if (
            !hasDynamicSteps &&
            (reqBranch.toUpperCase() === "RAYRENT" || (reqCompany && reqCompany.toLowerCase().includes("rayrent"))) &&
            (reqStatus === "Pending MD" || reqStatus === "Pending Managing Director" || reqStatus === "Pending Travel Consultant" || reqStatus === "Pending HOD")
          ) {
            reqStatus = "Pending Branch Leader";
          }
          if (
            !hasDynamicSteps &&
            (reqBranch.toUpperCase().includes("RV") || (reqCompany && reqCompany.toLowerCase().includes("vacation"))) &&
            (reqStatus === "Pending MD" || reqStatus === "Pending Managing Director")
          ) {
            reqStatus = "Pending Administrative Assistant";
          }

          let historyList = [];
          if (Array.isArray(request.approval_history)) {
            historyList = request.approval_history;
          } else if (typeof request.approval_history === 'string' && request.approval_history.trim()) {
            try {
              historyList = JSON.parse(request.approval_history);
            } catch (_) {
              historyList = [];
            }
          }

          const expired = isExpiredPendingLeave(reqStatus, request.start_date);
          reqStatus = resolveEffectiveLeaveStatus(reqStatus, request.start_date, reqStatus);
          if (expired) {
            historyList = ensureAutoRejectApprovalHistory(historyList, request.status || reqStatus);
          }

          return {
            id: String(request.leave_id),
            type,
            from: formatDate(request.start_date),
            to: formatDate(request.end_date),
            days: Number(request.days || 0),
            leaveSession: request.leave_session,
            startSession: request.start_session,
            endSession: request.end_session,
            branch: reqBranch,
            companyName: reqCompany,
            department: request.department || "",
            status: reqStatus,
            approverRole: request.approver_role,
            approverName: request.approver_name,
            reason: request.reason || "",
            appliedAt,
            formFileName: getLeaveFormFileName(appliedAt || request.start_date || new Date().toISOString(), type, request.full_name || userName),
            replacement_validations: request.replacement_validations || [],
            halfDayTracking: request.half_day_tracking || [],
            approvalHistory: historyList,
            pendingApproverName: request.pending_approver_name || "",
            pendingApproverContext: request.pending_approver_context || "",
            workflowSteps: request.workflow_steps || [],
          };
        });

        setLeaveRequests(formattedRequests);
      } catch (error) {
        console.error("Unable to fetch leave requests:", error);
        setLeaveRequests([]);
      }
    };

    void fetchLeaveRequests();

    const sse = new EventSource(`${API_BASE_URL}/api/presence/stream`);
    sse.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'leave-status' || data.type === 'leave-request' || data.type === 'refresh') {
          void fetchLeaveRequests();
        }
      } catch (e) {}
    };

    // BroadcastChannel and storage event listeners for cross-tab sync
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel("rayhar_leave_refresh");
      bc.onmessage = () => {
        setRefreshKey(prev => prev + 1);
        void fetchLeaveRequests();
      };
    } catch (e) {}

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === "rayhar_employee_leave_balances") {
        setRefreshKey(prev => prev + 1);
        void fetchLeaveRequests();
      }
    };
    window.addEventListener("storage", handleStorageChange);

    return () => {
      sse.close();
      window.removeEventListener("storage", handleStorageChange);
      if (bc) bc.close();
    };
  }, [userId, userName, activeCompany?.id]);

  const [currentBalances, setCurrentBalances] = useState<{
    "Annual & Emergency Leave": number | null;
    "Sick Leave (MC)": number | null;
    "Replacement Leave": number;
    "Unpaid Leave": number;
  }>({ 
    "Annual & Emergency Leave": null, 
    "Sick Leave (MC)": null, 
    "Replacement Leave": 0, 
    "Unpaid Leave": 0 
  });
  const [balancesLoading, setBalancesLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!userId) {
      setBalancesLoading(false);
      return;
    }
    let cancelled = false;
    setBalancesLoading(true);
    const targetYear = parseInt(selectedYear, 10) || new Date().getFullYear();
    const fetchYearBalance = async () => {
      try {
        const res = await fetch(
          `${API_BASE_URL}/api/leave-balance/${encodeURIComponent(userId)}?year=${targetYear}&company_id=${activeCompany?.id || 1}`
        );
        const data = await res.json();
        if (cancelled) return;
        if (data.success && data.data) {
          const annualTotal = Math.max(
            Number(data.data.annual?.base ?? 0) + Number(data.data.annual?.adjustment ?? 0),
            0
          );
          const medicalTotal = Math.max(
            Number(data.data.medical?.base ?? 0) + Number(data.data.medical?.adjustment ?? 0),
            0
          );
          const replTotal = Math.max(
            Number(data.data.replacement?.base ?? 0) + Number(data.data.replacement?.adjustment ?? 0),
            0
          );
          setCurrentBalances({
            "Annual & Emergency Leave": annualTotal,
            "Sick Leave (MC)": medicalTotal,
            "Replacement Leave": replTotal,
            "Unpaid Leave": 0,
          });
        }
      } catch (err) {
        console.error("Failed to fetch year leave balances:", err);
      } finally {
        if (!cancelled) {
          setBalancesLoading(false);
        }
      }
    };
    void fetchYearBalance();
    return () => {
      cancelled = true;
    };
  }, [userId, selectedYear, refreshKey, activeCompany?.id]);

  const mapTypeToBalanceKey = (type: LeaveType): "Annual & Emergency Leave" | "Replacement Leave" | "Sick Leave (MC)" | "Unpaid Leave" => {
    if (type === "Annual/Emergency Leave" || type === "Cuti Tahunan") {
      return "Annual & Emergency Leave";
    }
    if (type === "Sick Leave" || type === "Cuti Sakit") {
      return "Sick Leave (MC)";
    }
    if (type === "Replacement Leave" || type === "Cuti Ganti") {
      return "Replacement Leave";
    }
    return "Unpaid Leave";
  };

  const leaveBalances = useMemo(() => {
    return leaveTypes.map((item) => {
      const balanceKey = mapTypeToBalanceKey(item.type);
      const total = currentBalances[balanceKey];
      const relatedApps = filteredLeaveRequests.filter(
        r => (r.type === item.type || leaveTypeLabels[r.type] === leaveTypeLabels[item.type])
      );
      const apps = relatedApps.length;
      
      let latestAppDate = null;
      let replacementForDate = null;

      if (apps > 0) {
        const latest = getLatestApplicationBySubmission(relatedApps);
        latestAppDate = getLeaveSubmissionDateValue(latest);
        
        if (latest && leaveTypeLabels[item.type] === "REPLACEMENT LEAVE" && latest.reason) {
          const match = latest.reason.match(/\[CUTI_GANTI_DATA:([\s\S]*?)\]\]/);
          if (match) {
            try {
              const rawJson = latest.reason.substring(latest.reason.indexOf('[CUTI_GANTI_DATA:') + 17, latest.reason.lastIndexOf(']]') + 1);
              const parsed = JSON.parse(rawJson);
              if (parsed && parsed.length > 0) {
                replacementForDate = parsed[0].tarikhGanti;
              }
            } catch (e) {}
          }
        }
      }

      return {
        label: leaveTypeLabels[item.type],
        used: getUsedLeaveDays(filteredLeaveRequests, item.type),
        total: total,
        applications: apps,
        latestAppDate,
        replacementForDate,
        rlStats: leaveTypeLabels[item.type] === "REPLACEMENT LEAVE" ? rlStats : null
      };
    });
  }, [filteredLeaveRequests, currentBalances, rlStats]);

  return (
    <div className="space-y-3 sm:space-y-5">
      <PageActions>
        <div className="flex items-center gap-2.5">
          <YearPopover 
            year={selectedYear} 
            onSelectYear={setSelectedYear} 
            className="w-[90px]"
          />
          <Button
            onClick={() => navigate("/leave/apply")}
            className="gap-2 bg-[#942392] text-white hover:bg-[#5e0080] rounded-xl font-black text-[10px] uppercase tracking-widest px-4 h-9 shadow-lg shadow-[#942392]/20 transition-all active:scale-95"
          >
            <Plus className="w-4 h-4" />
            Apply for Leave
          </Button>
        </div>
      </PageActions>


      {/* Leave Balance Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 w-full">
        {leaveBalances.map((item) => {
          const isUnpaid = item.label === 'UNPAID LEAVE';
          const isReplacement = item.label === 'REPLACEMENT LEAVE';
          const isNoEntitlement = isUnpaid || isReplacement;

          return (
          <Card key={item.label} className="no-card-anim relative overflow-hidden border border-slate-100 dark:border-slate-700 bg-card shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] rounded-[24px] border-l-4 border-l-[#942392] dark:border-l-[#942392] group hover:border-[#942392]/35 dark:hover:border-[#942392]/55 transition-colors duration-200">
            
            <CardContent className="p-3 sm:p-4 pl-4 sm:pl-4 flex flex-col h-full gap-3 sm:gap-4">
              <div className="flex items-center justify-between">
                <p className="text-[8px] sm:text-[9px] font-bold uppercase tracking-[0.2em] text-[#942392] dark:text-purple-400 truncate">{item.label}</p>
                <div className="w-5 h-5 rounded-full bg-[#942392]/5 flex items-center justify-center shrink-0">
                  <Calendar className="w-2.5 h-2.5 text-[#942392]/40" />
                </div>
              </div>
              
              <div className="flex flex-col flex-1 gap-2">
                {!isNoEntitlement && (balancesLoading || item.total === null) ? (
                  <>
                    <div className="flex items-baseline gap-1.5">
                      <Skeleton className="h-7 w-10 rounded-md" />
                      <Skeleton className="h-3.5 w-16 rounded-md" />
                    </div>
                    <div className="space-y-1">
                      <Skeleton className="h-1 w-full rounded-full" />
                      <div className="flex justify-end pt-1">
                        <Skeleton className="h-2.5 w-24 rounded" />
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-baseline gap-1">
                      <span className="text-xl sm:text-2xl font-black text-foreground">{formatLeaveDays(item.used)}</span>
                      <span className="text-[9px] sm:text-[10px] font-bold text-foreground uppercase">
                        {isNoEntitlement
                          ? "Days Taken"
                          : `/ ${formatLeaveDays(item.total || 0)} DAYS`}
                      </span>
                    </div>
                    
                    <div className="space-y-1">
                      <div className="h-1 overflow-hidden rounded-full bg-[#942392]/10">
                        <div
                          className="h-full rounded-full bg-[#942392] transition-all duration-1000 ease-out"
                          style={{
                            width: isNoEntitlement
                              ? (item.used > 0 ? "100%" : "0%")
                              : (item.total ? `${Math.min((item.used / item.total) * 100, 100)}%` : (item.used > 0 ? "100%" : "0%")),
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        {!isNoEntitlement && item.total !== null && item.total > 0 ? (
                          <p className="text-[7px] font-bold text-foreground text-right uppercase tracking-widest w-full">
                            {formatLeaveDays(Math.max(item.total - item.used, 0))} DAYS REMAINING
                          </p>
                        ) : isNoEntitlement ? (
                          <p className="text-[7px] font-bold text-foreground uppercase tracking-widest text-right w-full">
                            {item.applications} Application{item.applications !== 1 ? 's' : ''}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </>
                )}
                
                  <div className="pt-1 mt-auto">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[9px] uppercase font-bold text-muted-foreground tracking-widest">Latest Application</span>
                      <span className="text-[11px] font-bold leading-none uppercase">{formatLatestApplicationDate(item.latestAppDate)}</span>
                    </div>
                  </div>
              </div>
            </CardContent>
          </Card>
          );
        })}
      </div>

      {/* Leave Requests Table */}
      <Card className="no-card-anim border-none shadow-[0_18px_42px_rgba(0,0,0,0.04)] dark:shadow-[0_18px_42px_rgba(0,0,0,0.18)] bg-card rounded-[24px] sm:rounded-[28px] overflow-hidden">
        <CardHeader className="space-y-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border/50 py-3.5 px-4 sm:px-6">
          <CardTitle className="text-foreground whitespace-nowrap">Recent Applications</CardTitle>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto sm:ml-auto">
            <Select value={leaveTypeFilter} onValueChange={setLeaveTypeFilter}>
              <SelectTrigger className="h-9 px-3 w-[calc(50%-0.25rem)] sm:w-[165px] shrink-0 bg-card border border-[#942392]/20 text-foreground text-xs font-bold rounded-xl shadow-sm outline-none cursor-pointer">
                <SelectValue placeholder="All Leave Type" />
              </SelectTrigger>
              <SelectContent className="rounded-xl border border-border/80 shadow-lg">
                <SelectItem value="all" className="text-xs font-semibold">All Leave Type</SelectItem>
                <SelectItem value="Annual/Emergency Leave" className="text-xs font-semibold">Annual/Emergency Leave</SelectItem>
                <SelectItem value="Sick Leave" className="text-xs font-semibold">Sick Leave</SelectItem>
                <SelectItem value="Replacement Leave" className="text-xs font-semibold">Replacement Leave</SelectItem>
                <SelectItem value="Unpaid Leave" className="text-xs font-semibold">Unpaid Leave</SelectItem>
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-9 px-3 w-[calc(50%-0.25rem)] sm:w-[130px] shrink-0 bg-card border border-[#942392]/20 text-foreground text-xs font-bold rounded-xl shadow-sm outline-none cursor-pointer">
                <SelectValue placeholder="All Status" />
              </SelectTrigger>
              <SelectContent className="rounded-xl border border-border/80 shadow-lg">
                <SelectItem value="all" className="text-xs font-semibold">All Status</SelectItem>
                <SelectItem value="Pending" className="text-xs font-semibold">Pending</SelectItem>
                <SelectItem value="Approved" className="text-xs font-semibold">Approved</SelectItem>
                <SelectItem value="Rejected" className="text-xs font-semibold">Rejected</SelectItem>
              </SelectContent>
            </Select>

            <YearPopover 
              year={selectedYear} 
              onSelectYear={setSelectedYear} 
              className="w-full sm:w-[95px] shrink-0"
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {/* Desktop Table */}
          <div className="overflow-x-auto hidden sm:block">
            <Table>
              <TableHeader className="bg-muted/30">
                <TableRow>
                  <TableHead className="px-5 py-3.5 text-[10px]">Leave Type</TableHead>
                  <TableHead className="px-5 py-3.5 text-[10px]">From</TableHead>
                  <TableHead className="px-5 py-3.5 text-[10px]">To</TableHead>
                  <TableHead className="px-5 py-3.5 text-[10px] text-center">Days</TableHead>
                  <TableHead className="px-5 py-3.5 text-[10px] text-center">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-border/50">
                {paginatedLeaveRequests.length > 0 ? (
                  paginatedLeaveRequests.map((req, i) => (
                    <TableRow key={i} className="hover:bg-[#942392]/5 transition-colors group">
                      <TableCell className="px-5 py-3.5 font-semibold text-[#942392] dark:text-purple-400">{leaveTypeLabels[req.type]}</TableCell>
                      <TableCell className="px-5 py-3.5 text-foreground font-semibold">{req.from}</TableCell>
                      <TableCell className="px-5 py-3.5 text-foreground font-semibold">{req.to}</TableCell>
                      <TableCell className="px-5 py-3.5 text-center font-semibold text-foreground">
                        <div className="inline-flex flex-col items-center gap-0.5">
                          <span>{formatLeaveDays(req.days)} Days</span>
                          {getCompactSessionBadge(req) && (
                            <span className="px-1.5 py-0 rounded bg-[#942392]/10 text-[#942392] text-xs font-semibold uppercase tracking-wider">
                              {getCompactSessionBadge(req)}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="px-5 py-3.5 text-center">
                        <span className={`inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap ${
                          req.status === "Approved" ? "bg-green-50 text-green-600 border-green-200 dark:bg-green-500/10 dark:border-green-500/20" :
                          req.status === "Rejected" ? "bg-red-50 text-[#ff0000] border-red-200 dark:bg-red-500/10 dark:border-red-500/20 dark:text-[#ff0000]" :
                          "bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/20"
                        }`}>
                          {getDisplayStatus(req.status, (req as any).branch, (req as any).companyName || activeCompany?.company_name).toUpperCase()}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={5} className="px-5 py-10 text-center text-sm font-semibold text-foreground uppercase tracking-widest italic opacity-30">
                      No leave applications found in registry
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Card View */}
          <div className="sm:hidden divide-y divide-border/50">
            {paginatedLeaveRequests.length > 0 ? (
              paginatedLeaveRequests.map((req, i) => (
                <div key={i} className="p-4 active:bg-[#942392]/5 transition-colors space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-foreground">{leaveTypeLabels[req.type]}</span>
                    <span className={`inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap ${
                      req.status === "Approved" ? "bg-green-50 text-green-600 border-green-200 dark:bg-green-500/10 dark:border-green-500/20" :
                      req.status === "Rejected" ? "bg-red-50 text-[#ff0000] border-red-200 dark:bg-red-500/10 dark:border-red-500/20 dark:text-[#ff0000]" :
                      "bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/20"
                    }`}>
                      {getDisplayStatus(req.status, (req as any).branch, (req as any).companyName || activeCompany?.company_name).toUpperCase()}
                    </span>
                  </div>
                  <div className="flex items-center justify-between bg-muted/20 p-2 rounded-xl">
                    <div className="flex items-center gap-2 text-[10px] font-bold text-foreground uppercase tracking-tight">
                      <span>{req.from}</span>
                      <span className="opacity-30">→</span>
                      <span>{req.to}</span>
                    </div>
                    <span className="text-[11px] font-semibold text-[#942392]">
                      {formatLeaveDays(req.days)} DAYS
                      {getCompactSessionBadge(req) ? ` • ${getCompactSessionBadge(req)}` : ""}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <div className="py-12 text-center text-xs font-bold text-foreground uppercase tracking-widest italic opacity-30 p-6">
                No leave applications yet.
              </div>
            )}
          </div>

          <TablePagination
            currentPage={recentPage}
            totalItems={tableLeaveRequests.length}
            pageSize={recentLimit}
            onPageChange={setRecentPage}
            onPageSizeChange={setRecentLimit}
          />
        </CardContent>
      </Card>

      {/* Approval Section */}
      <Card className="no-card-anim border-none shadow-[0_20px_50px_rgba(0,0,0,0.04)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.2)] bg-card rounded-[24px] sm:rounded-[32px] overflow-hidden">
        <CardHeader className="space-y-0 flex flex-row items-center justify-between border-b border-border/50 py-3.5 px-4 sm:px-6">
          <CardTitle className="text-foreground">Approval Status Tracker</CardTitle>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-widest text-foreground">SHOW</span>
            <Select
              value={String(approvalLimit)}
              onValueChange={(val) => {
                setApprovalLimit(Number(val));
                setApprovalPage(1);
              }}
            >
              <SelectTrigger className="h-8 w-[68px] text-xs font-bold rounded-lg border border-border bg-card text-foreground shadow-xs">
                <SelectValue placeholder={String(approvalLimit)} />
              </SelectTrigger>
              <SelectContent className="min-w-[68px] rounded-xl">
                {[5, 10, 15, 25, 50].map((opt) => (
                  <SelectItem key={opt} value={String(opt)} className="text-xs font-semibold">
                    {opt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-4 sm:p-6 space-y-4">
          {paginatedApprovalRequests.length > 0 ? (
            paginatedApprovalRequests.map((req) => {
              const fileName = req.formFileName || getLeaveFormFileName(req.appliedAt, req.type, userName);
              const isRayRent = 
                String((req as any).branch || '').toUpperCase() === 'RAYRENT' ||
                String((req as any).companyName || '').toLowerCase().includes('rayrent') ||
                String(activeCompany?.company_name || '').toLowerCase().includes('rayrent') ||
                Number(activeCompany?.id) === 2;

              const effectiveBranch = (req as any).branch && (req as any).branch !== 'HQ' 
                ? (req as any).branch 
                : (isRayRent ? 'RAYRENT' : 'HQ');

              const effectiveCompany = (req as any).companyName || (isRayRent ? 'RayRent' : (activeCompany?.company_name || 'Rayhar Travels'));

              const hasDynamicSteps = Array.isArray((req as any).workflowSteps) && (req as any).workflowSteps.length > 0;
              let effectiveStatus: string = req.status;
              if (!hasDynamicSteps && isRayRent && (effectiveStatus === 'Pending MD' || effectiveStatus === 'Pending Managing Director')) {
                effectiveStatus = 'Pending Branch Leader';
              }

              return (
                <div
                  key={req.id}
                  className="rounded-[24px] border border-border/50 bg-card/50 p-4 sm:p-6 hover:bg-[#942392]/5 hover:border-[#942392]/30 transition-all duration-300 cursor-pointer group"
                  onClick={() => navigate(`/leave/forms?leaveId=${req.id}`)}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-4">
                      <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-[14px] sm:rounded-2xl bg-[#942392]/10 flex items-center justify-center text-[#942392] group-hover:scale-110 transition-transform duration-300">
                        <FileText className="h-5 w-5 sm:h-6 sm:w-6" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{fileName}</p>
                        <p className="text-[10px] font-bold text-foreground uppercase tracking-widest mt-0.5">
                          {leaveTypeLabels[req.type]} • {req.appliedAt.slice(0, 10)}
                        </p>
                      </div>
                    </div>
                    <Badge
                      className={`text-[9px] font-black px-2.5 h-5 w-fit shadow-sm sm:self-center ${
                        effectiveStatus === "Approved" ? "bg-[#228b22]" :
                        effectiveStatus === "Rejected" ? "bg-rose-500" :
                        "bg-[#C2410C] text-white border-none"
                      }`}
                      style={effectiveStatus !== "Approved" && effectiveStatus !== "Rejected" ? { backgroundColor: "#C2410C", color: "white" } : {}}
                    >
                      {getDisplayStatus(effectiveStatus, effectiveBranch, effectiveCompany).toUpperCase()}
                    </Badge>
                  </div>

                  
  <div className="mt-6 space-y-4 pt-4 pb-2">
    <ApprovalStatusTracker 
      status={effectiveStatus} 
      approverRole={req.approverRole || (req as any).approver_role || ""} 
      approverName={(req as any).approverName || (req as any).approver_name || ""}
      approvalHistory={(req as any).approvalHistory || []}
      branch={effectiveBranch} 
      department={(req as any).department || ""}
      companyName={effectiveCompany}
      pendingApproverName={(req as any).pendingApproverName || ""}
      pendingApproverContext={(req as any).pendingApproverContext || (isRayRent ? "RayRent" : "")}
      workflowSteps={(req as any).workflowSteps || []}
    />
  </div>

                </div>
              );
            })
          ) : (
            <div className="py-12 text-center flex flex-col items-center gap-4 border-2 border-dashed border-border/50 rounded-[24px]">
              <FileText className="h-10 w-10 text-foreground/20" />
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-950 dark:text-slate-50">
                No active approval requests
              </p>
            </div>
          )}
        </CardContent>

        {filteredLeaveRequests.length > 0 && (
          <TablePagination
            currentPage={approvalPage}
            totalItems={filteredLeaveRequests.length}
            pageSize={approvalLimit}
            pageSizeOptions={[5, 10, 15, 25, 50]}
            onPageChange={setApprovalPage}
            onPageSizeChange={setApprovalLimit}
            showPageSize={false}
            showTotal={false}
          />
        )}
      </Card>
    </div>
  );
}


