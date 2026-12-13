import { formatBranchName } from '@/utils/branchUtils';
import { sanitizeUrl, safeFileUrl, downloadUploadedFile, getMcAttachmentUrl, preloadImage, isPdfUrl } from '@/utils/security';
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { ApprovalHistoryTimeline, LeaveStatusDecisionBy } from "@/components/leave/ApprovalHistoryTimeline";
import { LeaveDiscussionCard } from "@/components/leave/LeaveDiscussionCard";
import { HalfDayScheduleNotice } from "@/components/leave/HalfDayScheduleNotice";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { FileText, Printer, Loader2, ArrowLeft, PhoneCall, Eye, Calendar, MapPin, Clock, Check, X, Download, Upload, MessageSquare, User } from "lucide-react";
import { useRole } from "@/contexts/RoleContext";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";


import PageActions from "@/components/layout/PageActions";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { API_BASE_URL } from "../config/api";
import {
  getLeaveFormFileName,
  leaveTypeLabels,
  type LeaveType,
  parseCutiGantiRows,
  getCleanReason,
} from "@/lib/leaveStorage";
import {
  formatLeaveDays,
  formatNullableLeaveDays,
  getCompactSessionBadge,
  getLeaveSessionLabel,
  isExpiredPendingLeave,
  resolveEffectiveLeaveStatus,
  ensureAutoRejectApprovalHistory,
} from "@/utils/leaveFormat";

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

type LeaveForm = {
  id: number;
  user_id?: string;
  created_by?: string;
  employee_id?: string;
  employee: string;
  branch: string;
  department?: string;
  phone?: string;
  type: LeaveType;
  from: string;
  to: string;
  days: number;
  leaveSession?: string;
  startSession?: string;
  endSession?: string;
  reason: string;
  status: "Pending HOD" | "Pending Branch Leader" | "Pending Operation Manager" | "Pending Finance" | "Pending MD" | "Approved" | "Rejected" | string;
  appliedAt: string;
  formFileName: string;
  warisNama: string;
  warisPhone: string;
  warisAlamat: string;
  warisHubungan: string;
  approverRole?: string;
  pending_approver_name?: string;
  cutiGantiTarikh?: string;
  cutiGantiHari?: string;
  cutiGantiJam?: number;
  balance?: number;
  cutiTanpaGajiPhone?: string;
  cutiTanpaGajiSignature?: boolean;
  mcFileUrl?: string;
  replacementValidations?: {
    replacement_date: string;
    validation_status: string;
    actual_hours: number | null;
  }[];
  halfDayTracking?: any[];
  approvalHistory?: {
    id: number;
    approver_id: string;
    approver_role: string;
    approver_name: string;
    status: string;
    remarks: string;
    created_at: string;
    approver_department?: string;
    approver_branch?: string;
  }[];
  workflowSteps?: {
    step_order?: number;
    step_label?: string;
    role_name?: string;
    branch_scope?: string;
  }[];
  discussionCount?: number;
  unreadDiscussionCount?: number;
};


const formatDate = (value: string) => (value ? value.slice(0, 10) : "");

const formatDisplayDate = (value?: string) => {
  if (!value) return "-";
  const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

const formatPrintText = (value?: string | null) => {
  if (!value) return "-";
  const s = String(value).trim();
  if (!s) return "-";
  if (s === s.toUpperCase() && /[A-Z]/.test(s)) {
    return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return s;
};

const formatRole = (role: string) => {
  if (!role) return "APPROVER";
  const map: Record<string, string> = {
    branch_leader: "BRANCH LEADER",
    managing_director: "MANAGING DIRECTOR",
    operation_manager: "OPERATION MANAGER",
    finance_manager: "OPERATION MANAGER",
    head_of_department: "HEAD OF DEPARTMENT",
    hr_admin: "HR ADMIN",
    branch_officer: "BRANCH OFFICER",
    employee: "EMPLOYEE",
  };
  const key = role.toLowerCase().trim();
  return map[key] || role.replace(/_/g, ' ').toUpperCase();
};

const formatApproverRole = (role: string, department?: string, branch?: string) => {
  if (!role) return "APPROVER";
  const normalized = role.toLowerCase().trim();
  if (normalized === "head_of_department") {
    return `HEAD OF DEPARTMENT (${department || "N/A"})`;
  }
  if (normalized === "branch_leader") {
    return `BRANCH LEADER (${branch || "N/A"})`;
  }
  if (normalized === "operation_manager" || normalized === "finance_manager") {
    return "OPERATION MANAGER";
  }
  if (normalized === "managing_director") {
    return "MANAGING DIRECTOR";
  }
  if (normalized === "hr_admin") {
    return "HR ADMIN";
  }
  return formatRole(role);
};

const statusVariant = (status: string) => {
  switch (status) {
    case "Approved": return "default" as const;
    case "Rejected": return "destructive" as const;
    default: return "secondary" as const;
  }
};

type FormTabFilter = "pending" | "approved" | "rejected" | "history";

export default function LeaveFormView() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { userId, userName, userBranch } = useRole();
  const [forms, setForms] = useState<LeaveForm[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedForm, setSelectedForm] = useState<LeaveForm | null>(null);
  const [activeTab, setActiveTab] = useState<FormTabFilter>("pending");
  const [mcBlobUrl, setMcBlobUrl] = useState<string | null>(null);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    if (selectedForm?.mcFileUrl && !isPdfUrl(selectedForm.mcFileUrl)) {
      const url = getMcAttachmentUrl(selectedForm.mcFileUrl);
      const fallback = safeFileUrl(selectedForm.mcFileUrl);
      if (url) {
        preloadImage(url, fallback).then((dataUrl) => {
          if (active && dataUrl) {
            setMcBlobUrl(dataUrl);
          }
        }).catch(() => {});
      }
    } else {
      setMcBlobUrl(null);
    }
    return () => {
      active = false;
    };
  }, [selectedForm?.mcFileUrl]);

  const [monthYear, setMonthYear] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });

  // Filter forms based on selected month/year
  const monthFilteredForms = forms.filter((form) => {
    if (!monthYear) return true;
    if (monthYear.endsWith("-all")) {
      const year = monthYear.split("-")[0];
      return (
        (form.from && form.from.startsWith(year)) ||
        (form.to && form.to.startsWith(year)) ||
        (form.appliedAt && form.appliedAt.startsWith(year))
      );
    }
    const [year, month] = monthYear.split("-");
    const ym = `${year}-${month}`;

    if (
      (form.from && form.from.startsWith(ym)) ||
      (form.to && form.to.startsWith(ym)) ||
      (form.appliedAt && form.appliedAt.startsWith(ym))
    ) {
      return true;
    }

    if (form.from && form.to) {
      const startYM = form.from.slice(0, 7);
      const endYM = form.to.slice(0, 7);
      if (startYM <= ym && endYM >= ym) return true;
    }

    return false;
  });

  // Filter forms based on active tab
  const filteredForms = monthFilteredForms.filter((form) => {
    switch (activeTab) {
      case "pending":
        return form.status.startsWith("Pending");
      case "approved":
        return form.status === "Approved";
      case "rejected":
        return form.status === "Rejected";
      case "history":
        return true; // Show all
    }
  });

  const pendingCount = monthFilteredForms.filter((f) => f.status.startsWith("Pending")).length;
  const approvedCount = monthFilteredForms.filter((f) => f.status === "Approved").length;
  const rejectedCount = monthFilteredForms.filter((f) => f.status === "Rejected").length;

  useEffect(() => {
    void fetchForms();
    if (!userId) return;
    const sse = new EventSource(`${API_BASE_URL}/api/presence/stream`);
    sse.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === "leave-discussion" || data.type === "leave-status") {
          void fetchForms();
        }
      } catch {
        // Ignore malformed SSE events
      }
    };
    return () => {
      sse.close();
    };
  }, [userId]);

  const fetchForms = async () => {
    if (!userId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/leave-requests?userId=${encodeURIComponent(userId)}&viewerId=${encodeURIComponent(userId)}`
      );
      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to fetch leave forms");
      }

      const formatted = data.leaveRequests.map((request: any) => {
        const type = request.leave_type as LeaveType;
        const appliedAt = request.created_at || new Date().toISOString();
        const rawStatus = request.status || "Pending HOD";
        const expired = isExpiredPendingLeave(rawStatus, request.start_date);
        const effectiveStatus = resolveEffectiveLeaveStatus(rawStatus, request.start_date, "Pending HOD");
        const effectiveHistory = expired
          ? ensureAutoRejectApprovalHistory(request.approval_history, rawStatus)
          : (request.approval_history || []);

        return {
          id: request.leave_id,
          user_id: request.user_id,
          created_by: request.created_by || request.user_id,
          employee_id: request.employee_id || request.user_id,
          employee: request.full_name || userName,
          branch: request.branch || userBranch || "HQ",
          department: request.department,
          type,
          from: formatDate(request.start_date),
          to: formatDate(request.end_date),
          days: Number(request.days || 0),
          leaveSession: request.leave_session,
          startSession: request.start_session,
          endSession: request.end_session,
          reason: request.reason || "-",
          status: effectiveStatus,
          appliedAt,
          formFileName: getLeaveFormFileName(appliedAt, type, request.full_name || userName),
          warisNama: request.waris_nama || "N/A",
          warisPhone: request.waris_phone || "N/A",
          warisAlamat: request.waris_alamat || "N/A",
          warisHubungan: request.waris_hubungan || "N/A",
          approverRole: request.approver_role,
          pending_approver_name: request.pending_approver_name,
          cutiGantiTarikh: request.cuti_ganti_tarikh ? formatDate(request.cuti_ganti_tarikh) : undefined,
          cutiGantiHari: request.cuti_ganti_hari,
          cutiGantiJam: request.cuti_ganti_jam,
          cutiTanpaGajiPhone: request.cuti_tanpa_gaji_phone,
          cutiTanpaGajiSignature: request.cuti_tanpa_gaji_signature,
          mcFileUrl: request.mc_file_url,
          balance: request.balance !== undefined && request.balance !== null ? Number(request.balance) : (request.annual_leave_balance !== undefined ? Number(request.annual_leave_balance) : undefined),
          phone: request.phone || "N/A",
          approvalHistory: effectiveHistory,
          replacementValidations: request.replacement_validations || [],
          halfDayTracking: request.half_day_tracking || [],
          workflowSteps: request.workflow_steps || [],
          discussionCount: Number(request.discussion_count || 0),
          unreadDiscussionCount: Number(request.unread_discussion_count || 0),
        };
      });

      setForms(formatted);
    } catch (error) {
      console.error("Leave forms fetch error:", error);
      toast.error("Unable to load leave forms", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  // Auto-open a specific leave form when navigated with ?leaveId=xxx
  useEffect(() => {
    const leaveId = searchParams.get("leaveId");
    const focusParam = searchParams.get("focus");
    if (leaveId && forms.length > 0) {
      const match = forms.find((f) => f.id === Number(leaveId));
      if (match) {
        setSelectedForm(match);
        // Switch tab to match the status
        if (match.status === "Approved") {
          setActiveTab("approved");
        } else if (match.status === "Rejected") {
          setActiveTab("rejected");
        } else if (match.status.startsWith("Pending")) {
          setActiveTab("pending");
        }
        if (focusParam === "discussion") {
          setTimeout(() => {
            document.getElementById("leave-discussion-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }, 250);
        }
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete("leaveId");
        nextParams.delete("focus");
        setSearchParams(nextParams, { replace: true });
      }
    }
  }, [searchParams, forms, setSearchParams]);

  // Fetch leave balance for selected form if missing
  useEffect(() => {
    if (selectedForm && (selectedForm.balance === undefined || selectedForm.balance === null) && userId) {
      fetch(`${API_BASE_URL}/api/profiles/${encodeURIComponent(userId)}/leave-balance`)
        .then((res) => res.json())
        .then((data) => {
          if (data.success && data.data) {
            const leaveType = selectedForm.type;
            let bal = data.data.annual?.balance ?? 0;
            if (["Sick Leave", "Medical Leave", "Cuti Sakit"].includes(leaveType)) {
              bal = data.data.medical?.balance ?? 0;
            } else if (["Replacement Leave", "Cuti Ganti"].includes(leaveType)) {
              bal = data.data.replacement?.balance ?? 0;
            }
            setSelectedForm((prev) => (prev ? { ...prev, balance: bal } : null));
          }
        })
        .catch((err) => console.error("Error fetching fallback leave balance:", err));
    }
  }, [selectedForm?.id, userId]);

  const handleDownloadMCFile = async (e: React.MouseEvent, form: any) => {
    e.preventDefault();
    try {
        // Extract original extension
        const urlParts = String(form.mcFileUrl || "").split('.');
        const ext = urlParts.length > 1 ? urlParts[urlParts.length - 1] : 'pdf';
        
        // Create filename: Full Name - branch - leave_type
        const filename = `${form.employee} - ${form.branch} - ${leaveTypeLabels[form.type as keyof typeof leaveTypeLabels] || form.type}.${ext}`;
        
        await downloadUploadedFile(form.mcFileUrl, filename);
    } catch (error) {
        console.error("Download failed:", error);
        toast.error("Failed to download file");
    }
  };

  const handleExport = () => {
    if (filteredForms.length === 0) {
      toast.error("No records to export");
      return;
    }
    const headers = ["Leave Type", "From", "To", "Days", "Status", "Applied At"];
    const rows = filteredForms.map(f => [
      leaveTypeLabels[f.type] || f.type,
      f.from,
      f.to,
      f.days,
      getDisplayStatus(f.status),
      new Date(f.appliedAt).toLocaleDateString()
    ]);
    const csvContent = [
      headers.join(","),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(","))
    ].join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `leave_requests_${activeTab}.csv`);
    link.click();
  };

  return (
    <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-500">

        <PageActions>
          <div className="grid grid-cols-[1fr_auto] sm:flex sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
            <MonthPicker
              monthYear={monthYear}
              onSelectMonthYear={setMonthYear}
              className="h-9 sm:h-10 w-full sm:w-auto"
            />
            <Button
              variant="outline"
              onClick={handleExport}
              className="gap-2 bg-card border border-border/50 text-foreground hover:bg-muted rounded-xl font-black text-[9px] sm:text-[8px] print:text-[13px] uppercase tracking-widest px-3 sm:px-4 shadow-sm transition-all active:scale-95 h-9 sm:h-10 shrink-0"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              Export
            </Button>
            <Button
              onClick={() => navigate("/leave/apply")}
              className="col-span-2 sm:col-span-1 w-full sm:w-auto justify-center gap-2 bg-[#942392] text-white hover:bg-[#5e0080] rounded-xl font-black text-[9px] sm:text-[8px] print:text-[13px] uppercase tracking-widest px-3 sm:px-4 shadow-sm transition-all active:scale-95 h-9 sm:h-10 shrink-0"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              New Application
            </Button>
          </div>
        </PageActions>

        <div className="mb-2 flex items-center">
          <Button
            variant="ghost"
            size="sm"
            className="gap-2 px-0 text-foreground hover:bg-transparent hover:text-[#942392] transition-colors touch-target no-global-hover"
            onClick={() => navigate("/leave")}
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="text-[10px] print:text-[13px] font-black uppercase tracking-widest">
              Back to Leave Overview
            </span>
          </Button>
        </div>

      <Card className="border-none shadow-[0_20px_50px_rgba(0,0,0,0.04)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.2)] bg-card/80 backdrop-blur-md rounded-[24px] sm:rounded-[32px] overflow-hidden">
        <CardContent className="p-0">
          <div className="px-4 sm:px-6 pt-3 sm:pt-4 border-b border-gray-200 dark:border-slate-800 bg-white/50 dark:bg-slate-900/50 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-3 sm:gap-4">
            <div className="flex items-end gap-2 sm:gap-6 overflow-x-auto w-full sm:w-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              {([
                { key: "history" as FormTabFilter, label: "History", count: monthFilteredForms.length, color: "text-[#942392]", border: "border-[#942392]", hoverText: "hover:text-[#942392]", hoverBorder: "hover:border-[#942392]", bgBadge: "bg-[#942392]", hoverBadge: "group-hover:bg-[#942392]", activeBadgeText: "text-white" },
                { key: "pending" as FormTabFilter, label: "Pending", count: pendingCount, color: "text-amber-600 dark:text-[#ffff00]", border: "border-amber-500 dark:border-[#ffff00]", hoverText: "hover:text-amber-600 dark:hover:text-[#ffff00]", hoverBorder: "hover:border-amber-500 dark:hover:border-[#ffff00]", bgBadge: "bg-amber-500 dark:bg-[#ffff00]", hoverBadge: "group-hover:bg-amber-500 dark:group-hover:bg-[#ffff00]", activeBadgeText: "text-white dark:text-slate-950" },
                { key: "approved" as FormTabFilter, label: "Approved", count: approvedCount, color: "text-[#228b22]", border: "border-[#228b22]", hoverText: "hover:text-[#228b22]", hoverBorder: "hover:border-[#228b22]", bgBadge: "bg-[#228b22]", hoverBadge: "group-hover:bg-[#228b22]", activeBadgeText: "text-white" },
                { key: "rejected" as FormTabFilter, label: "Rejected", count: rejectedCount, color: "text-[#ff0000]", border: "border-[#ff0000]", hoverText: "hover:text-[#ff0000]", hoverBorder: "hover:border-[#ff0000]", bgBadge: "bg-[#ff0000]", hoverBadge: "group-hover:bg-[#ff0000]", activeBadgeText: "text-white" }
              ]).map((tab) => (
                <button
                  key={tab.key}
                  role="tab"
                  onClick={() => setActiveTab(tab.key)}
                  className={`group inline-flex items-center justify-center w-auto sm:w-[155px] flex-shrink-0 h-10 sm:h-11 pb-2.5 sm:pb-3 px-3 sm:px-2 text-xs sm:text-sm font-black uppercase tracking-widest transition-colors border-b-[3px] -mb-px whitespace-nowrap ${
                    activeTab === tab.key 
                      ? `${tab.color} ${tab.border}`
                      : `text-foreground border-transparent ${tab.hoverText} ${tab.hoverBorder}`
                  }`}
                >
                  {tab.label}
                  {tab.count > 0 && (
                    <span className={`ml-1.5 sm:ml-2 px-1.5 py-0.5 rounded-full text-[10px] print:text-[13px] font-bold ${
                      activeTab === tab.key 
                        ? `${tab.bgBadge} ${tab.activeBadgeText}`
                        : `bg-muted-foreground/20 text-foreground transition-colors ${tab.hoverBadge} group-hover:text-white`
                    }`}>
                      {tab.count}
                    </span>
                  )}
                </button>
              ))}
            </div>
            
            <div className="pb-3 flex items-center gap-3 w-full sm:w-auto justify-end">
              <Badge variant="outline" className="font-black text-[8px] print:text-[13px] px-3 py-1 bg-white/50 dark:bg-black/20 border-border/50 text-foreground">
                {filteredForms.length} {activeTab === "pending" ? "PENDING" : activeTab === "approved" ? "APPROVED" : activeTab === "rejected" ? "REJECTED" : "TOTAL"}
              </Badge>
            </div>
          </div>
          {loading ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/30">
                  <TableRow>
                    <TableHead className="px-6 py-4 text-[10px]">Leave Type</TableHead>
                    <TableHead className="px-6 py-4 text-[10px]">From</TableHead>
                    <TableHead className="px-6 py-4 text-[10px]">To</TableHead>
                    <TableHead className="px-6 py-4 text-[10px] text-center">Days</TableHead>
                    <TableHead className="px-6 py-4 text-[10px] text-center">Status</TableHead>
                    <TableHead className="px-6 py-4 text-right"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-border/50">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <TableRow key={idx}>
                      <TableCell className="px-6 py-4"><Skeleton className={`h-4 ${idx % 2 === 0 ? "w-32" : "w-24"} rounded`} /></TableCell>
                      <TableCell className="px-6 py-4"><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                      <TableCell className="px-6 py-4"><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                      <TableCell className="px-6 py-4 text-center"><Skeleton className="h-4 w-8 rounded mx-auto" /></TableCell>
                      <TableCell className="px-6 py-4 text-center"><Skeleton className="h-5 w-20 rounded-full mx-auto" /></TableCell>
                      <TableCell className="px-6 py-4 text-right"><Skeleton className="h-7 w-20 rounded-lg ml-auto" /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : filteredForms.length > 0 ? (
            <>
              {/* Desktop Table */}
              <div className="overflow-x-auto hidden sm:block">
                <Table>
                  <TableHeader className="bg-muted/30">
                    <TableRow>
                      <TableHead className="px-6 py-4 text-[10px] print:text-[13px]">Leave Type</TableHead>
                      <TableHead className="px-6 py-4 text-[10px] print:text-[13px]">From</TableHead>
                      <TableHead className="px-6 py-4 text-[10px] print:text-[13px]">To</TableHead>
                      <TableHead className="px-6 py-4 text-[10px] print:text-[13px] text-center">Days</TableHead>
                      <TableHead className="px-6 py-4 text-[10px] print:text-[13px] text-center">Status</TableHead>
                      <TableHead className="px-6 py-4 text-right"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-border/50">
                    {filteredForms.map((form) => (
                      <TableRow 
                        key={form.id} 
                        className="hover:bg-[#942392]/5 transition-colors group cursor-pointer"
                        onClick={() => {
                          setSelectedForm(form);
                          if (form.status === "Approved") setActiveTab("approved");
                          else if (form.status === "Rejected") setActiveTab("rejected");
                          else if (form.status.startsWith("Pending")) setActiveTab("pending");
                        }}
                      >
                        <TableCell className="px-6 py-4">
                          <div className="flex flex-col">
                            <span className="font-black text-[#942392] dark:text-purple-400">{leaveTypeLabels[form.type]}</span>
                            <span className="text-[10px] print:text-[13px] font-bold text-foreground uppercase tracking-widest mt-0.5">{form.appliedAt.slice(0, 10)}</span>
                          </div>
                        </TableCell>
                        <TableCell className="px-6 py-4 text-foreground font-bold">{form.from}</TableCell>
                        <TableCell className="px-6 py-4 text-foreground font-bold">{form.to}</TableCell>
                        <TableCell className="px-6 py-4 text-center font-black text-foreground">
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span>{formatLeaveDays(form.days)} Days</span>
                            {getCompactSessionBadge(form) && (
                              <span className="px-1.5 py-0 rounded bg-[#942392]/10 text-[#942392] text-[8px] font-black uppercase tracking-wider">
                                {getCompactSessionBadge(form)}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-6 py-4 text-center">
                          <div className="inline-flex flex-col items-center gap-1">
                            <Badge
                              className={`text-[10px] print:text-[13px] font-extrabold tracking-wider px-3 py-1 h-auto rounded-full border-[1.5px] whitespace-nowrap shadow-none ${
                                form.status === "Approved" ? "bg-green-50 text-[#228b22] border-green-200 hover:bg-green-100 dark:bg-green-500/10 dark:border-green-500/20" :
                                form.status === "Rejected" ? "bg-red-50 text-[#ff0000] border-red-200 hover:bg-red-100 dark:bg-red-500/10 dark:border-red-500/20 dark:text-[#ff0000]" :
                                "bg-[#C2410C] text-white hover:bg-[#A3370A] border-transparent shadow-sm"
                              }`}
                              style={form.status !== "Approved" && form.status !== "Rejected" ? { backgroundColor: "#C2410C", color: "white" } : {}}
                            >
                              {getDisplayStatus(form.status, form.branch).toUpperCase()}
                            </Badge>
                            {(form.unreadDiscussionCount ?? 0) > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-[#942392] text-white shadow-2xs">
                                <MessageSquare className="w-3 h-3" />
                                {form.unreadDiscussionCount} New
                              </span>
                            ) : (form.discussionCount ?? 0) > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground border border-border/50">
                                <MessageSquare className="w-3 h-3" />
                                {form.discussionCount}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="px-6 py-4 text-right">
                          <div className="flex justify-end items-center gap-2">
                            {(form.type === "Sick Leave" || form.type === "Cuti Sakit") && (
                              <div onClick={(e) => e.stopPropagation()}>
                                <input 
                                  type="file" 
                                  id={`upload-mc-${form.id}`} 
                                  className="hidden" 
                                  accept="image/*,.pdf"
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    if (!file) return;
                                    const formData = new FormData();
                                    formData.append("lampiranMc", file);
                                    toast.loading("Uploading MC...", { id: "upload-mc" });
                                    try {
                                      const res = await fetch(`${API_BASE_URL}/api/leave-requests/${form.id}/upload-mc`, {
                                        method: "POST",
                                        body: formData,
                                      });
                                      if (res.ok) {
                                        toast.success("MC uploaded successfully!", { id: "upload-mc" });
                                        fetchForms();
                                      } else {
                                        const err = await res.json();
                                        toast.error(err.error || "Failed to upload MC", { id: "upload-mc" });
                                      }
                                    } catch (err) {
                                      toast.error("Failed to upload MC", { id: "upload-mc" });
                                    }
                                  }}
                                />
                                <Button 
                                  variant="outline" 
                                  size="sm" 
                                  className="h-8 text-[10px] uppercase font-bold tracking-wider"
                                  onClick={() => document.getElementById(`upload-mc-${form.id}`)?.click()}
                                >
                                  Upload New File
                                </Button>
                              </div>
                            )}
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-foreground hover:text-[#942392] hover:bg-[#942392]/10">
                              <Eye className="w-4 h-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile Card View */}
              <div className="grid grid-cols-1 gap-3 p-4 sm:hidden">
                {filteredForms.map((form) => (
                  <div
                    key={form.id}
                    className="group relative rounded-[20px] border border-border/50 bg-card/50 p-4 hover:bg-[#942392]/5 hover:border-[#942392]/30 transition-all duration-300 cursor-pointer touch-target"
                    onClick={() => {
                      setSelectedForm(form);
                      if (form.status === "Approved") setActiveTab("approved");
                      else if (form.status === "Rejected") setActiveTab("rejected");
                      else if (form.status.startsWith("Pending")) setActiveTab("pending");
                    }}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-[14px] bg-[#942392]/10 flex items-center justify-center text-[#942392] group-hover:scale-110 transition-transform duration-300 shrink-0">
                          <FileText className="h-5 w-5" />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-black text-foreground truncate group-hover:text-[#942392] transition-colors">
                            {leaveTypeLabels[form.type]}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[10px] print:text-[13px] font-bold text-foreground uppercase tracking-widest">
                            <span>{form.appliedAt.slice(0, 10)}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] print:text-[13px] font-bold text-foreground mt-1 bg-muted/40 w-fit px-2 py-0.5 rounded-lg">
                            <span className="flex items-center gap-1">
                              <Calendar className="w-3 h-3 opacity-50" />
                              {form.from} → {form.to}
                            </span>
                            <span className="text-foreground font-black">
                              {formatLeaveDays(form.days)} DAYS{getCompactSessionBadge(form) ? ` (${getCompactSessionBadge(form)})` : ""}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-2 shrink-0">
                        <Badge
                          className={`text-[9px] print:text-[13px] font-extrabold tracking-wider px-2.5 py-1 h-auto rounded-full border-[1.5px] whitespace-nowrap shadow-none ${
                            form.status === "Approved" ? "bg-green-50 text-[#228b22] border-green-200 hover:bg-green-100 dark:bg-green-500/10 dark:border-green-500/20" :
                            form.status === "Rejected" ? "bg-red-50 text-[#ff0000] border-red-200 hover:bg-red-100 dark:bg-red-500/10 dark:border-red-500/20 dark:text-[#ff0000]" :
                            "bg-[#C2410C] text-white border-transparent shadow-sm"
                          }`}
                          style={form.status !== "Approved" && form.status !== "Rejected" ? { backgroundColor: "#C2410C", color: "white" } : {}}
                        >
                          {getDisplayStatus(form.status, form.branch).toUpperCase()}
                        </Badge>
                        {(form.unreadDiscussionCount ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black bg-[#942392] text-white">
                            <MessageSquare className="w-2.5 h-2.5" />
                            {form.unreadDiscussionCount} New
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="py-20 text-center flex flex-col items-center gap-4 animate-in fade-in zoom-in duration-500">
              <div className="w-20 h-20 rounded-[32px] bg-muted/30 flex items-center justify-center border-2 border-dashed border-border/50 group hover:border-[#942392]/30 transition-colors">
                <FileText className="h-10 w-10 text-foreground/30 group-hover:text-[#942392]/30 transition-colors" />
              </div>
              <div className="space-y-1 print:space-y-1.5">
                <p className="text-xs font-black text-foreground uppercase tracking-widest">
                  {activeTab === "pending" ? "No Pending Applications" : activeTab === "approved" ? "No Approved Applications" : activeTab === "rejected" ? "No Rejected Applications" : "No Leave Registry Found"}
                </p>
                <p className="text-[8px] print:text-[13px] font-medium text-foreground italic">
                  {activeTab === "pending" ? "All your applications have been processed" : activeTab === "approved" ? "No applications approved yet" : activeTab === "rejected" ? "No applications rejected" : "You haven't submitted any leave applications yet"}
                </p>
              </div>
              {activeTab === "history" && (
                <Button
                  variant="outline"
                  onClick={() => navigate("/leave/apply")}
                  className="mt-2 rounded-xl border-[#942392] text-[#942392] hover:bg-[#942392]/5 font-black text-[8px] print:text-[13px] uppercase tracking-widest"
                >
                  Start New Application
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Leave Form Dialog (Print/PDF View) */}
      <Dialog open={!!selectedForm} onOpenChange={(open) => !open && setSelectedForm(null)}>
        <DialogContent
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            const el = e.currentTarget as HTMLElement;
            el.focus({ preventScroll: true });
            el.scrollTop = 0;
          }}
          className="max-w-3xl max-h-[90vh] overflow-y-auto border-none shadow-2xl rounded-[32px] p-0 safe-area-bottom"
        >
          {selectedForm && (
            <>
              <div className="p-6 bg-gradient-to-br from-[#942392] to-[#a855f7] text-white print:hidden">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-3 text-white text-xl font-black tracking-tight">
                    <FileText className="h-6 w-6" />
                    Leave Application Form
                  </DialogTitle>
                  <DialogDescription className="text-white/80 font-bold uppercase text-[8px] print:text-[13px] tracking-widest">
                    Your Personal Registry • ID: {selectedForm.id}
                  </DialogDescription>
                </DialogHeader>
              </div>

              <div id="leave-form-print" className="p-4 sm:p-8 print:p-0 space-y-6 print:space-y-0">
                <div className="leave-print-sheet rounded-[24px] border border-border/50 p-6 sm:p-8 space-y-6 print:space-y-0 bg-card shadow-sm print:shadow-none print:rounded-none print:break-inside-avoid">
                  <div className="text-center border-b-2 border-foreground/50 dark:border-purple-500/50 pb-4 print:border-[#111] print:pb-3">
                    <h2 className="text-2xl print:text-[30px] print:leading-tight font-black tracking-tighter print:tracking-tight text-foreground dark:text-purple-400">RAYHAR GROUP</h2>
                    <p className="text-[10px] print:text-[13px] font-black print:font-bold tracking-[0.2em] print:tracking-[0.38em] uppercase opacity-60 print:opacity-100 print:text-[#666] print:mt-1 dark:text-purple-300">Permohonan Cuti Kakitangan</p>
                  </div>

                  <div className="space-y-4 print:space-y-0">
                    <div className="flex items-center gap-2 print:mb-4">
                      <User className="w-4 h-4 text-[#942392] print:hidden" />
                      <h3 className="text-[10px] print:text-[12px] font-black print:font-extrabold uppercase tracking-[0.1em] print:tracking-[0.15em]">Maklumat Kakitangan</h3>
                    </div>

                    <div className="grid grid-cols-2 gap-4 print:gap-y-5 print:gap-x-8 text-xs font-bold">
                      <div className="space-y-1 print:space-y-1">
                        <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Nama Penuh</span>
                        <p className="break-words font-bold print:font-normal print:text-[12.5px]">{formatPrintText(selectedForm.employee)}</p>
                      </div>
                      <div className="space-y-1 print:space-y-1">
                        <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Cawangan</span>
                        <p className="font-bold print:font-normal print:text-[12.5px]">{formatBranchName(selectedForm.branch)}</p>
                      </div>
                      <div className="space-y-1 print:space-y-1">
                        <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">No. Telefon</span>
                        <p className="font-bold print:font-normal print:text-[12.5px] text-foreground">{selectedForm.phone || (selectedForm as any).applicant_phone || "-"}</p>
                      </div>
                      <div className="space-y-1 print:space-y-1">
                        <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Jenis Cuti</span>
                        <p className="font-bold print:font-normal print:text-[12.5px]">{selectedForm.type}</p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4 print:space-y-8">
                    <div className="grid grid-cols-2 gap-4 print:gap-x-8 text-xs font-bold">
                      {!(selectedForm.type === "Replacement Leave" || selectedForm.type === "Cuti Ganti") && (
                      <div className="space-y-2 print:space-y-1">
                        <p className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Sebab / Tujuan</p>
                        <div className="rounded-[16px] border border-border/40 print:border-none print:border-0 print:border-transparent print:bg-transparent p-4 font-bold print:font-normal text-foreground bg-muted/10 text-xs print:text-[12.5px] leading-relaxed whitespace-pre-wrap break-words min-h-[50px] print:min-h-0 max-h-[100px] overflow-y-auto print:max-h-none print:overflow-visible print:p-0">
                          {formatPrintText(getCleanReason(selectedForm.reason) || "-")}
                        </div>
                      </div>
                      )}
                      <div className="space-y-1 col-start-2">
                        <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Status</span>
                        <div className={`font-black print:font-bold uppercase print:normal-case print:text-[12.5px] print:text-[#111] ${
                          selectedForm.status === "Rejected" ? "text-[#ff0000]" :
                          selectedForm.status === "Approved" ? "text-emerald-600" :
                          "text-[#942392]"
                        }`}>
                          {getDisplayStatus(selectedForm.status, selectedForm.branch)}
                          <LeaveStatusDecisionBy
                            status={selectedForm.status}
                            approvalHistory={selectedForm.approvalHistory}
                            approverRole={selectedForm.approverRole}
                            branch={selectedForm.branch}
                            department={selectedForm.department}
                          />
                        </div>
                      </div>
                    </div>

                    {!(selectedForm.type === "Replacement Leave" || selectedForm.type === "Cuti Ganti") ? (
                      <div className={`grid ${
                        (selectedForm.type === "Unpaid Leave" || selectedForm.type === "Cuti Tanpa Gaji")
                          ? "grid-cols-3"
                          : "grid-cols-2 sm:grid-cols-4 print:grid-cols-4"
                      } gap-4 print:gap-x-6 text-xs font-bold`}>
                        <div className="space-y-1 print:space-y-1">
                          <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Dari</span>
                          <p className="font-bold print:font-normal print:text-[12.5px] text-foreground">{formatDisplayDate(selectedForm.from)}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1">
                          <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Hingga</span>
                          <p className="font-bold print:font-normal print:text-[12.5px] text-foreground">{formatDisplayDate(selectedForm.to)}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1">
                          <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Bilangan Hari</span>
                          <p className="font-bold print:font-normal print:text-[12.5px] text-foreground">
                            {formatLeaveDays(selectedForm.days)} Days
                            {getLeaveSessionLabel(selectedForm) ? (
                              <span className="block text-[10px] text-[#942392] font-black">{getLeaveSessionLabel(selectedForm)}</span>
                            ) : null}
                          </p>
                        </div>
                        {!(selectedForm.type === "Unpaid Leave" || selectedForm.type === "Cuti Tanpa Gaji") && (
                          <div className="space-y-1 print:space-y-1">
                            <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Baki Layak</span>
                            <p className="font-bold print:font-normal print:text-[12.5px] text-foreground">
                              {selectedForm.balance !== undefined && selectedForm.balance !== null
                                ? `${formatNullableLeaveDays(selectedForm.balance)} Days`
                                : "-"}
                            </p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between p-3 bg-muted/30 rounded-[20px] border border-border/50">
                        <span className="text-[10px] print:text-[13px] font-black uppercase text-slate-950 dark:text-slate-50 tracking-wider pl-2">Jumlah Hari Cuti Ganti</span>
                        <div className="text-center bg-white dark:bg-slate-900 rounded-[14px] border border-border/50 px-6 py-1.5 shadow-sm flex flex-col justify-center">
                          <p className="text-[9px] print:text-[13px] uppercase font-black text-[#942392]">Days</p>
                          <p className="font-black text-lg text-[#942392] leading-none mt-0.5">{formatLeaveDays(selectedForm.days)}</p>
                        </div>
                      </div>
                    )}

                    <HalfDayScheduleNotice
                      request={selectedForm}
                      perspective="employee"
                      canVerify={false}
                    />
                  </div>

                   {/* Conditional Fields: Cuti Ganti */}
                  {(selectedForm.type === "Replacement Leave" || selectedForm.type === "Cuti Ganti") && (() => {
                    const rows = parseCutiGantiRows(
                      selectedForm.reason,
                      selectedForm.cutiGantiTarikh,
                      selectedForm.cutiGantiHari,
                      selectedForm.cutiGantiJam
                    );
                    return (
                      <div className="space-y-3">
                        <p className="text-[10px] print:text-[13px] font-black uppercase text-blue-600 opacity-80 tracking-widest px-1">Butiran Cuti Ganti</p>
                        <div className="border border-blue-500/20 rounded-[20px] overflow-hidden bg-blue-500/5">
                          <Table>
                            <TableHeader>
                              <TableRow className="bg-blue-500/10 hover:bg-blue-500/10 border-b border-blue-500/20">
                                <TableHead className="py-2.5 px-4 text-[10px] print:text-[13px]">Tarikh Cuti</TableHead>
                                <TableHead className="py-2.5 px-4 text-[10px] print:text-[13px]">Tarikh/Hari Cuti Ganti</TableHead>
                                <TableHead className="py-2.5 px-4 text-[10px] print:text-[13px]">Keterangan / Tugasan</TableHead>
                                <TableHead className="py-2.5 px-4 text-[10px] print:text-[13px] text-right">Jam Bekerja</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody className="divide-y divide-blue-500/10 font-bold text-foreground/80">
                              {rows.map((row, idx) => {
                                let actualHours: number | null = null;
                                let hasCalculated = false;
                                if (selectedForm.replacementValidations && selectedForm.replacementValidations.length > 0) {
                                  const val = selectedForm.replacementValidations.find((v: any) => {
                                    const valDateStr = String(v.replacement_date).substring(0, 10);
                                    let rowDateStr = row.tarikhGanti;
                                    if (rowDateStr.includes("/")) {
                                       const parts = rowDateStr.split("/");
                                       if (parts.length === 3) {
                                          rowDateStr = `${parts[2]}-${parts[1]}-${parts[0]}`;
                                       }
                                    }
                                    return valDateStr === rowDateStr;
                                  });
                                  if (val) {
                                    if (val.validation_status === "Passed" || val.validation_status === "Validated" || val.validation_status === "Failed" || val.validation_status === "Completed" || (val.actual_hours !== null && val.actual_hours > 0)) {
                                      actualHours = val.actual_hours;
                                      hasCalculated = true;
                                    }
                                  }
                                }
                                return (
                                <TableRow key={idx} className="hover:bg-blue-500/5">
                                  <TableCell className="py-2 px-4">{row.tarikhCuti || "-"}</TableCell>
                                  <TableCell className="py-2 px-4">{row.tarikhGanti || "-"}</TableCell>
                                  <TableCell className="py-2 px-4 whitespace-normal break-words max-w-[200px] text-[9px] print:text-[13px] text-blue-900/80 font-medium">{row.keterangan || "-"}</TableCell>
                                  <TableCell className="py-2 px-4 text-right">{hasCalculated ? `${actualHours} Jam` : "-- Jam"}</TableCell>
                                </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Conditional Fields: Cuti Tanpa Gaji */}
                  {(selectedForm.type === "Unpaid Leave" || selectedForm.type === "Cuti Tanpa Gaji") && (
                    <div className="grid grid-cols-2 gap-4 print:gap-y-6 print:gap-x-8 text-[8px] print:text-[13px] p-4 print:px-0">
                      <div>
                        <p className="uppercase font-black text-slate-950 dark:text-slate-50">No. Tel H/P</p>
                        <p className="font-black mt-0.5">{selectedForm.cutiTanpaGajiPhone || "-"}</p>
                      </div>
                      <div>
                        <p className="uppercase font-black text-slate-950 dark:text-slate-50">Tandatangan</p>
                        <p className="font-black mt-0.5 text-slate-950 dark:text-slate-50 flex items-center gap-1.5">
                          {selectedForm.cutiTanpaGajiSignature ? (
                            "✓ DISAHKAN"
                          ) : (
                            "TIADA PENGESAHAN"
                          )}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Conditional Fields: Cuti Sakit (MC) */}
                  {/* Conditional Fields: Cuti Sakit (MC) */}
                  {(selectedForm.type === "Sick Leave" || selectedForm.type === "Cuti Sakit") && (
                    <div className="p-4 bg-purple-500/10 border border-purple-500/20 rounded-[16px] flex items-center justify-between group print:hidden">
                      <div className="flex items-center gap-3">
                        <FileText className="w-5 h-5 text-[#942392]" />
                        <span className="text-[10px] print:text-[13px] font-black text-[#942392] uppercase tracking-widest">MC Attachment</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <TooltipProvider delayDuration={200}>
                          {selectedForm.mcFileUrl && (
                            <>
                              {/* View File button */}
                              <a
                                href={sanitizeUrl(getMcAttachmentUrl(selectedForm.mcFileUrl) || safeFileUrl(selectedForm.mcFileUrl, "about:blank"))}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-center h-8 px-4 text-[10px] print:text-[13px] font-black uppercase tracking-widest bg-[#942392] text-white rounded-md hover:bg-[#5e0080] transition-colors shadow-sm"
                              >
                                View File
                              </a>
                              {/* Download icon with tooltip */}
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    onClick={(e) => handleDownloadMCFile(e, selectedForm)}
                                    className="flex items-center justify-center h-8 w-8 rounded-md border border-[#942392]/20 text-[#942392] hover:bg-[#942392] hover:text-white transition-colors"
                                  >
                                    <Download className="w-4 h-4" />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent side="top">
                                  <p className="text-xs font-bold">Download File</p>
                                </TooltipContent>
                              </Tooltip>
                            </>
                          )}
                        </TooltipProvider>
                      </div>
                    </div>
                  )}


                  <div className="hidden print:block border-t border-[#111]" />

                  {/* Waris Section */}
                  <div className="pt-4 border-t border-border/50 print:border-t-0 print:pt-0 space-y-4 print:space-y-0">
                    <div className="flex items-center gap-2 print:mb-4">
                      <PhoneCall className="w-4 h-4 text-rose-500 print:hidden" />
                      <h3 className="text-[10px] print:text-[12px] font-black print:font-extrabold uppercase tracking-[0.1em] print:tracking-[0.15em]">Maklumat Waris (Kecemasan)</h3>
                    </div>
                    <div className="grid grid-cols-2 gap-4 print:gap-y-5 print:gap-x-8">
                      <div className="space-y-1 print:space-y-1">
                        <span className="text-[10px] print:text-[11px] print:normal-case font-black print:font-bold text-slate-950 dark:text-slate-50 uppercase">Nama</span>
                        <p className="text-xs print:text-[12.5px] font-bold print:font-normal truncate">{formatPrintText(selectedForm.warisNama)}</p>
                      </div>
                      <div className="space-y-1 print:space-y-1">
                        <span className="text-[10px] print:text-[11px] print:normal-case font-black print:font-bold text-slate-950 dark:text-slate-50 uppercase">Hubungan</span>
                        <p className="text-xs print:text-[12.5px] font-bold print:font-normal truncate">{formatPrintText(selectedForm.warisHubungan)}</p>
                      </div>
                      <div className="space-y-1 print:space-y-1">
                        <span className="text-[10px] print:text-[11px] print:normal-case font-black print:font-bold text-slate-950 dark:text-slate-50 uppercase">No. Telefon</span>
                        <p className="text-xs print:text-[12.5px] font-bold print:font-normal text-foreground">{selectedForm.warisPhone}</p>
                      </div>
                      <div className="space-y-1 print:space-y-1">
                        <span className="text-[10px] print:text-[11px] print:normal-case font-black print:font-bold text-slate-950 dark:text-slate-50 uppercase">Alamat</span>
                        <p className="text-xs print:text-[12.5px] font-bold print:font-normal break-words leading-relaxed">{formatPrintText(selectedForm.warisAlamat)}</p>
                      </div>
                    </div>
                  </div>

                  <div className="hidden print:block border-t border-[#111]" />

                  {/* Approval History Timeline (Vertical Flow) */}
                  <div className="space-y-4 print:space-y-0 pt-4 border-t border-border/50 print:border-t-0 print:pt-0">
                    <ApprovalHistoryTimeline 
                      status={selectedForm.status} 
                      approverRole={selectedForm.approverRole || "HR Admin"} 
                      approvalHistory={selectedForm.approvalHistory}
                      branch={selectedForm.branch || "HQ"} 
                      department={selectedForm.department || ""}
                      pendingApproverName={selectedForm.pending_approver_name}
                    />
                    
                    {/* Render remarks below the timeline if they exist */}
                    {selectedForm.approvalHistory && selectedForm.approvalHistory.length > 0 && selectedForm.approvalHistory.some(h => h.remarks) && (
                      <div className="mt-4 space-y-2">
                        {selectedForm.approvalHistory.filter(h => h.remarks).map((history, idx) => (
                          <div key={idx} className="bg-muted/30 rounded-xl p-3 border border-border/40">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="text-[10px] print:text-[13px] font-black text-foreground/70">
                                Remark by {history.approver_name || history.approver_id}
                              </span>
                              <span className="text-[10px] print:text-[13px] font-black text-foreground/50">
                                {new Date(history.created_at).toLocaleDateString('ms-MY')}
                              </span>
                            </div>
                            <p className="text-[8px] print:text-[13px] italic text-foreground bg-white/50 dark:bg-black/20 p-2 rounded-lg mt-1">
                              "{history.remarks}"
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Leave Discussion (Separate from Approval Comments) */}
                  <LeaveDiscussionCard
                    leaveRequest={selectedForm}
                    role="employee"
                    onMarkedRead={(leaveId) => {
                      setForms((prev) =>
                        prev.some((f) => f.id === leaveId && (f.unreadDiscussionCount ?? 0) > 0)
                          ? prev.map((f) => (f.id === leaveId ? { ...f, unreadDiscussionCount: 0 } : f))
                          : prev
                      );
                    }}
                  />

                  <div className="hidden print:grid grid-cols-2 gap-12 pt-6 text-center">
                    <div className="border-t border-[#111] pt-2">
                      <p className="text-[12px] font-bold uppercase">Tandatangan Kakitangan</p>
                    </div>
                    <div className="border-t border-[#111] pt-2">
                      <p className="text-[12px] font-bold uppercase">Kelulusan Pengurus / HR</p>
                    </div>
                  </div>

                  <p className="hidden print:block text-[11px] text-center italic text-[#444]">
                    Borang ini sah digunakan sebagai bukti rasmi cuti kakitangan setelah mendapat kelulusan pihak pengurusan.
                  </p>

                  <p className="text-[8px] print:text-[13px] text-center italic text-muted-foreground pt-4 print:hidden">
                    Borang ini sah digunakan sebagai bukti rasmi cuti kakitangan setelah mendapat kelulusan pihak pengurusan.
                  </p>

                  <div className="pt-4 flex justify-end gap-3 print:hidden">
                    <Button
                      type="button"
                      variant="outline"
                      className="gap-2 border-[#942392] text-[#942392] hover:bg-[#942392]/5 rounded-xl font-black text-[8px] print:text-[13px] uppercase tracking-widest px-6"
                      disabled={isPrinting}
                      onClick={async () => {
                        setIsPrinting(true);
                        try {
                          const originalTitle = document.title;
                          const empName = selectedForm?.employee || (selectedForm as any)?.name || userName || "UNKNOWN";
                          const branchCode = selectedForm?.branch || userBranch || "HQ";
                          document.title = `LEAVE REQUEST ( ${empName.toUpperCase()} - ${branchCode.toUpperCase()} )`;
                          if (selectedForm?.mcFileUrl && !isPdfUrl(selectedForm.mcFileUrl) && !mcBlobUrl) {
                            const directUrl = getMcAttachmentUrl(selectedForm.mcFileUrl);
                            const fallbackUrl = safeFileUrl(selectedForm.mcFileUrl);
                            const loaded = await preloadImage(directUrl, fallbackUrl);
                            if (loaded) {
                              setMcBlobUrl(loaded);
                            }
                            await new Promise((r) => setTimeout(r, 300));
                          }
                          window.print();
                          setTimeout(() => { document.title = originalTitle; }, 500);
                        } finally {
                          setIsPrinting(false);
                        }
                      }}
                    >
                      {isPrinting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                      {isPrinting ? "Preparing..." : "Export to PDF"}
                    </Button>
                  </div>
                </div>
              </div>
            {/* Print-only MC Document Page */}
                  {(selectedForm.type === "Sick Leave" || selectedForm.type === "Cuti Sakit") && selectedForm.mcFileUrl && (
                    <div 
                      className="h-0 overflow-hidden opacity-0 print:h-auto print:opacity-100 print:overflow-visible break-before-page w-full print:pt-6 print:border-2 print:border-black print:p-6 print:mt-6"
                      style={{
                        pageBreakBefore: "always",
                        breakBefore: "page",
                        pageBreakInside: "avoid",
                        breakInside: "avoid"
                      }}
                    >
                      <div className="text-center mb-6">
                        <h2 className="text-xl font-bold uppercase tracking-widest text-black border-b-2 border-black inline-block pb-2">MC DOCUMENT</h2>
                      </div>
                      {isPdfUrl(selectedForm.mcFileUrl) ? (
                        <div className="p-8 border-2 border-slate-300 rounded-xl text-center my-6 space-y-3 bg-slate-50/50">
                          <FileText className="w-12 h-12 mx-auto text-[#942392]" />
                          <p className="font-black text-sm uppercase text-slate-800 tracking-wider">Lampiran Sijil Cuti Sakit (Format PDF)</p>
                          <p className="text-xs text-slate-600 font-mono break-all">{selectedForm.mcFileUrl.split('/').pop()}</p>
                          <p className="text-xs text-slate-500 italic mt-2">Dokumen ini telah dilampirkan dalam format PDF. Sila guna butang &quot;View File&quot; atau &quot;Download File&quot; dalam portal untuk melihat fail asal.</p>
                        </div>
                      ) : (
                        <div className="w-full flex items-center justify-center max-h-[750px]">
                          <img 
                            src={sanitizeUrl(mcBlobUrl || getMcAttachmentUrl(selectedForm.mcFileUrl) || safeFileUrl(selectedForm.mcFileUrl, "about:blank"))} 
                            alt="MC Attachment" 
                            className="max-w-full max-h-[750px] object-contain block mx-auto"
                            onError={(e) => {
                              const currentSrc = e.currentTarget.src;
                              if (currentSrc.includes('supabase.co')) {
                                e.currentTarget.src = sanitizeUrl(safeFileUrl(selectedForm.mcFileUrl, "about:blank"));
                              }
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}




