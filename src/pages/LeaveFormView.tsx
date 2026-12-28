import { safeFileUrl, getMcAttachmentUrl, preloadImage, isPdfUrl } from '@/utils/security';
import { useEffect, useRef, useState } from "react";
import { useLeaveFormPrint } from "@/hooks/useLeaveFormPrint";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { LeaveDiscussionCard } from "@/components/leave/LeaveDiscussionCard";
import { LeaveFormPrintSheet } from "@/components/leave/LeaveFormPrintSheet";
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
import { FileText, Printer, Loader2, ArrowLeft, Eye, Calendar, MapPin, Check, X, Upload, MessageSquare, Download } from "lucide-react";
import { useRole } from "@/contexts/RoleContext";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";

import PageActions from "@/components/layout/PageActions";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { API_BASE_URL } from "../config/api";
import {
  getLeaveFormFileName,
  leaveTypeLabels,
  type LeaveType,
} from "@/lib/leaveStorage";
import {
  formatLeaveDays,
  formatLeavePdfTitle,
  getCompactSessionBadge,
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
  const { activeCompany } = useCompany();
  const [forms, setForms] = useState<LeaveForm[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedForm, setSelectedForm] = useState<LeaveForm | null>(null);
  const [activeTab, setActiveTab] = useState<FormTabFilter>("pending");
  const [mcBlobUrl, setMcBlobUrl] = useState<string | null>(null);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const printRef = useRef<HTMLDivElement>(null);
  const printTitleRef = useRef<string>("LEAVE REQUEST");

  const handlePrint = useLeaveFormPrint({
    contentRef: printRef,
    getDocumentTitle: () => printTitleRef.current,
  });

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
  }, [userId, activeCompany?.id]);

  const fetchForms = async () => {
    if (!userId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const companyParam = activeCompany?.id
        ? `&companyId=${encodeURIComponent(String(activeCompany.id))}`
        : "";
      const response = await fetch(
        `${API_BASE_URL}/api/leave-requests?userId=${encodeURIComponent(userId)}&viewerId=${encodeURIComponent(userId)}${companyParam}`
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
          branch_name: request.branch_name || "",
          company_name: request.company_name || "",
          company_type: request.company_type || "",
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
              className="w-full sm:w-auto"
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

      <Card className="no-card-anim border-none shadow-[0_20px_50px_rgba(0,0,0,0.04)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.2)] bg-card/80 backdrop-blur-md rounded-[24px] sm:rounded-[32px] overflow-hidden">
        <CardContent className="p-0">
          <div className="px-4 sm:px-6 pt-3 sm:pt-4 border-b border-gray-200 dark:border-slate-800 bg-white/50 dark:bg-slate-900/50 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-3 sm:gap-4">
            <div className="flex items-stretch gap-2 sm:gap-6 overflow-x-auto w-full sm:w-auto sm:-mb-px relative z-10 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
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
                  className={`group inline-flex items-center justify-center w-auto sm:w-[155px] flex-shrink-0 h-10 sm:h-11 pb-2.5 sm:pb-3 px-3 sm:px-2 text-xs sm:text-sm font-black uppercase tracking-widest transition-colors border-b-[3px] whitespace-nowrap ${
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
          className="max-w-4xl max-h-[90vh] overflow-y-auto border-none shadow-2xl rounded-[32px] p-0 safe-area-bottom"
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

              <LeaveFormPrintSheet
                request={selectedForm}
                employeeName={selectedForm.employee || (selectedForm as any).name || userName}
                branchCode={selectedForm.branch || userBranch || "HQ"}
                department={selectedForm.department || ""}
                phone={selectedForm.phone || (selectedForm as any).applicant_phone}
                rootId="leave-form-print"
                rootRef={printRef}
                rootClassName="p-3 sm:p-6 print:p-0 space-y-3 sm:space-y-4"
                halfDayPerspective="employee"
                canVerifyHalfDay={false}
                replacementValidationMode="hoursOnly"
                mcBlobUrl={mcBlobUrl}
                afterApprovalHistory={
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
                }
                bottomAction={
                  <div className="pt-4 flex justify-end gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      className="gap-2 border-[#942392] text-[#942392] hover:bg-[#942392]/5 rounded-xl font-black text-[8px] print:text-[13px] uppercase tracking-widest px-6"
                      disabled={isPrinting}
                      onClick={async () => {
                        setIsPrinting(true);
                        try {
                          const empName =
                            selectedForm?.employee ||
                            (selectedForm as any)?.name ||
                            userName ||
                            "UNKNOWN";
                          const branchCode = selectedForm?.branch || userBranch || "HQ";
                          const branchName =
                            (selectedForm as any)?.branchName ||
                            (selectedForm as any)?.branch_name ||
                            "";
                          printTitleRef.current = formatLeavePdfTitle(empName, branchCode, branchName);
                          if (selectedForm?.mcFileUrl && !isPdfUrl(selectedForm.mcFileUrl) && !mcBlobUrl) {
                            const directUrl = getMcAttachmentUrl(selectedForm.mcFileUrl);
                            const fallbackUrl = safeFileUrl(selectedForm.mcFileUrl);
                            const loaded = await preloadImage(directUrl, fallbackUrl);
                            if (loaded) {
                              setMcBlobUrl(loaded);
                            }
                            await new Promise((r) => setTimeout(r, 300));
                          }
                          handlePrint();
                        } finally {
                          setIsPrinting(false);
                        }
                      }}
                    >
                      {isPrinting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                      {isPrinting ? "Preparing..." : "Export to PDF"}
                    </Button>
                  </div>
                }
              />
                
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}




