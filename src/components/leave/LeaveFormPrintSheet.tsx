import React from "react";
import { Download, FileText, PhoneCall, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApprovalHistoryTimeline, LeaveStatusDecisionBy } from "@/components/leave/ApprovalHistoryTimeline";
import { HalfDayScheduleNotice } from "@/components/leave/HalfDayScheduleNotice";
import { parseCutiGantiRows, getCleanReason } from "@/lib/leaveStorage";
import { formatBranchName } from "@/utils/branchUtils";
import {
  downloadUploadedFile,
  getMcAttachmentUrl,
  isPdfUrl,
  safeFileUrl,
  sanitizeUrl,
} from "@/utils/security";
import {
  ensureAutoRejectApprovalHistory,
  formatLeaveDays,
  formatLeavePrintDate,
  formatLeavePrintText,
  formatNullableLeaveDays,
  getLeaveDisplayStatus,
  getLeaveSessionLabel,
  isExpiredPendingLeave,
} from "@/utils/leaveFormat";
import { cn } from "@/lib/utils";

interface LeaveFormPrintSheetProps {
  request: any;
  employeeName?: string;
  branchCode?: string;
  department?: string;
  phone?: string;
  rootId?: string;
  rootRef?: React.Ref<HTMLDivElement>;
  rootClassName?: string;
  sheetClassName?: string;
  topAction?: React.ReactNode;
  bottomAction?: React.ReactNode;
  afterApprovalHistory?: React.ReactNode;
  balanceOverride?: number | string | null;
  halfDayPerspective?: "admin" | "employee";
  canVerifyHalfDay?: boolean;
  halfDayActorId?: string;
  halfDayActorRole?: string;
  replacementValidationMode?: "none" | "hoursOnly" | "hoursAndStatus";
  mcBlobUrl?: string | null;
  showMcPrintPage?: boolean;
}

export const LeaveFormPrintSheet: React.FC<LeaveFormPrintSheetProps> = ({
  request,
  employeeName,
  branchCode,
  department,
  phone,
  rootId,
  rootRef,
  rootClassName,
  sheetClassName,
  topAction,
  bottomAction,
  afterApprovalHistory,
  balanceOverride,
  halfDayPerspective = "admin",
  canVerifyHalfDay = false,
  halfDayActorId = "",
  halfDayActorRole = "",
  replacementValidationMode = "none",
  mcBlobUrl,
  showMcPrintPage = true,
}) => {
  if (!request) return null;

  const leaveType = String(request.type || request.leave_type || "-");
  const isReplacementLeave = leaveType === "Replacement Leave" || leaveType === "Cuti Ganti";
  const isUnpaidLeave = leaveType === "Unpaid Leave" || leaveType === "Cuti Tanpa Gaji";
  const isSickLeave = leaveType === "Sick Leave" || leaveType === "Cuti Sakit";
  const isMaternityLeave = /maternity|bersalin/i.test(leaveType);
  const hideBalance = isUnpaidLeave || isMaternityLeave;

  const resolvedName = employeeName || request.employee || request.full_name || request.name || "-";
  const resolvedBranch = branchCode || request.branch || request.branch_code || "HQ";
  const resolvedBranchName = request.branchName || request.branch_name || "";
  const resolvedDept = department || request.department || "";
  const resolvedPhone = phone || request.phone || request.applicant_phone || "-";
  const resolvedCompany = request.companyName || request.company_name;
  const resolvedCompanyType = String(request.companyType || request.company_type || "").trim().toLowerCase();
  const normalizedCompany = String(resolvedCompany || "").trim().toLowerCase();
  const isMainCompany =
    resolvedCompanyType === "main" ||
    !normalizedCompany ||
    normalizedCompany === "rayhar travels" ||
    normalizedCompany === "rayhar travels sdn bhd" ||
    normalizedCompany === "rayhar group";
  const resolvedHeaderTitle = isMainCompany
    ? "RAYHAR GROUP"
    : String(resolvedCompany).trim().toUpperCase();

  const fromDate = request.from || request.start_date;
  const toDate = request.to || request.end_date;

  const rawStatus = String(request.status || "").trim();
  const expiredPending = isExpiredPendingLeave(rawStatus, fromDate);
  const effectiveStatus = expiredPending ? "Rejected" : rawStatus;
  const effectiveApprovalHistory = expiredPending
    ? ensureAutoRejectApprovalHistory(
        request.approvalHistory || request.approval_history,
        rawStatus
      )
    : Array.isArray(request.approvalHistory || request.approval_history)
      ? request.approvalHistory || request.approval_history
      : [];

  const approverRole =
    request.approverRole ||
    request.approver_role ||
    (effectiveApprovalHistory.length > 0
      ? effectiveApprovalHistory[effectiveApprovalHistory.length - 1].approver_role
      : "");

  const formatPrintPhone = (val?: string | null): string => {
    const raw = String(val || "").trim();
    if (!raw || raw === "-") return "-";
    if (raw.includes("-")) return raw;
    const digits = raw.replace(/\D/g, "");
    if (/^01\d{8,9}$/.test(digits)) {
      return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    }
    return raw;
  };

  const mcFileUrl = request.mcFileUrl || request.mc_file_url || "";
  const cutiTanpaGajiPhone = request.cutiTanpaGajiPhone ?? request.cuti_tanpa_gaji_phone;
  const cutiTanpaGajiSignature =
    request.cutiTanpaGajiSignature ?? request.cuti_tanpa_gaji_signature;

  const warisNama = request.warisNama ?? request.waris_nama;
  const warisHubungan = request.warisHubungan ?? request.waris_hubungan;
  const warisPhone = request.warisPhone ?? request.waris_phone;
  const warisAlamat = request.warisAlamat ?? request.waris_alamat;

  const sessionLabel = getLeaveSessionLabel(request);

  return (
    <div
      id={rootId}
      ref={rootRef}
      className={cn("leave-print-root", rootClassName)}
    >
      <div
        className={cn(
          "leave-print-sheet rounded-2xl sm:rounded-[24px] border border-border/50 print:border-0 p-3.5 sm:p-6 space-y-4 print:space-y-0 bg-card shadow-sm print:shadow-none",
          sheetClassName
        )}
      >
        {topAction && (
          <div className="print:hidden" data-print-exclude="true">
            {topAction}
          </div>
        )}

        <div className="leave-section-header text-center border-b-2 border-foreground/50 dark:border-purple-500/50 pb-4 print:border-b-2 print:border-black print:pb-[5mm]">
          <h2 className="text-2xl print:text-[24pt] print:leading-[1.2] font-black print:font-bold uppercase tracking-tighter print:tracking-[0.03em] text-foreground print:text-black dark:text-purple-400">
            {resolvedHeaderTitle}
          </h2>
          <p className="text-[10px] print:text-[16pt] print:leading-[1.3] font-black print:font-bold tracking-[0.2em] print:tracking-[0.02em] print:whitespace-nowrap uppercase opacity-60 print:opacity-100 print:text-black print:mt-[2mm] dark:text-purple-300">
            Permohonan Cuti Kakitangan
          </p>
        </div>

        <div className="leave-section-staff space-y-4 print:space-y-0 print:w-full">
          <div className="flex items-center gap-2 print:mb-[5mm]">
            <User className="w-4 h-4 text-[#942392] print:hidden" />
            <h3 className="text-[10px] print:text-[12pt] print:leading-[1.35] font-black print:font-bold uppercase tracking-[0.1em] print:tracking-[0.02em] print:text-black">
              Maklumat Kakitangan
            </h3>
          </div>

          <div className="leave-kv-grid grid grid-cols-2 gap-4 text-xs font-bold print:font-normal">
            <div className="leave-kv-row space-y-1 print:space-y-0 min-w-0">
              <span className="text-[9px] print:text-[10.5pt] print:normal-case print:leading-[1.5] uppercase font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111]">
                Nama Penuh
              </span>
              <span className="hidden print:inline print:text-[10.5pt] print:leading-[1.5] print:font-normal print:text-[#111]">:</span>
              <p className="break-words font-bold print:font-normal print:text-[10.5pt] print:leading-[1.5] print:text-[#111]">
                {formatLeavePrintText(resolvedName)}
              </p>
            </div>
            <div className="leave-kv-row-right space-y-1 print:space-y-0 min-w-0">
              <span className="text-[9px] print:text-[10.5pt] print:normal-case print:leading-[1.5] uppercase font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111]">
                Cawangan
              </span>
              <span className="hidden print:inline print:text-[10.5pt] print:leading-[1.5] print:font-normal print:text-[#111]">:</span>
              <p className="font-bold print:font-normal print:text-[10.5pt] print:leading-[1.5] print:text-[#111]">
                {formatBranchName(resolvedBranch, resolvedBranchName, !isMainCompany)}
              </p>
            </div>
            <div className="leave-kv-row space-y-1 print:space-y-0 min-w-0">
              <span className="text-[9px] print:text-[10.5pt] print:normal-case print:leading-[1.5] uppercase font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111]">
                No. Telefon
              </span>
              <span className="hidden print:inline print:text-[10.5pt] print:leading-[1.5] print:font-normal print:text-[#111]">:</span>
              <p className="font-bold print:font-normal print:text-[10.5pt] print:leading-[1.5] text-foreground print:text-[#111]">
                {formatPrintPhone(resolvedPhone)}
              </p>
            </div>
            <div className="leave-kv-row-right space-y-1 print:space-y-0 min-w-0">
              <span className="text-[9px] print:text-[10.5pt] print:normal-case print:leading-[1.5] uppercase font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111]">
                Jenis Cuti
              </span>
              <span className="hidden print:inline print:text-[10.5pt] print:leading-[1.5] print:font-normal print:text-[#111]">:</span>
              <p className="font-bold print:font-normal print:text-[10.5pt] print:leading-[1.5] print:text-[#111]">{leaveType}</p>
            </div>
            {!isReplacementLeave && (
              <div className="leave-kv-row space-y-2 print:space-y-0 min-w-0">
                <span className="text-[9px] print:text-[10.5pt] print:normal-case print:leading-[1.5] uppercase font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111]">
                  Sebab / Tujuan
                </span>
                <span className="hidden print:inline print:text-[10.5pt] print:leading-[1.5] print:font-normal print:text-[#111]">:</span>
                <div className="rounded-[16px] border border-border/40 print:border-none print:border-0 print:border-transparent print:bg-transparent p-4 font-bold print:font-normal text-foreground print:text-[#111] bg-muted/10 text-xs print:text-[10.5pt] leading-relaxed print:leading-[1.5] whitespace-pre-wrap break-words min-h-[50px] print:min-h-0 print:p-0">
                  {formatLeavePrintText(getCleanReason(request.reason) || "-")}
                </div>
              </div>
            )}
            <div className="leave-kv-row-right space-y-1 print:space-y-0 col-start-2 min-w-0">
              <span className="text-[9px] print:text-[10.5pt] print:normal-case print:leading-[1.5] uppercase font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111]">
                Status
              </span>
              <span className="hidden print:inline print:text-[10.5pt] print:leading-[1.5] print:font-normal print:text-[#111]">:</span>
              <div
                className={`font-black print:font-normal uppercase print:normal-case print:text-[10.5pt] print:leading-[1.5] print:text-[#111] ${
                  effectiveStatus === "Rejected"
                    ? "text-rose-600"
                    : effectiveStatus === "Approved"
                      ? "text-emerald-600"
                      : "text-[#942392]"
                }`}
              >
                {getLeaveDisplayStatus(effectiveStatus, resolvedBranch, resolvedCompany)}
                <span className="print:hidden" data-print-exclude="true">
                  <LeaveStatusDecisionBy
                    status={effectiveStatus}
                    approvalHistory={effectiveApprovalHistory}
                    approverRole={approverRole}
                    branch={resolvedBranch}
                    department={resolvedDept}
                  />
                </span>
              </div>
            </div>
          </div>
        </div>

        <div
          className={`leave-section-duration space-y-4 print:space-y-0 print:w-full ${
            isReplacementLeave ? "print:hidden" : ""
          }`}
          data-print-exclude={isReplacementLeave ? "true" : undefined}
        >
          {!isReplacementLeave ? (
            <div
              className={`leave-duration-strip grid ${
                hideBalance
                  ? "grid-cols-3"
                  : "grid-cols-2 sm:grid-cols-4 print:grid-cols-4"
              } gap-4 print:gap-0 print:items-center text-xs font-bold print:font-normal print:bg-white`}
            >
              <div className="space-y-1 print:space-y-[2.5mm] print:py-[2.5mm] print:px-[2mm] print:text-center print:bg-white min-w-0">
                <span className="text-[9px] print:text-[10.5pt] print:normal-case print:leading-[1.4] uppercase font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111] block">
                  Dari
                </span>
                <p className="font-bold print:font-normal print:text-[11pt] print:leading-[1.4] text-foreground print:text-[#111]">
                  {formatLeavePrintDate(fromDate)}
                </p>
              </div>
              <div className="space-y-1 print:space-y-[2.5mm] print:py-[2.5mm] print:px-[2mm] print:text-center print:bg-white min-w-0">
                <span className="text-[9px] print:text-[10.5pt] print:normal-case print:leading-[1.4] uppercase font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111] block">
                  Hingga
                </span>
                <p className="font-bold print:font-normal print:text-[11pt] print:leading-[1.4] text-foreground print:text-[#111]">
                  {formatLeavePrintDate(toDate)}
                </p>
              </div>
              <div className="space-y-1 print:space-y-[2.5mm] print:py-[2.5mm] print:px-[2mm] print:text-center print:bg-white min-w-0">
                <span className="text-[9px] print:text-[10.5pt] print:normal-case print:leading-[1.4] uppercase font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111] block">
                  Bilangan Hari
                </span>
                <p className="font-bold print:font-normal print:text-[11pt] print:leading-[1.4] text-foreground print:text-[#111]">
                  {formatLeaveDays(request.days)} Days
                  {sessionLabel ? (
                    <span className="block text-[10px] print:text-[9.5pt] print:font-normal text-[#942392] print:text-[#111] font-black">
                      {sessionLabel}
                    </span>
                  ) : null}
                </p>
              </div>
              {!hideBalance && (
                <div className="space-y-1 print:space-y-[2.5mm] print:py-[2.5mm] print:px-[2mm] print:text-center print:bg-white min-w-0">
                  <span className="text-[9px] print:text-[10.5pt] print:normal-case print:leading-[1.4] uppercase font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111] block">
                    Baki Layak
                  </span>
                  <p className="font-bold print:font-normal print:text-[11pt] print:leading-[1.4] text-foreground print:text-[#111]">
                    {(() => {
                      const rawBal = balanceOverride !== undefined ? balanceOverride : request.balance;
                      if (rawBal === undefined || rawBal === null || rawBal === "" || rawBal === "-") {
                        return "-";
                      }
                      const formatted = formatNullableLeaveDays(rawBal);
                      return formatted !== "-" ? `${formatted} Days` : "-";
                    })()}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div
              className="flex items-center justify-between p-3 bg-muted/30 rounded-[20px] border border-border/50 print:hidden"
              data-print-exclude="true"
            >
              <span className="text-[10px] print:text-[15px] font-black uppercase text-slate-950 dark:text-slate-50 tracking-wider pl-2">
                Jumlah Hari Cuti Ganti
              </span>
              <div className="text-center bg-white dark:bg-slate-900 rounded-[14px] border border-border/50 px-6 py-1.5 shadow-sm flex flex-col justify-center">
                <p className="text-[9px] print:text-[14px] uppercase font-black text-[#942392]">
                  Days
                </p>
                <p className="font-black text-lg print:text-[22px] text-[#942392] leading-none mt-0.5">
                  {formatLeaveDays(request.days)}
                </p>
              </div>
            </div>
          )}

          <div className="print:hidden" data-print-exclude="true">
            <HalfDayScheduleNotice
              request={request}
              perspective={halfDayPerspective}
              canVerify={canVerifyHalfDay}
              actorId={halfDayActorId}
              actorRole={halfDayActorRole}
            />
          </div>
        </div>

        {isReplacementLeave &&
          (() => {
            const rows = parseCutiGantiRows(
              request.reason,
              request.cutiGantiTarikh ?? request.cuti_ganti_tarikh,
              request.cutiGantiHari ?? request.cuti_ganti_hari,
              request.cutiGantiJam ?? request.cuti_ganti_jam
            );
            const validations = Array.isArray(request.replacementValidations)
              ? request.replacementValidations
              : [];
            const findValidation = (tarikhGanti: string) => {
              let normalizedRowDate = String(tarikhGanti || "").trim();
              if (normalizedRowDate.includes("/")) {
                const parts = normalizedRowDate.split("/");
                if (parts.length === 3) {
                  normalizedRowDate = `${parts[2]}-${parts[1]}-${parts[0]}`;
                }
              }
              return validations.find((v: any) => {
                const valDateStr = String(v?.replacement_date || "").slice(0, 10);
                return Boolean(valDateStr && valDateStr === normalizedRowDate);
              });
            };
            return (
              <>
                <div className="space-y-3 print:hidden" data-print-exclude="true">
                  <p className="text-[10px] print:text-[14.5px] font-black uppercase text-blue-600 opacity-80 tracking-widest px-1">
                    Butiran Cuti Ganti
                  </p>
                  <div className="border border-blue-500/20 rounded-[20px] overflow-x-auto bg-blue-500/5">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-blue-500/10 hover:bg-blue-500/10 border-b border-blue-500/20">
                          <TableHead className="py-2.5 px-4 text-[8px] print:text-[14.5px]">
                            Tarikh Cuti
                          </TableHead>
                          <TableHead className="py-2.5 px-4 text-[8px] print:text-[14.5px]">
                            Tarikh/Hari Cuti Ganti
                          </TableHead>
                          <TableHead className="py-2.5 px-4 text-[8px] print:text-[14.5px]">
                            Keterangan / Tugasan
                          </TableHead>
                          <TableHead className="py-2.5 px-4 text-[8px] print:text-[14.5px] text-right">
                            Jam Bekerja
                          </TableHead>
                          {replacementValidationMode === "hoursAndStatus" && (
                            <TableHead className="py-2.5 px-4 text-[8px] print:text-[14.5px] text-center">
                              Status
                            </TableHead>
                          )}
                        </TableRow>
                      </TableHeader>
                      <TableBody className="divide-y divide-blue-500/10 font-bold text-foreground/80 print:text-[14.5px]">
                        {rows.map((row: any, idx: number) => {
                          const validation =
                            replacementValidationMode !== "none"
                              ? findValidation(row.tarikhGanti)
                              : null;
                          const hasCalculatedHours =
                            validation &&
                            (validation.validation_status === "Passed" ||
                              validation.validation_status === "Validated" ||
                              validation.validation_status === "Failed" ||
                              validation.validation_status === "Completed" ||
                              (validation.actual_hours !== null &&
                                validation.actual_hours !== undefined &&
                                Number(validation.actual_hours) > 0));

                          let statusBadge: React.ReactNode = null;
                          if (replacementValidationMode === "hoursAndStatus") {
                            if (validation) {
                              if (
                                validation.validation_status === "Pending" ||
                                validation.validation_status === "Awaiting Replacement Date" ||
                                validation.validation_status === "Waiting for Replacement Date"
                              ) {
                                statusBadge = (
                                  <Badge
                                    variant="outline"
                                    className="bg-yellow-50 text-yellow-700 border-yellow-200"
                                  >
                                    {validation.validation_status === "Pending"
                                      ? "Pending"
                                      : "Awaiting Replacement Date"}
                                  </Badge>
                                );
                              } else if (
                                validation.validation_status === "Passed" ||
                                validation.validation_status === "Validated"
                              ) {
                                statusBadge = (
                                  <Badge
                                    variant="outline"
                                    className="bg-green-50 text-green-700 border-green-200"
                                  >
                                    Passed
                                  </Badge>
                                );
                              } else if (validation.validation_status === "Cancelled") {
                                statusBadge = (
                                  <Badge
                                    variant="outline"
                                    className="bg-slate-50 text-slate-600 border-slate-200"
                                  >
                                    Cancelled
                                  </Badge>
                                );
                              } else {
                                statusBadge = (
                                  <Badge
                                    variant="outline"
                                    className="bg-red-50 text-red-700 border-red-200"
                                  >
                                    Failed
                                  </Badge>
                                );
                              }
                            } else {
                              statusBadge = (
                                <Badge variant="outline" className="opacity-50">
                                  N/A
                                </Badge>
                              );
                            }
                          }

                          return (
                            <TableRow key={idx} className="hover:bg-blue-500/5">
                              <TableCell className="py-2 px-4">{row.tarikhCuti || "-"}</TableCell>
                              <TableCell className="py-2 px-4">{row.tarikhGanti || "-"}</TableCell>
                              <TableCell className="py-2 px-4 whitespace-normal break-words max-w-[200px] text-[9px] print:text-[14.5px] text-blue-900/80 font-medium">
                                {row.keterangan || "-"}
                              </TableCell>
                              <TableCell className="py-2 px-4 text-right">
                                {replacementValidationMode === "hoursAndStatus" ? (
                                  validation?.actual_hours !== undefined &&
                                  validation.actual_hours !== null ? (
                                    <span className="font-bold text-blue-600">
                                      {Number(validation.actual_hours).toFixed(1)} /{" "}
                                      {row.jamGanti || 4} Jam
                                    </span>
                                  ) : (
                                    <span>{row.jamGanti || 0} Jam</span>
                                  )
                                ) : replacementValidationMode === "hoursOnly" ? (
                                  hasCalculatedHours ? (
                                    `${validation.actual_hours} Jam`
                                  ) : (
                                    "-- Jam"
                                  )
                                ) : (
                                  `${row.jamGanti || 0} Jam`
                                )}
                              </TableCell>
                              {replacementValidationMode === "hoursAndStatus" && (
                                <TableCell className="py-2 px-4 text-center">{statusBadge}</TableCell>
                              )}
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </div>

                {/* Clean 1-Page Borderless Print Table for Replacement Leave (Cuti Ganti) */}
                <div className="leave-section-replacement hidden print:block print:w-full">
                  <div className="flex items-center justify-between mb-[3mm] text-[10.5pt] text-[#111]">
                    <span className="font-bold uppercase tracking-[0.02em]">
                      BUTIRAN CUTI GANTI
                    </span>
                    <span>
                      Jumlah Hari Cuti Ganti : <strong>{formatLeaveDays(request.days)} Days</strong>
                    </span>
                  </div>
                  <table className="leave-cg-print-table w-full border-collapse text-[9.5pt] text-[#111]">
                    <thead>
                      <tr>
                        <th className="w-[18%] text-left font-bold py-[2mm] px-[1.5mm] border-t border-b border-[#111]">
                          Tarikh Cuti
                        </th>
                        <th className="w-[26%] text-left font-bold py-[2mm] px-[1.5mm] border-t border-b border-[#111]">
                          Tarikh / Hari Ganti
                        </th>
                        <th className="w-[42%] text-left font-bold py-[2mm] px-[1.5mm] border-t border-b border-[#111]">
                          Keterangan / Tugasan
                        </th>
                        <th className="w-[14%] text-right font-bold py-[2mm] px-[1.5mm] border-t border-b border-[#111]">
                          Jam
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row: any, idx: number) => {
                        const validation =
                          replacementValidationMode !== "none"
                            ? findValidation(row.tarikhGanti)
                            : null;
                        const jamDisplay =
                          validation?.actual_hours !== undefined &&
                          validation.actual_hours !== null
                            ? `${Number(validation.actual_hours).toFixed(1)} Jam`
                            : `${row.jamGanti || 0} Jam`;
                        return (
                          <tr key={idx}>
                            <td className="py-[2mm] px-[1.5mm] border-b border-[#d1d5db] align-top">
                              {row.tarikhCuti || "-"}
                            </td>
                            <td className="py-[2mm] px-[1.5mm] border-b border-[#d1d5db] align-top">
                              {row.tarikhGanti || "-"}
                            </td>
                            <td className="py-[2mm] px-[1.5mm] border-b border-[#d1d5db] align-top break-words">
                              {row.keterangan || "-"}
                            </td>
                            <td className="py-[2mm] px-[1.5mm] border-b border-[#d1d5db] align-top text-right whitespace-nowrap">
                              {jamDisplay}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            );
          })()}

        {isSickLeave && mcFileUrl && (
          <div
            className="p-4 bg-purple-500/10 border border-purple-500/20 rounded-[16px] flex items-center justify-between group print:hidden"
            data-print-exclude="true"
          >
            <div className="flex items-center gap-3">
              <FileText className="w-5 h-5 text-[#942392]" />
              <span className="text-[10px] print:text-[13px] font-black text-[#942392] uppercase tracking-widest">
                MC Attachment
              </span>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={sanitizeUrl(
                  getMcAttachmentUrl(mcFileUrl) || safeFileUrl(mcFileUrl, "about:blank")
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[10px] print:text-[13px] font-black uppercase tracking-widest bg-[#942392] text-white px-4 py-2 rounded-xl hover:bg-[#5e0080] transition-colors shadow-lg"
              >
                View File
              </a>
              <button
                type="button"
                onClick={async (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  try {
                    let originalExt = "pdf";
                    const match = mcFileUrl.match(/\.([a-zA-Z0-9]+)$/);
                    if (match) {
                      originalExt = match[1];
                    }
                    const filename = `${resolvedName} - ${resolvedBranch} - ${leaveType}.${originalExt}`;
                    await downloadUploadedFile(mcFileUrl, filename);
                  } catch {
                    import("react-hot-toast").then(({ toast }) =>
                      toast.error("Failed to download file")
                    );
                  }
                }}
                className="flex items-center justify-center gap-1.5 h-8 px-3 rounded-md border border-[#942392]/20 text-[#942392] hover:bg-[#942392] hover:text-white transition-colors"
                title="Download File"
              >
                <Download className="w-4 h-4" />
                <span className="text-[10px] font-bold uppercase tracking-wider hidden sm:inline-block">
                  Download File
                </span>
              </button>
            </div>
          </div>
        )}

        <div className="leave-section-waris pt-4 border-t border-border/50 print:border-t-0 print:pt-0 space-y-4 print:space-y-0 print:w-full">
          <div className="flex items-center gap-2 print:mb-[5mm]">
            <PhoneCall className="w-4 h-4 text-rose-500 print:hidden" />
            <h3 className="text-[10px] print:text-[12pt] print:leading-[1.35] font-black print:font-bold uppercase tracking-[0.1em] print:tracking-[0.02em] print:text-black">
              Maklumat Waris (Kecemasan)
            </h3>
          </div>
          <div className="leave-kv-grid grid grid-cols-2 gap-4">
            <div className="leave-kv-row space-y-1 print:space-y-0 min-w-0">
              <span className="text-[10px] print:text-[10.5pt] print:normal-case print:leading-[1.5] font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111] uppercase">
                Nama
              </span>
              <span className="hidden print:inline print:text-[10.5pt] print:leading-[1.5] print:font-normal print:text-[#111]">:</span>
              <p className="text-xs print:text-[10.5pt] print:leading-[1.5] font-bold print:font-normal print:text-[#111] truncate print:whitespace-normal print:overflow-visible print:text-clip print:break-words">
                {formatLeavePrintText(warisNama)}
              </p>
            </div>
            <div className="leave-kv-row-right space-y-1 print:space-y-0 min-w-0">
              <span className="text-[10px] print:text-[10.5pt] print:normal-case print:leading-[1.5] font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111] uppercase">
                Hubungan
              </span>
              <span className="hidden print:inline print:text-[10.5pt] print:leading-[1.5] print:font-normal print:text-[#111]">:</span>
              <p className="text-xs print:text-[10.5pt] print:leading-[1.5] font-bold print:font-normal print:text-[#111] truncate print:whitespace-normal print:overflow-visible print:text-clip print:break-words">
                {formatLeavePrintText(warisHubungan)}
              </p>
            </div>
            <div className="leave-kv-row space-y-1 print:space-y-0 min-w-0">
              <span className="text-[10px] print:text-[10.5pt] print:normal-case print:leading-[1.5] font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111] uppercase">
                No. Telefon
              </span>
              <span className="hidden print:inline print:text-[10.5pt] print:leading-[1.5] print:font-normal print:text-[#111]">:</span>
              <p className="text-xs print:text-[10.5pt] print:leading-[1.5] font-bold print:font-normal text-foreground print:text-[#111]">
                {formatPrintPhone(warisPhone)}
              </p>
            </div>
            <div className="leave-kv-row-right space-y-1 print:space-y-0 min-w-0">
              <span className="text-[10px] print:text-[10.5pt] print:normal-case print:leading-[1.5] font-black print:font-normal text-slate-950 dark:text-slate-50 print:text-[#111] uppercase">
                Alamat
              </span>
              <span className="hidden print:inline print:text-[10.5pt] print:leading-[1.5] print:font-normal print:text-[#111]">:</span>
              <p className="text-xs print:text-[10.5pt] font-bold print:font-normal print:text-[#111] break-words leading-relaxed print:leading-[1.5]">
                {formatLeavePrintText(warisAlamat)}
              </p>
            </div>
          </div>
        </div>

        <div
          className="space-y-4 pt-4 border-t border-border/50 print:hidden"
          data-print-exclude="true"
        >
          <ApprovalHistoryTimeline
            status={effectiveStatus}
            approverRole={approverRole}
            approvalHistory={effectiveApprovalHistory}
            branch={resolvedBranch}
            department={resolvedDept}
            pendingApproverName={request.pendingApproverName || request.pending_approver_name}
          />

          {effectiveApprovalHistory.length > 0 &&
            effectiveApprovalHistory.some((h: any) => h.remarks) && (
              <div className="mt-4 space-y-2">
                {effectiveApprovalHistory
                  .filter((h: any) => h.remarks)
                  .map((history: any, idx: number) => {
                    const isSys =
                      String(history.approver_id || history.approver_name || "")
                        .trim()
                        .toUpperCase() === "SYSTEM";
                    return (
                      <div
                        key={idx}
                        className="bg-muted/30 rounded-xl p-3 border border-border/40"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[10px] print:text-[13px] font-black text-foreground/70">
                            {isSys
                              ? "System Auto-Rejection"
                              : `Remark by ${history.approver_name || history.approver_id}`}
                          </span>
                          <span className="text-[10px] print:text-[13px] font-black text-foreground/50">
                            {history.created_at
                              ? new Date(history.created_at).toLocaleDateString("ms-MY")
                              : ""}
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

        {afterApprovalHistory && (
          <div className="print:hidden" data-print-exclude="true">
            {afterApprovalHistory}
          </div>
        )}

        <div className="leave-section-kelulusan hidden print:block print:w-full print:clear-both print:break-inside-avoid">
          <div className="flex items-center gap-2 mb-[4.5mm]">
            <h3 className="text-[12pt] leading-[1.35] font-bold uppercase tracking-[0.02em] text-black">
              KELULUSAN
            </h3>
          </div>

          <div className="leave-kelulusan-2col grid grid-cols-2 gap-x-[18mm] text-left">
            <div>
              <div className="text-[10pt] font-normal text-[#111] leading-[1.35] min-h-[9mm]">
                Disemak oleh,
              </div>
              <div className="h-[26mm]" />
              <div className="border-b-[1.2px] border-black mb-[2.5mm]" />
              <div className="text-[10pt] font-normal text-[#111] leading-[1.35] min-h-[10mm]">
                Bahagian Sumber Manusia
              </div>
              <div className="text-[9pt] font-normal text-[#444] leading-[1.4] mt-[2mm]">
                Tarikh:
              </div>
            </div>

            <div>
              <div className="text-[10pt] font-normal text-[#111] leading-[1.35] min-h-[9mm]">
                Dicadangkan/Diluluskan Oleh :
              </div>
              <div className="h-[26mm]" />
              <div className="border-b-[1.2px] border-black mb-[2.5mm]" />
              <div className="text-[10pt] font-normal text-[#111] leading-[1.35] min-h-[10mm]">
                Pengarah Urusan/Pengarah
              </div>
              <div className="text-[9pt] font-normal text-[#444] leading-[1.4] mt-[2mm]">
                Tarikh:
              </div>
            </div>
          </div>
        </div>

        <div
          data-print-footer="true"
          className="hidden print:block print:w-full print:mt-auto print:pt-[10mm]"
        >
          <div className="leave-print-footer-line border-t border-[#d1d5db] pt-[4mm] text-center">
            <p className="text-[8.5pt] leading-[1.4] font-normal italic text-[#222] m-0">
              Borang ini sah digunakan sebagai bukti rasmi cuti kakitangan setelah mendapat kelulusan pihak pengurusan.
            </p>
          </div>
        </div>

        <p
          className="text-[8px] print:text-[13px] text-center italic text-muted-foreground pt-4 print:hidden"
          data-print-exclude="true"
        >
          Borang ini sah digunakan sebagai bukti rasmi cuti kakitangan setelah mendapat kelulusan pihak pengurusan.
        </p>

        {bottomAction && (
          <div className="print:hidden" data-print-exclude="true">
            {bottomAction}
          </div>
        )}
      </div>

      {showMcPrintPage && isSickLeave && mcFileUrl && (
        <div
          data-mc-print-page="true"
          className="opacity-0 h-0 w-0 overflow-hidden absolute print:static print:opacity-100 print:h-auto print:w-full print:break-before-page print:pt-6 print:border-0 print:p-6 print:mt-0 print:overflow-visible"
          style={{
            pageBreakBefore: "always",
            breakBefore: "page",
            pageBreakInside: "avoid",
            breakInside: "avoid",
          }}
        >
          <div className="text-center mb-6">
            <h2 className="text-xl font-bold uppercase tracking-widest text-black border-b-2 border-black inline-block pb-2">
              MC DOCUMENT
            </h2>
          </div>
          {isPdfUrl(mcFileUrl) ? (
            <div className="p-8 border-2 border-slate-300 rounded-xl text-center my-6 space-y-3 bg-slate-50/50">
              <FileText className="w-12 h-12 mx-auto text-[#942392]" />
              <p className="font-black text-sm uppercase text-slate-800 tracking-wider">
                Lampiran Sijil Cuti Sakit (Format PDF)
              </p>
              <p className="text-xs text-slate-600 font-mono break-all">
                {mcFileUrl.split("/").pop()}
              </p>
              <p className="text-xs text-slate-500 italic mt-2">
                Dokumen ini telah dilampirkan dalam format PDF. Sila guna butang &quot;View
                File&quot; atau &quot;Download File&quot; dalam portal untuk melihat fail asal.
              </p>
            </div>
          ) : (
            <div className="w-full flex items-center justify-center max-h-[750px]">
              <img
                src={sanitizeUrl(
                  mcBlobUrl ||
                    getMcAttachmentUrl(mcFileUrl) ||
                    safeFileUrl(mcFileUrl, "about:blank")
                )}
                alt="MC Attachment"
                className="max-w-full max-h-[750px] object-contain block mx-auto"
                onError={(e) => {
                  const currentSrc = e.currentTarget.src;
                  if (currentSrc.includes("supabase.co")) {
                    e.currentTarget.src = sanitizeUrl(safeFileUrl(mcFileUrl, "about:blank"));
                  }
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
