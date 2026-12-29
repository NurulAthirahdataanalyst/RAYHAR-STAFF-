import { safeFileUrl, getMcAttachmentUrl, preloadImage, isPdfUrl } from '@/utils/security';
import { useRole } from "@/contexts/RoleContext";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import { useState, useEffect, useRef } from "react";
import { useLeaveFormPrint } from "@/hooks/useLeaveFormPrint";
import { API_BASE_URL } from "@/config/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Users, CalendarClock, CalendarX2, Building2, FileText, Printer, MessageSquare, X, RotateCcw } from 'lucide-react';

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { TableScrollTopButton } from "@/components/shared/TableScrollTopButton";
import { LeaveDiscussionCard } from "@/components/leave/LeaveDiscussionCard";
import { LeaveFormPrintSheet } from "@/components/leave/LeaveFormPrintSheet";
import {
  formatLeaveBalance,
  formatLeaveDays,
  formatLeavePdfTitle,
  getCompactSessionBadge,
  isExpiredPendingLeave,
  matchesLeaveSearchQuery,
  resolveEffectiveLeaveStatus,
  ensureAutoRejectApprovalHistory,
} from "@/utils/leaveFormat";

const formatDate = (value: string) => (value ? value.slice(0, 10) : "");
const teamLeaveRequestsCache = new Map<string, any[]>();

export default function TeamLeaveRequests() {
  const { role, roleName, scopeType, userId, userBranch, userDepartment, hasPermission, loading: roleLoading } = useRole();
  const { activeCompany, loading: companyLoading } = useCompany();
  const cacheKey = `${activeCompany?.id || 1}:${userId || ""}:${role || ""}:${scopeType || ""}:${userBranch || ""}:${userDepartment || ""}`;
  const cachedInitial = teamLeaveRequestsCache.get(cacheKey);
  const hasLoadedRef = useRef<boolean>(Boolean(cachedInitial));
  const [loading, setLoading] = useState<boolean>(() => !cachedInitial);
  const [leaveRequests, setLeaveRequests] = useState<any[]>(() => cachedInitial || []);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedLeaveType, setSelectedLeaveType] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [selectedRequest, setSelectedRequest] = useState<any | null>(null);
  const [mcBlobUrl, setMcBlobUrl] = useState<string | null>(null);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const tableRef = useRef<HTMLTableElement>(null);
  const printRef = useRef<HTMLDivElement>(null);
  const printTitleRef = useRef<string>("LEAVE REQUEST");

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedLeaveType, statusFilter, itemsPerPage, activeCompany?.id]);

  const handlePrint = useLeaveFormPrint({
    contentRef: printRef,
    getDocumentTitle: () => printTitleRef.current,
  });

  useEffect(() => {
    let active = true;
    if (selectedRequest?.mcFileUrl && !isPdfUrl(selectedRequest.mcFileUrl)) {
      const url = getMcAttachmentUrl(selectedRequest.mcFileUrl);
      const fallback = safeFileUrl(selectedRequest.mcFileUrl);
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
  }, [selectedRequest?.mcFileUrl]);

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

  useEffect(() => {
    if (roleLoading || companyLoading) return;
    const controller = new AbortController();
    const cached = teamLeaveRequestsCache.get(cacheKey);
    if (cached) {
      setLeaveRequests(cached);
      setLoading(false);
      hasLoadedRef.current = true;
    }

    const fetchRequests = async () => {
      if (!hasLoadedRef.current && !cached) {
        setLoading(true);
      }
      try {
        const normRoleToken = String(role || "").toLowerCase().trim().replace(/\s+/g, "_");
        const isAllCompanyAccess =
          [
            "hr_admin",
            "hr",
            "admin",
            "managing_director",
            "md",
            "operation_manager",
            "finance_manager",
            "assure_leader",
            "general_manager",
            "gm",
            "administrative_assistant",
            "superadmin",
          ].includes(normRoleToken) ||
          scopeType === "Parent Group Data" ||
          scopeType === "Company Staff Data" ||
          (typeof hasPermission === "function" &&
            (hasPermission("leave.approval") || hasPermission("leave.team_requests")) &&
            scopeType !== "Branch Data Only" &&
            scopeType !== "Department Data Only" &&
            normRoleToken !== "branch_leader" &&
            normRoleToken !== "head_of_department");
        const params = new URLSearchParams({
          role: role || "",
          roleName: roleName || "",
          branch: isAllCompanyAccess ? "" : (userBranch || ""),
          department: isAllCompanyAccess ? "" : (userDepartment || ""),
          company_id: String(activeCompany?.id || 1),
          viewerId: userId || "",
          scope_type: scopeType || "",
        });

        const response = await fetch(`${API_BASE_URL}/api/leave-requests?${params}`, {
          signal: controller.signal,
          headers: {
            'x-company-id': String(activeCompany?.id || 1),
            ...(userId ? { 'x-operator-id': userId } : {}),
            ...(scopeType ? { 'x-user-scope': encodeURIComponent(scopeType) } : {}),
          }
        });
        const data = await response.json();

        if (!controller.signal.aborted && data.success) {
          // Filter by activeCompany (unless assure_leader whose active company is resolved server-side)
          const currentCompanyId = activeCompany?.id || 1;
          const isAssureViewer = normRoleToken.includes("assure");
          let filtered = (data.leaveRequests || []).filter((r: any) => {
            if (isAssureViewer) return true;
            const bUpper = String(r.branch || "").toUpperCase();
            const cId = r.company_id || (bUpper.startsWith('RV') ? 3 : bUpper === 'RAYRENT' ? 2 : 1);
            return cId === currentCompanyId;
          });
          // For HOD with Department Data Only scope, normalize department comparison instead of strict ===
          if (role === 'head_of_department' && scopeType === 'Department Data Only' && userDepartment) {
            const normDept = (v?: string) =>
              String(v || "").trim().replace(/\s+department$/i, "").trim().toLowerCase();
            const myDept = normDept(userDepartment);
            const currentUid = String(userId || "").trim().toLowerCase();
            filtered = filtered.filter((r: any) => {
              const rUid = String(r.user_id || "").trim().toLowerCase();
              if (currentUid && rUid === currentUid) return true;
              if (normDept(r.department) === myDept) return true;
              const hist = Array.isArray(r.approval_history) ? r.approval_history : [];
              if (currentUid && hist.some((h: any) => String(h.approver_id || "").trim().toLowerCase() === currentUid)) return true;
              return String(r.status || "").trim().toLowerCase().startsWith("pending");
            });
          }
          
          const formatted = filtered.map((request: any) => {
            const rawStatus = request.status || "Pending HOD";
            const expired = isExpiredPendingLeave(rawStatus, request.start_date);
            const effectiveStatus = resolveEffectiveLeaveStatus(rawStatus, request.start_date, "Pending HOD");
            const effectiveHistory = expired
              ? ensureAutoRejectApprovalHistory(request.approval_history, rawStatus)
              : (request.approval_history || []);

            return {
            id: request.leave_id,
            employee: request.full_name || request.user_id,
            user_id: request.user_id,
            created_by: request.created_by || request.user_id,
            employee_id: request.employee_id || request.user_id,
            branch: request.branch || "HQ",
            branch_name: request.branch_name || "",
            company_name: request.company_name || (request.branch === "RAYRENT" ? "RayRent" : "Rayhar Travels"),
            company_type: request.company_type || "",
            department: request.department || "N/A",
            type: request.leave_type,
            from: formatDate(request.start_date),
            to: formatDate(request.end_date),
            days: Number(request.days || 0),
            leaveSession: request.leave_session,
            startSession: request.start_session,
            endSession: request.end_session,
            balance: request.balance !== undefined && request.balance !== null ? Number(request.balance) : (request.annual_leave_balance !== undefined ? Number(request.annual_leave_balance) : undefined),
            reason: request.reason || "-",
            status: effectiveStatus,
            warisNama: request.waris_nama || "N/A",
            warisPhone: request.waris_phone || "N/A",
            warisAlamat: request.waris_alamat || "N/A",
            warisHubungan: request.waris_hubungan || "N/A",
            approverRole: request.approver_role,
            pendingApproverName: request.pending_approver_name,
            cutiGantiTarikh: request.cuti_ganti_tarikh ? formatDate(request.cuti_ganti_tarikh) : undefined,
            cutiGantiHari: request.cuti_ganti_hari,
            cutiGantiJam: request.cuti_ganti_jam,
            cutiTanpaGajiPhone: request.cuti_tanpa_gaji_phone,
            cutiTanpaGajiSignature: request.cuti_tanpa_gaji_signature,
            mcFileUrl: request.mc_file_url,
            approvalHistory: effectiveHistory,
            replacementValidations: request.replacement_validations || [],
            halfDayTracking: request.half_day_tracking || [],
            workflowSteps: request.workflow_steps || [],
            discussionCount: Number(request.discussion_count || 0),
            unreadDiscussionCount: Number(request.unread_discussion_count || 0),
          };
          });

          teamLeaveRequestsCache.set(cacheKey, formatted);
          hasLoadedRef.current = true;
          setLeaveRequests(formatted);
        }
      } catch (error: any) {
        if (error?.name !== "AbortError") {
          console.error("Error fetching team leave requests:", error);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchRequests();
    return () => controller.abort();
  }, [cacheKey, role, roleName, scopeType, userId, userBranch, userDepartment, roleLoading, companyLoading, activeCompany?.id]);

  // Calculate metrics (overall team totals, independent of table filters)
  const pendingCount = leaveRequests.filter(r => r.status?.startsWith("Pending")).length;
  const approvedCount = leaveRequests.filter(r => r.status === "Approved").length;
  const rejectedCount = leaveRequests.filter(r => r.status === "Rejected").length;

  const uniqueLeaveTypes = Array.from(new Set(leaveRequests.map((r) => r.type)))
    .filter(Boolean)
    .sort();

  const filteredList = leaveRequests.filter((r) => {
    if (!matchesLeaveSearchQuery(r, searchQuery)) return false;
    if (selectedLeaveType !== "all" && r.type !== selectedLeaveType) return false;
    if (statusFilter === "pending" && !r.status?.startsWith("Pending")) return false;
    if (statusFilter === "approved" && r.status !== "Approved") return false;
    if (statusFilter === "rejected" && r.status !== "Rejected") return false;
    return true;
  });

  const totalPages = Math.ceil(filteredList.length / itemsPerPage);
  const paginatedList = filteredList.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  return (
    <div className="min-h-screen bg-background">
      <div className="w-full py-6">
        <div className="flex flex-col md:flex-row justify-end items-start md:items-center mb-6 gap-4">
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline" className="text-sm font-medium border-primary/20 bg-primary/5">
              <Building2 className="w-4 h-4 mr-2 text-primary" />
              {role === 'hr_admin' ? 'All Branches' : userBranch || 'HQ'}
            </Badge>
            {role === 'head_of_department' && (
              <Badge variant="outline" className="text-sm font-medium border-primary/20 bg-primary/5">
                <Users className="w-4 h-4 mr-2 text-primary" />
                {userDepartment || 'All Departments'}
              </Badge>
            )}
          </div>
        </div>

        {/* Metrics */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
          <Card className="border-border shadow-sm">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-orange-500/10 flex items-center justify-center">
                <CalendarClock className="w-6 h-6 text-orange-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Pending Requests</p>
                <h3 className="text-3xl font-bold mt-1 text-orange-600 dark:text-orange-400">{pendingCount}</h3>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-border shadow-sm">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-green-500/10 flex items-center justify-center">
                <CalendarClock className="w-6 h-6 text-green-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Approved Leaves</p>
                <h3 className="text-3xl font-bold mt-1 text-green-600 dark:text-green-400">{approvedCount}</h3>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border shadow-sm">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-red-500/10 flex items-center justify-center">
                <CalendarX2 className="w-6 h-6 text-red-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Rejected Leaves</p>
                <h3 className="text-3xl font-bold mt-1 text-red-600 dark:text-red-400">{rejectedCount}</h3>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Table */}
        <Card className="no-card-anim border-border shadow-sm">
          <CardHeader className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
            <CardTitle>Team Leave Requests Log</CardTitle>
            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-foreground" />
                <Input
                  placeholder="Search employees or leave ID"
                  className="pl-8 pr-8 h-9 text-xs"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <Select value={selectedLeaveType} onValueChange={setSelectedLeaveType}>
                <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[150px] shrink-0 h-9 text-xs font-medium rounded-md bg-transparent">
                  <SelectValue placeholder="All Leave Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Leave Types</SelectItem>
                  {uniqueLeaveTypes.map((type) => (
                    <SelectItem key={type} value={type} className="text-xs">{type}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="flex-1 min-w-[100px] sm:flex-none sm:w-[130px] shrink-0 h-9 text-xs font-medium rounded-md bg-transparent">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Status</SelectItem>
                  <SelectItem value="pending" className="text-xs">Pending</SelectItem>
                  <SelectItem value="approved" className="text-xs">Approved</SelectItem>
                  <SelectItem value="rejected" className="text-xs">Rejected</SelectItem>
                </SelectContent>
              </Select>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 px-3 shrink-0 border-dashed text-xs cursor-pointer"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedLeaveType("all");
                  setStatusFilter("all");
                  setCurrentPage(1);
                }}
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                Reset
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="rounded-md border overflow-hidden">
              <div className="overflow-x-auto">
                <Table ref={tableRef}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Start Date</TableHead>
                      <TableHead>End Date</TableHead>
                      <TableHead>Days</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading && leaveRequests.length === 0 ? (
                      Array.from({ length: 6 }).map((_, idx) => (
                        <TableRow key={`skeleton-${idx}`}>
                          <TableCell>
                            <div className="space-y-1.5">
                              <Skeleton className={`h-4 ${idx % 2 === 0 ? "w-40" : "w-32"} rounded`} />
                              <Skeleton className="h-2.5 w-20 rounded" />
                            </div>
                          </TableCell>
                          <TableCell><Skeleton className="h-4 w-28 rounded" /></TableCell>
                          <TableCell><Skeleton className="h-4 w-24 rounded" /></TableCell>
                          <TableCell><Skeleton className="h-4 w-24 rounded" /></TableCell>
                          <TableCell><Skeleton className="h-4 w-16 rounded" /></TableCell>
                          <TableCell><Skeleton className="h-6 w-20 rounded-full" /></TableCell>
                        </TableRow>
                      ))
                    ) : paginatedList.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center py-8 text-foreground">
                          No team leave requests found.
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedList.map((req) => (
                        <TableRow 
                          key={req.id} 
                          className="cursor-pointer hover:bg-muted/50" 
                          onClick={() => setSelectedRequest(req)}
                        >
                          <TableCell className="font-medium">
                            <div>{req.employee}</div>
                            <div className="text-xs text-foreground">{req.user_id}</div>
                          </TableCell>
                          <TableCell>{req.type}</TableCell>
                          <TableCell>{req.from}</TableCell>
                          <TableCell>{req.to}</TableCell>
                          <TableCell>
                            <div className="inline-flex flex-col items-start gap-0.5">
                              <span className="font-semibold">{formatLeaveBalance(req.days)}</span>
                              {getCompactSessionBadge(req) && (
                                <span className="px-1.5 py-0 rounded bg-[#942392]/10 text-[#942392] text-xs font-semibold uppercase tracking-wider">
                                  {getCompactSessionBadge(req)}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col items-start gap-1">
                              <span className={`inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-normal text-center leading-tight max-w-[140px] ${
                                req.status === "Approved"
                                  ? "bg-green-50 text-green-600 border-green-200 dark:bg-green-500/10 dark:border-green-500/20"
                                  : req.status === "Rejected"
                                  ? "bg-red-50 text-[#ff0000] border-red-200 dark:bg-red-500/10 dark:border-red-500/20 dark:text-[#ff0000]"
                                  : "bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/20"
                              }`}>
                                {getDisplayStatus(req.status, req.branch, req.company_name)}
                              </span>
                              {(req.unreadDiscussionCount ?? 0) > 0 ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#942392] text-white shadow-2xs">
                                  <MessageSquare className="w-3 h-3" />
                                  {req.unreadDiscussionCount} New
                                </span>
                              ) : (req.discussionCount ?? 0) > 0 ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground border border-border/50">
                                  <MessageSquare className="w-3 h-3" />
                                  {req.discussionCount}
                                </span>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>

              {filteredList.length > 0 && (
                <div className="print:hidden flex flex-col sm:flex-row items-center justify-between p-4 border-t border-gray-100 dark:border-slate-800 gap-4 bg-slate-50/50 dark:bg-slate-900/50">
                  <div className="flex items-center gap-4 text-[10px] font-bold text-foreground uppercase tracking-widest">
                    <span>
                      TOTAL SHOWING {((currentPage - 1) * itemsPerPage) + 1} TO {Math.min(currentPage * itemsPerPage, filteredList.length)} OF {filteredList.length} ENTRIES
                    </span>
                    <div className="flex items-center gap-2">
                      <span>Show</span>
                      <Select
                        value={itemsPerPage.toString()}
                        onValueChange={(val) => {
                          setItemsPerPage(Number(val));
                          setCurrentPage(1);
                        }}
                      >
                        <SelectTrigger className="h-7 text-[10px] font-bold rounded border-border w-[60px]">
                          <SelectValue placeholder={itemsPerPage.toString()}>{itemsPerPage}</SelectValue>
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
                      onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                      disabled={currentPage === 1}
                    >
                      {"<"}
                    </Button>
                    <div className="flex items-center gap-1 overflow-x-auto max-w-[150px] sm:max-w-none scrollbar-hide">
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                        <Button
                          key={pageNum}
                          variant={currentPage === pageNum ? "default" : "outline"}
                          size="sm"
                          onClick={() => setCurrentPage(pageNum)}
                          className={`h-7 w-7 p-0 text-[10px] font-bold rounded ${
                            currentPage === pageNum
                              ? "bg-[#942392] text-white hover:bg-[#680082]"
                              : "text-foreground"
                          }`}
                        >
                          {pageNum}
                        </Button>
                      ))}
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-[10px] font-bold rounded"
                      onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
                      disabled={currentPage === totalPages || totalPages === 0}
                    >
                      {">"}
                    </Button>
                  </div>
                </div>
              )}
              <TableScrollTopButton entriesPerPage={itemsPerPage} threshold={50} tableRef={tableRef} />
            </div>
          </CardContent>
        </Card>

      </div>

      <Dialog open={!!selectedRequest} onOpenChange={(open) => !open && setSelectedRequest(null)}>
        <DialogContent
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            const el = e.currentTarget as HTMLElement;
            el.focus({ preventScroll: true });
            el.scrollTop = 0;
          }}
          className="max-w-3xl w-[calc(100vw-1.5rem)] sm:w-[95vw] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-2.5rem)] sm:max-h-[90vh] overflow-y-auto border-none shadow-2xl rounded-2xl sm:rounded-[32px] p-0 safe-area-bottom"
        >
          {selectedRequest && (
            <>
              <div className="px-4 py-3.5 pr-11 sm:p-6 bg-gradient-to-br from-[#942392] to-[#a855f7] text-white print:hidden">
                <DialogHeader className="text-left space-y-1">
                  <DialogTitle className="flex items-center gap-2.5 sm:gap-3 text-white text-base sm:text-xl font-bold tracking-tight">
                    <FileText className="h-5 w-5 sm:h-6 sm:w-6 shrink-0" />
                    Leave Application Detail
                  </DialogTitle>
                  <DialogDescription className="text-white/80 font-bold uppercase text-[9px] sm:text-[10px] print:text-[13px] tracking-widest">
                    HR Approval Registry • ID: {selectedRequest.id}
                  </DialogDescription>
                </DialogHeader>
              </div>

              <LeaveFormPrintSheet
                request={selectedRequest}
                employeeName={selectedRequest.employee}
                branchCode={selectedRequest.branch || "HQ"}
                department={selectedRequest.department || ""}
                phone={selectedRequest.phone || (selectedRequest as any).applicant_phone}
                rootId="leave-form-print"
                rootRef={printRef}
                rootClassName="p-3 sm:p-6 print:p-0 space-y-3 sm:space-y-4"
                halfDayPerspective="admin"
                canVerifyHalfDay={false}
                mcBlobUrl={mcBlobUrl}
                afterApprovalHistory={
                  <LeaveDiscussionCard
                    leaveRequest={selectedRequest}
                    role={role}
                    onMarkedRead={(leaveId) => {
                      setLeaveRequests((prev) =>
                        prev.map((r) => (r.id === leaveId ? { ...r, unreadDiscussionCount: 0 } : r))
                      );
                    }}
                  />
                }
                bottomAction={
                  <div className="pt-5 mt-2 border-t border-border/50 flex justify-end gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isPrinting}
                      className="group h-10 gap-2 border-2 border-[#942392]/35 bg-[#942392]/5 text-[#942392] dark:text-[#f3a8f1] hover:bg-[#942392] hover:text-white hover:border-[#942392] rounded-xl font-black text-[11px] print:text-[13px] uppercase tracking-wider px-5 shadow-xs hover:shadow-md hover:shadow-[#942392]/25 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-all duration-200 cursor-pointer disabled:opacity-60 disabled:pointer-events-none"
                      onClick={async () => {
                        setIsPrinting(true);
                        try {
                          const empName =
                            selectedRequest.employee ||
                            selectedRequest.full_name ||
                            selectedRequest.name ||
                            "UNKNOWN";
                          const branch =
                            selectedRequest.branch ||
                            selectedRequest.branch_code ||
                            "HQ";
                          const branchName =
                            selectedRequest.branchName ||
                            selectedRequest.branch_name ||
                            "";
                          printTitleRef.current = formatLeavePdfTitle(empName, branch, branchName);
                          if (selectedRequest.mcFileUrl && !isPdfUrl(selectedRequest.mcFileUrl) && !mcBlobUrl) {
                            const directUrl = getMcAttachmentUrl(selectedRequest.mcFileUrl);
                            const fallbackUrl = safeFileUrl(selectedRequest.mcFileUrl);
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
                      {isPrinting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />}
                      {isPrinting ? "Preparing..." : "Print Form"}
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
