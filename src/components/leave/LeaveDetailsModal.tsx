import { safeFileUrl, getMcAttachmentUrl, preloadImage, isPdfUrl } from '@/utils/security';
import React, { useEffect, useRef, useState } from "react";
import { useLeaveFormPrint } from "@/hooks/useLeaveFormPrint";
import { useAuth } from "@/contexts/AuthContext";
import { useRole, normalizeRole } from "@/contexts/RoleContext";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { LeaveDiscussionCard } from "@/components/leave/LeaveDiscussionCard";
import { LeaveFormPrintSheet } from "@/components/leave/LeaveFormPrintSheet";
import { Button } from "@/components/ui/button";
import { FileText, Printer, Check, X, Loader2 } from "lucide-react";
import { API_BASE_URL } from "@/config/api";
import { canUserActOnLeaveStage } from "@/utils/leaveDiscussionPermissions";
import {
  formatLeavePdfTitle,
  isExpiredPendingLeave,
} from "@/utils/leaveFormat";

const ADMIN_VIEW_ROLES = ["hr_admin", "branch_leader", "managing_director", "operation_manager", "finance_manager", "head_of_department", "assure_leader"];

interface LeaveDetailsModalProps {
  selectedRequest: any;
  onClose: () => void;
  role: string;
  onApprove?: (id: number, currentStatus: string) => void;
  onReject?: (id: number, currentStatus: string) => void;
  onMarkedRead?: (leaveId: number) => void;
}

export function LeaveDetailsModal({ selectedRequest, onClose, role, onApprove, onReject, onMarkedRead }: LeaveDetailsModalProps) {
  const { user } = useAuth();
  const { userId, roleName, userBranch, userDepartment, scopeType } = useRole();
  const { activeCompany } = useCompany();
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

  const canModalApprove =
    !isOwnRequest &&
    !expiredPending &&
    canUserActOnLeaveStage({
      userRole: role,
      userRoleName: roleName,
      userBranch,
      userDepartment,
      userScopeType: scopeType,
      isCrossCompanyApprover:
        Array.isArray((user as any)?.approval_company_ids) &&
        (user as any).approval_company_ids
          .map((v: any) => Number(v))
          .includes(Number(activeCompany?.id || selectedRequest?.companyId || 0)),
      reqStatus,
      reqBranch: selectedRequest?.branch,
      reqDepartment: selectedRequest?.department,
    });
  const [bakiLayak, setBakiLayak] = useState<number | string>('-');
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

            <LeaveFormPrintSheet
              request={selectedRequest}
              employeeName={selectedRequest.employee || (selectedRequest as any).full_name}
              branchCode={selectedRequest.branch || selectedRequest.branch_code || "HQ"}
              department={selectedRequest.department || ""}
              phone={selectedRequest.phone || (selectedRequest as any).applicant_phone}
              rootId="leave-form-print"
              rootRef={printRef}
              rootClassName="p-3 sm:p-6 print:p-0 space-y-3 sm:space-y-4"
              balanceOverride={bakiLayak}
              halfDayPerspective={isOwnRequest ? "employee" : "admin"}
              canVerifyHalfDay={!isOwnRequest && ADMIN_VIEW_ROLES.includes(normalizeRole(role))}
              halfDayActorId={current_user_id}
              halfDayActorRole={role}
              replacementValidationMode="hoursAndStatus"
              mcBlobUrl={mcBlobUrl}
              afterApprovalHistory={
                <LeaveDiscussionCard
                  leaveRequest={selectedRequest}
                  role={role}
                  onMarkedRead={onMarkedRead}
                />
              }
              bottomAction={
                <div className="pt-5 mt-2 border-t border-border/50 flex flex-wrap items-center justify-end gap-3">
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
  );
}

