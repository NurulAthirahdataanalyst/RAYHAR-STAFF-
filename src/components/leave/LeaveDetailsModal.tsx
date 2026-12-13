import { sanitizeUrl, safeFileUrl, downloadUploadedFile, getMcAttachmentUrl, preloadImage, isPdfUrl } from '@/utils/security';
import { formatBranchName } from '@/utils/branchUtils';
import React, { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useRole, normalizeRole } from "@/contexts/RoleContext";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ApprovalHistoryTimeline, LeaveStatusDecisionBy } from "@/components/leave/ApprovalHistoryTimeline";
import { LeaveDiscussionCard } from "@/components/leave/LeaveDiscussionCard";
import { HalfDayScheduleNotice } from "@/components/leave/HalfDayScheduleNotice";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FileText, Printer, PhoneCall, Clock, Check, X, Download, Loader2, User } from "lucide-react";
import { parseCutiGantiRows, getCleanReason } from "@/lib/leaveStorage";
import { API_BASE_URL } from "@/config/api";
import { canUserActOnLeaveStage } from "@/utils/leaveDiscussionPermissions";
import {
  formatLeaveDays,
  formatNullableLeaveDays,
  getLeaveSessionLabel,
  isExpiredPendingLeave,
  ensureAutoRejectApprovalHistory,
} from "@/utils/leaveFormat";

const formatRole = (role: string) => {
  if (!role) return "APPROVER";
  const map: Record<string, string> = {
    assure_leader: "ASSURE LEADER",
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
  if (key.includes("assure")) return "ASSURE LEADER";
  return map[key] || role.replace(/_/g, ' ').toUpperCase();
};

const formatApproverRole = (role: string, department?: string, branch?: string) => {
  if (!role) return "APPROVER";
  const normalized = role.toLowerCase().trim();
  if (normalized === "assure_leader" || normalized.includes("assure")) {
    return "ASSURE LEADER";
  }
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

const ADMIN_VIEW_ROLES = ["hr_admin", "branch_leader", "managing_director", "operation_manager", "finance_manager", "head_of_department", "assure_leader"];

interface LeaveDetailsModalProps {
  selectedRequest: any;
  onClose: () => void;
  role: string;
  onApprove?: (id: number, currentStatus: string) => void;
  onReject?: (id: number, currentStatus: string) => void;
  onMarkedRead?: (leaveId: number) => void;
}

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

export function LeaveDetailsModal({ selectedRequest, onClose, role, onApprove, onReject, onMarkedRead }: LeaveDetailsModalProps) {
  const { user } = useAuth();
  const { userId, roleName, userBranch, userDepartment } = useRole();
  const current_user_id = String(userId || user?.user_id || user?.id || "").trim();
  const current_employee_id = String(user?.employee_id || user?.user_id || user?.id || userId || "").trim();

  const reqCreatedBy = String(selectedRequest?.created_by || selectedRequest?.createdBy || selectedRequest?.userId || selectedRequest?.user_id || "").trim().toLowerCase();
  const reqEmployeeId = String(selectedRequest?.employee_id || selectedRequest?.employeeId || selectedRequest?.userId || selectedRequest?.user_id || "").trim().toLowerCase();
  const reqUserId = String(selectedRequest?.userId || selectedRequest?.user_id || "").trim().toLowerCase();

  const currentUid = current_user_id.toLowerCase();
  const currentEid = current_employee_id.toLowerCase();

  const isOwnRequest = Boolean(
    (currentUid && (currentUid === reqCreatedBy || currentUid === reqEmployeeId || currentUid === reqUserId)) ||
    (currentEid && (currentEid === reqEmployeeId || currentEid === reqCreatedBy || currentEid === reqUserId))
  );

  const rawReqStatus = String(selectedRequest?.status || "").trim();
  const reqStartDate = selectedRequest?.from || selectedRequest?.start_date;
  const expiredPending = isExpiredPendingLeave(rawReqStatus, reqStartDate);
  const reqStatus = expiredPending ? "Rejected" : rawReqStatus;
  const effectiveApprovalHistory = expiredPending
    ? ensureAutoRejectApprovalHistory(
        selectedRequest?.approvalHistory || selectedRequest?.approval_history,
        rawReqStatus
      )
    : selectedRequest?.approvalHistory || selectedRequest?.approval_history || [];

  const canModalApprove =
    !isOwnRequest &&
    !expiredPending &&
    canUserActOnLeaveStage({
      userRole: role,
      userRoleName: roleName,
      userBranch,
      userDepartment,
      reqStatus,
      reqBranch: selectedRequest?.branch,
      reqDepartment: selectedRequest?.department,
    });
  const [bakiLayak, setBakiLayak] = useState<number | string>('-');
  const [mcBlobUrl, setMcBlobUrl] = useState<string | null>(null);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    if (selectedRequest?.mcFileUrl) {
      const url = getMcAttachmentUrl(selectedRequest.mcFileUrl);
      const fallback = safeFileUrl(selectedRequest.mcFileUrl);
      if (url) {
        preloadImage(url, fallback).then((blobUrl) => {
          if (active && blobUrl) {
            setMcBlobUrl(blobUrl);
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

  useEffect(() => {
    if (selectedRequest) {
      const typeUpper = (selectedRequest.type || "").toUpperCase();
      let reqBal: number | string | undefined = selectedRequest.balance;
      
      if (reqBal === undefined || reqBal === null) {
        if (['ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN'].includes(typeUpper)) {
          reqBal = selectedRequest.annual_leave_balance;
        } else if (['SICK LEAVE', 'MEDICAL LEAVE', 'CUTI SAKIT'].includes(typeUpper)) {
          reqBal = selectedRequest.medical_leave_balance;
        } else if (['REPLACEMENT LEAVE', 'CUTI GANTI'].includes(typeUpper)) {
          reqBal = selectedRequest.replacement_leave_balance;
        }
      }

      if (reqBal !== undefined && reqBal !== null) {
        setBakiLayak(reqBal);
      } else {
        setBakiLayak("-");
      }

      const userId = selectedRequest.userId || selectedRequest.user_id || "";
      if (userId) {
        fetch(`${API_BASE_URL}/api/profiles/${encodeURIComponent(userId)}/leave-balance`)
          .then(res => res.json())
          .then(data => {
            const balances = data.balances || (data.data ? {
              annual: data.data.annual?.balance,
              medical: data.data.medical?.balance,
              replacement: data.data.replacement?.balance
            } : null);

            if (balances) {
              let balanceToDisplay: string | number = "-";
              
              if (['ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN'].includes(typeUpper)) {
                balanceToDisplay = balances.annual ?? "-";
              } else if (['SICK LEAVE', 'MEDICAL LEAVE', 'CUTI SAKIT'].includes(typeUpper)) {
                balanceToDisplay = balances.medical ?? "-";
              } else if (['REPLACEMENT LEAVE', 'CUTI GANTI'].includes(typeUpper)) {
                balanceToDisplay = balances.replacement ?? "-";
              } else {
                balanceToDisplay = balances.annual ?? "-";
              }
              
              setBakiLayak(balanceToDisplay);
            }
          })
          .catch(err => console.error("Error fetching balance:", err));
      }
    }
  }, [selectedRequest]);

  return (
    <Dialog open={!!selectedRequest} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          const el = e.currentTarget as HTMLElement;
          el.focus({ preventScroll: true });
          el.scrollTop = 0;
        }}
        className="max-w-4xl w-[calc(100vw-1.5rem)] sm:w-[95vw] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-2.5rem)] sm:max-h-[90vh] overflow-y-auto border-none shadow-2xl rounded-2xl sm:rounded-[32px] p-0 safe-area-bottom"
      >
        {selectedRequest && (
          <>
            <div className="px-4 py-3.5 pr-11 sm:p-6 bg-gradient-to-br from-[#942392] to-[#a855f7] text-white print:hidden">
              <DialogHeader className="text-left space-y-1">
                <DialogTitle className="flex items-center gap-2.5 sm:gap-3 text-white text-base sm:text-xl font-black tracking-tight">
                  <FileText className="h-5 w-5 sm:h-6 sm:w-6 shrink-0" />
                  Leave Application Detail
                </DialogTitle>
                <DialogDescription className="text-white/80 font-bold uppercase text-[9px] sm:text-[10px] print:text-[13px] tracking-widest">
                  HR Approval Registry • ID: {selectedRequest.id}
                </DialogDescription>
              </DialogHeader>
            </div>

            <div id="leave-form-print" className="p-3 sm:p-6 print:p-0 space-y-3 sm:space-y-4">
              <div className="leave-print-sheet rounded-2xl sm:rounded-[24px] border border-border/50 p-3.5 sm:p-6 space-y-4 print:space-y-0 bg-card shadow-sm">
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
                      <p className="break-words font-bold print:font-normal print:text-[12.5px]">{formatPrintText(selectedRequest.employee || (selectedRequest as any).full_name)}</p>
                    </div>
                    <div className="space-y-1 print:space-y-1">
                      <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Cawangan</span>
                      <p className="font-bold print:font-normal print:text-[12.5px]">{formatBranchName(selectedRequest.branch)}</p>
                    </div>
                    <div className="space-y-1 print:space-y-1">
                      <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">No. Telefon</span>
                      <p className="font-bold print:font-normal print:text-[12.5px] text-foreground">{selectedRequest.phone || (selectedRequest as any).applicant_phone || "-"}</p>
                    </div>
                    <div className="space-y-1 print:space-y-1">
                      <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Jenis Cuti</span>
                      <p className="font-bold print:font-normal print:text-[12.5px]">{selectedRequest.type}</p>
                    </div>
                  </div>
                </div>

                <div className="space-y-4 print:space-y-8">
                  <div className="grid grid-cols-2 gap-4 print:gap-x-8 text-xs font-bold">
                    {!(selectedRequest.type === "Replacement Leave" || selectedRequest.type === "Cuti Ganti") && (
                    <div className="space-y-2 print:space-y-1">
                      <p className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Sebab / Tujuan</p>
                      <div className="rounded-[16px] border border-border/40 print:border-none print:border-0 print:border-transparent print:bg-transparent p-4 font-bold print:font-normal text-foreground bg-muted/10 text-xs print:text-[12.5px] leading-relaxed whitespace-pre-wrap break-words min-h-[50px] print:min-h-0 print:p-0">
                        {formatPrintText(getCleanReason(selectedRequest.reason) || "-")}
                      </div>
                    </div>
                    )}
                    <div className="space-y-1 col-start-2">
                      <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Status</span>
                      <div className={`font-black print:font-bold uppercase print:normal-case print:text-[12.5px] print:text-[#111] ${
                        reqStatus === "Rejected" ? "text-rose-600" :
                        reqStatus === "Approved" ? "text-emerald-600" :
                        "text-amber-600 dark:text-amber-400"
                      }`}>
                        {getDisplayStatus(reqStatus, selectedRequest.branch, selectedRequest.companyName)}
                        <LeaveStatusDecisionBy
                          status={reqStatus}
                          approvalHistory={effectiveApprovalHistory}
                          approverRole={selectedRequest.approverRole}
                          branch={selectedRequest.branch}
                          department={selectedRequest.department}
                        />
                      </div>
                    </div>
                  </div>

                  {!(selectedRequest.type === "Replacement Leave" || selectedRequest.type === "Cuti Ganti") ? (
                    <div className={`grid ${(selectedRequest.type === "Unpaid Leave" || selectedRequest.type === "Cuti Tanpa Gaji") ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4 print:grid-cols-4"} gap-4 print:gap-x-6 text-xs font-bold`}>
                      <div className="space-y-1 print:space-y-1">
                        <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Dari</span>
                        <p className="font-bold print:font-normal print:text-[12.5px] text-foreground">{formatDisplayDate(selectedRequest.from)}</p>
                      </div>
                      <div className="space-y-1 print:space-y-1">
                        <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Hingga</span>
                        <p className="font-bold print:font-normal print:text-[12.5px] text-foreground">{formatDisplayDate(selectedRequest.to)}</p>
                      </div>
                      <div className="space-y-1 print:space-y-1">
                        <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Bilangan Hari</span>
                        <p className="font-bold print:font-normal print:text-[12.5px] text-foreground">
                          {formatLeaveDays(selectedRequest.days)} Days
                          {getLeaveSessionLabel(selectedRequest) ? (
                            <span className="block text-[10px] text-[#942392] font-black">{getLeaveSessionLabel(selectedRequest)}</span>
                          ) : null}
                        </p>
                      </div>
                      {!(selectedRequest.type === "Unpaid Leave" || selectedRequest.type === "Cuti Tanpa Gaji") && (
                        <div className="space-y-1 print:space-y-1">
                          <span className="text-[9px] print:text-[11px] print:normal-case uppercase font-black print:font-bold text-slate-950 dark:text-slate-50">Baki Layak</span>
                          <p className="font-bold print:font-normal print:text-[12.5px] text-foreground">
                            {bakiLayak !== '-'
                              ? `${formatNullableLeaveDays(bakiLayak)} Days`
                              : selectedRequest.balance !== undefined && selectedRequest.balance !== null
                                ? `${formatNullableLeaveDays(selectedRequest.balance)} Days`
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
                        <p className="font-black text-lg text-[#942392] leading-none mt-0.5">{formatLeaveDays(selectedRequest.days)}</p>
                      </div>
                    </div>
                  )}

                  <HalfDayScheduleNotice
                    request={selectedRequest}
                    perspective={isOwnRequest ? "employee" : "admin"}
                    canVerify={!isOwnRequest && ADMIN_VIEW_ROLES.includes(normalizeRole(role))}
                    actorId={current_user_id}
                    actorRole={role}
                  />
                </div>


                {(selectedRequest.type === "Replacement Leave" || selectedRequest.type === "Cuti Ganti") && (() => {
                  const rows = parseCutiGantiRows(
                    selectedRequest.reason,
                    selectedRequest.cutiGantiTarikh,
                    selectedRequest.cutiGantiHari,
                    selectedRequest.cutiGantiJam
                  );
                  return (
                    <div className="space-y-3">
                      <p className="text-[10px] print:text-[13px] font-black uppercase text-blue-600 opacity-80 tracking-widest px-1">Butiran Cuti Ganti</p>
                      <div className="border border-blue-500/20 rounded-[20px] overflow-x-auto bg-blue-500/5">
                        <Table>
                          <TableHeader>
                            <TableRow className="bg-blue-500/10 hover:bg-blue-500/10 border-b border-blue-500/20">
                              <TableHead className="py-2.5 px-4 text-[8px] print:text-[13px]">Tarikh Cuti</TableHead>
                              <TableHead className="py-2.5 px-4 text-[8px] print:text-[13px]">Tarikh/Hari Cuti Ganti</TableHead>
                              <TableHead className="py-2.5 px-4 text-[8px] print:text-[13px]">Keterangan / Tugasan</TableHead>
                              <TableHead className="py-2.5 px-4 text-[8px] print:text-[13px] text-right">Jam Bekerja</TableHead>
                              <TableHead className="py-2.5 px-4 text-[8px] print:text-[13px] text-center">Status</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody className="divide-y divide-blue-500/10 font-bold text-foreground/80">
                            {rows.map((row, idx) => {
                              const validation = selectedRequest.replacementValidations?.find(
                                (v: any) => {
                                  const repDate = new Date(v.replacement_date).toISOString().split('T')[0];
                                  return repDate === row.tarikhGanti;
                                }
                              );
                              
                              let statusBadge = null;
                              if (validation) {
                                if (
                                  validation.validation_status === 'Pending' ||
                                  validation.validation_status === 'Awaiting Replacement Date' ||
                                  validation.validation_status === 'Waiting for Replacement Date'
                                ) {
                                  statusBadge = <Badge variant="outline" className="bg-yellow-50 text-yellow-700 border-yellow-200">{validation.validation_status === 'Pending' ? 'Pending' : 'Awaiting Replacement Date'}</Badge>;
                                } else if (validation.validation_status === 'Passed' || validation.validation_status === 'Validated') {
                                  statusBadge = <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">Passed</Badge>;
                                } else if (validation.validation_status === 'Cancelled') {
                                  statusBadge = <Badge variant="outline" className="bg-slate-50 text-slate-600 border-slate-200">Cancelled</Badge>;
                                } else {
                                  statusBadge = <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">Failed</Badge>;
                                }
                              } else {
                                statusBadge = <Badge variant="outline" className="opacity-50">N/A</Badge>;
                              }

                              return (
                                <TableRow key={idx} className="hover:bg-blue-500/5">
                                  <TableCell className="py-2 px-4">{row.tarikhCuti || "-"}</TableCell>
                                  <TableCell className="py-2 px-4">{row.tarikhGanti || "-"}</TableCell>
                                  <TableCell className="py-2 px-4 whitespace-normal break-words max-w-[200px] text-[9px] print:text-[13px] text-blue-900/80 font-medium">{row.keterangan || "-"}</TableCell>
                                  <TableCell className="py-2 px-4 text-right">
                                    {validation?.actual_hours !== undefined && validation.actual_hours !== null ? (
                                      <span className="font-bold text-blue-600">{Number(validation.actual_hours).toFixed(1)} / {row.jamGanti || 4} Jam</span>
                                    ) : (
                                      <span>{row.jamGanti || 0} Jam</span>
                                    )}
                                  </TableCell>
                                  <TableCell className="py-2 px-4 text-center">
                                    {statusBadge}
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    </div>
                  );
                })()}

                {(selectedRequest.type === "Unpaid Leave" || selectedRequest.type === "Cuti Tanpa Gaji") && (
                  <div className="grid grid-cols-2 gap-4 print:gap-y-6 print:gap-x-8 text-[8px] print:text-[13px] p-4 print:px-0">
                    <div>
                      <p className="uppercase font-black text-slate-950 dark:text-slate-50">No. Tel H/P</p>
                      <p className="font-black mt-0.5">{selectedRequest.cutiTanpaGajiPhone || "-"}</p>
                    </div>
                    <div>
                      <p className="uppercase font-black text-slate-950 dark:text-slate-50">Tandatangan</p>
                      <p className="font-black mt-0.5 text-slate-950 dark:text-slate-50 flex items-center gap-1.5">
                        {selectedRequest.cutiTanpaGajiSignature ? (
                          "✓ DISAHKAN"
                        ) : (
                          "TIADA PENGESAHAN"
                        )}
                      </p>
                    </div>
                  </div>
                )}

                {(selectedRequest.type === "Sick Leave" || selectedRequest.type === "Cuti Sakit") && selectedRequest.mcFileUrl && (
                  <div className="p-4 bg-purple-500/10 border border-purple-500/20 rounded-[16px] flex items-center justify-between group print:hidden">
                    <div className="flex items-center gap-3">
                      <FileText className="w-5 h-5 text-[#942392]" />
                      <span className="text-[10px] print:text-[13px] font-black text-[#942392] uppercase tracking-widest">MC Attachment</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <a
                        href={sanitizeUrl(getMcAttachmentUrl(selectedRequest.mcFileUrl) || safeFileUrl(selectedRequest.mcFileUrl, "about:blank"))}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[10px] print:text-[13px] font-black uppercase tracking-widest bg-[#942392] text-white px-4 py-2 rounded-xl hover:bg-[#5e0080] transition-colors shadow-lg"
                      >
                        View File
                      </a>
                      <button
                        onClick={async (e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          try {
                            const empName = selectedRequest.employee || selectedRequest.full_name || "UNKNOWN";
                            const branchName = selectedRequest.branch || "HQ";
                            const leaveType = selectedRequest.type || "MC";
                            
                            let originalExt = "pdf";
                            if (selectedRequest.mcFileUrl) {
                              const match = selectedRequest.mcFileUrl.match(/\.([a-zA-Z0-9]+)$/);
                              if (match) {
                                originalExt = match[1];
                              }
                            }
                            const filename = `${empName} - ${branchName} - ${leaveType}.${originalExt}`;
                            
                            await downloadUploadedFile(selectedRequest.mcFileUrl, filename);
                          } catch (err) {
                            import("react-hot-toast").then(({ toast }) => toast.error("Failed to download file"));
                          }
                        }}
                        className="flex items-center justify-center gap-1.5 h-8 px-3 rounded-md border border-[#942392]/20 text-[#942392] hover:bg-[#942392] hover:text-white transition-colors"
                        title="Download File"
                      >
                        <Download className="w-4 h-4" />
                        <span className="text-[10px] font-bold uppercase tracking-wider hidden sm:inline-block">Download File</span>
                      </button>
                    </div>
                  </div>
                )}

                {ADMIN_VIEW_ROLES.includes(normalizeRole(role)) && (
                  <>
                    <div className="hidden print:block border-t border-[#111]" />
                    <div className="pt-4 border-t border-border/50 print:border-t-0 print:pt-0 space-y-4 print:space-y-0">
                      <div className="flex items-center gap-2 print:mb-4">
                        <PhoneCall className="w-4 h-4 text-rose-500 print:hidden" />
                        <h3 className="text-[10px] print:text-[12px] font-black print:font-extrabold uppercase tracking-[0.1em] print:tracking-[0.15em]">Maklumat Waris (Kecemasan)</h3>
                      </div>
                      <div className="grid grid-cols-2 gap-4 print:gap-y-5 print:gap-x-8">
                        <div className="space-y-1 print:space-y-1">
                          <span className="text-[10px] print:text-[11px] print:normal-case font-black print:font-bold text-slate-950 dark:text-slate-50 uppercase">Nama</span>
                          <p className="text-xs print:text-[12.5px] font-bold print:font-normal truncate">{formatPrintText(selectedRequest.warisNama)}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1">
                          <span className="text-[10px] print:text-[11px] print:normal-case font-black print:font-bold text-slate-950 dark:text-slate-50 uppercase">Hubungan</span>
                          <p className="text-xs print:text-[12.5px] font-bold print:font-normal truncate">{formatPrintText(selectedRequest.warisHubungan)}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1">
                          <span className="text-[10px] print:text-[11px] print:normal-case font-black print:font-bold text-slate-950 dark:text-slate-50 uppercase">No. Telefon</span>
                          <p className="text-xs print:text-[12.5px] font-bold print:font-normal text-foreground">{selectedRequest.warisPhone}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1">
                          <span className="text-[10px] print:text-[11px] print:normal-case font-black print:font-bold text-slate-950 dark:text-slate-50 uppercase">Alamat</span>
                          <p className="text-xs print:text-[12.5px] font-bold print:font-normal break-words leading-relaxed">{formatPrintText(selectedRequest.warisAlamat)}</p>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                <div className="hidden print:block border-t border-[#111]" />

                {/* Approval History Timeline (Vertical Flow) */}
                <div className="space-y-4 print:space-y-0 pt-4 border-t border-border/50 print:border-t-0 print:pt-0">
                  <ApprovalHistoryTimeline 
                    status={reqStatus} 
                    approverRole={selectedRequest.approverRole || (effectiveApprovalHistory.length > 0 ? effectiveApprovalHistory[effectiveApprovalHistory.length - 1].approver_role : "")} 
                    approvalHistory={effectiveApprovalHistory}
                    branch={selectedRequest.branch || "HQ"} 
                    department={selectedRequest.department || ""}
                    pendingApproverName={selectedRequest.pendingApproverName || selectedRequest.pending_approver_name}
                  />
                  
                  {/* Render remarks below the timeline if they exist */}
                  {effectiveApprovalHistory.length > 0 && effectiveApprovalHistory.some((h: any) => h.remarks) && (
                    <div className="mt-4 space-y-2">
                      {effectiveApprovalHistory.filter((h: any) => h.remarks).map((history: any, idx: number) => {
                        const isSys =
                          String(history.approver_id || history.approver_name || "")
                            .trim()
                            .toUpperCase() === "SYSTEM";
                        return (
                          <div key={idx} className="bg-muted/30 rounded-xl p-3 border border-border/40">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="text-[10px] print:text-[13px] font-black text-foreground/70">
                                {isSys ? "System Auto-Rejection" : `Remark by ${history.approver_name || history.approver_id}`}
                              </span>
                              <span className="text-[10px] print:text-[13px] font-black text-foreground/50">
                                {history.created_at ? new Date(history.created_at).toLocaleDateString('ms-MY') : ""}
                              </span>
                            </div>
                            <p className="text-[8px] print:text-[13px] italic text-foreground bg-white/50 dark:bg-black/20 p-2 rounded-lg mt-1">
                              "{history.remarks}"
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Leave Discussion (Separate from Approval Comments) */}
                <LeaveDiscussionCard
                  leaveRequest={selectedRequest}
                  role={role}
                  onMarkedRead={onMarkedRead}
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

                <div className="pt-5 mt-2 border-t border-border/50 flex flex-wrap items-center justify-end gap-3 print:hidden">
                  {onApprove && canModalApprove && (
                    <Button
                      type="button"
                      className="group h-10 gap-2 bg-emerald-600 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:bg-emerald-700 hover:from-emerald-500 hover:to-emerald-600 text-white rounded-xl font-black text-[11px] uppercase tracking-wider px-5 shadow-md shadow-emerald-600/20 hover:shadow-lg hover:shadow-emerald-600/30 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-all duration-200 cursor-pointer"
                      onClick={() => onApprove(selectedRequest.id || selectedRequest.leave_id, selectedRequest.status)}
                    >
                      <Check className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" strokeWidth={3} />
                      Approve Leave
                    </Button>
                  )}
                  {onReject && canModalApprove && (
                    <Button
                      type="button"
                      variant="destructive"
                      className="group h-10 gap-2 border-2 border-red-300 dark:border-red-800/70 bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 hover:bg-red-600 hover:text-white hover:border-red-600 dark:hover:bg-red-600 dark:hover:text-white rounded-xl font-black text-[11px] uppercase tracking-wider px-5 shadow-xs hover:shadow-md hover:shadow-red-600/25 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-all duration-200 cursor-pointer"
                      onClick={() => onReject(selectedRequest.id || selectedRequest.leave_id, selectedRequest.status)}
                    >
                      <X className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" strokeWidth={3} />
                      Reject Leave
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isPrinting}
                    className="group h-10 gap-2 border-2 border-[#942392]/35 bg-[#942392]/5 text-[#942392] dark:text-[#f3a8f1] hover:bg-[#942392] hover:text-white hover:border-[#942392] rounded-xl font-black text-[11px] print:text-[13px] uppercase tracking-wider px-5 shadow-xs hover:shadow-md hover:shadow-[#942392]/25 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-all duration-200 cursor-pointer disabled:opacity-60 disabled:pointer-events-none"
                    onClick={async () => {
                      setIsPrinting(true);
                      try {
                        const originalTitle = document.title;
                        const empName = selectedRequest.employee || selectedRequest.name || "UNKNOWN";
                        const branch = selectedRequest.branch || selectedRequest.branch_code || "HQ";
                        document.title = `LEAVE REQUEST ( ${empName.toUpperCase()} - ${branch.toUpperCase()} )`;

                        if (selectedRequest.mcFileUrl && !isPdfUrl(selectedRequest.mcFileUrl) && !mcBlobUrl) {
                          const directUrl = getMcAttachmentUrl(selectedRequest.mcFileUrl);
                          const fallbackUrl = safeFileUrl(selectedRequest.mcFileUrl);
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
                    {isPrinting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />}
                    {isPrinting ? "Preparing..." : "Print Form"}
                  </Button>
                </div>
              </div>
              {/* Print-only MC Document Page */}
                {(selectedRequest.type === "Sick Leave" || selectedRequest.type === "Cuti Sakit") && selectedRequest.mcFileUrl && (
                  <div 
                    className="opacity-0 h-0 w-0 overflow-hidden absolute print:static print:opacity-100 print:h-auto print:w-full print:break-before-page print:pt-6 print:border-2 print:border-black print:p-6 print:mt-6 print:overflow-visible"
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
                    {isPdfUrl(selectedRequest.mcFileUrl) ? (
                      <div className="p-8 border-2 border-slate-300 rounded-xl text-center my-6 space-y-3 bg-slate-50/50">
                        <FileText className="w-12 h-12 mx-auto text-[#942392]" />
                        <p className="font-black text-sm uppercase text-slate-800 tracking-wider">Lampiran Sijil Cuti Sakit (Format PDF)</p>
                        <p className="text-xs text-slate-600 font-mono break-all">{selectedRequest.mcFileUrl.split('/').pop()}</p>
                        <p className="text-xs text-slate-500 italic mt-2">Dokumen ini telah dilampirkan dalam format PDF. Sila guna butang &quot;View File&quot; atau &quot;Download File&quot; dalam portal untuk melihat fail asal.</p>
                      </div>
                    ) : (
                      <div className="w-full flex items-center justify-center max-h-[750px]">
                        <img 
                          src={sanitizeUrl(mcBlobUrl || getMcAttachmentUrl(selectedRequest.mcFileUrl) || safeFileUrl(selectedRequest.mcFileUrl, "about:blank"))} 
                          alt="MC Attachment" 
                          className="max-w-full max-h-[750px] object-contain block mx-auto"
                          onError={(e) => {
                            const currentSrc = e.currentTarget.src;
                            if (currentSrc.includes('supabase.co')) {
                              e.currentTarget.src = sanitizeUrl(safeFileUrl(selectedRequest.mcFileUrl, "about:blank"));
                            }
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
                
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

