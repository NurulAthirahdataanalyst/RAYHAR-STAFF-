import React, { useEffect, useState } from "react";
import { Clock, Sun, Palmtree, CheckCircle2, AlertTriangle, ShieldCheck, ArrowRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { API_BASE_URL } from "@/config/api";
import {
  getHalfDayDialogDetails,
  getHalfDayStatusMeta,
  HalfDayTrackingRecord,
  SessionBearingRequest,
} from "@/utils/leaveFormat";

interface HalfDayScheduleNoticeProps {
  request: SessionBearingRequest & {
    id?: number | string;
    leave_id?: number | string;
    status?: string;
    halfDayTracking?: HalfDayTrackingRecord[] | null;
    half_day_tracking?: HalfDayTrackingRecord[] | null;
  };
  perspective?: "admin" | "employee";
  canVerify?: boolean;
  actorId?: string;
  actorRole?: string;
  onVerified?: (updatedRows: HalfDayTrackingRecord[]) => void;
}

function formatTimeMytDisplay(isoOrTime?: string | null, fallback = "Pending"): string {
  if (!isoOrTime) return fallback;
  const d = new Date(isoOrTime);
  if (Number.isNaN(d.getTime())) return String(isoOrTime);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export const HalfDayScheduleNotice: React.FC<HalfDayScheduleNoticeProps> = ({
  request,
  perspective = "admin",
  canVerify = false,
  actorId = "",
  actorRole = "",
  onVerified,
}) => {
  const details = getHalfDayDialogDetails(request, { perspective });
  const rawTrackingList = request?.halfDayTracking || request?.half_day_tracking || [];

  const [localTracking, setLocalTracking] = useState<HalfDayTrackingRecord[]>(
    Array.isArray(rawTrackingList) ? rawTrackingList : []
  );
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    setLocalTracking(Array.isArray(rawTrackingList) ? rawTrackingList : []);
  }, [request?.id, request?.leave_id, rawTrackingList]);

  if (!details) return null;

  const isApproved = String(request?.status || "").trim().toLowerCase() === "approved";
  const primaryTrack: HalfDayTrackingRecord | null =
    localTracking.length > 0 ? localTracking[0] : null;

  const currentStatus = isApproved
    ? primaryTrack?.tracking_status || "Pending Attendance"
    : null;
  const statusMeta = currentStatus ? getHalfDayStatusMeta(currentStatus) : null;

  const clockInText = primaryTrack?.clock_in_at
    ? formatTimeMytDisplay(primaryTrack.clock_in_at)
    : statusMeta?.isIncomplete
      ? "Not Recorded"
      : "Pending";

  const clockOutText = primaryTrack?.clock_out_at
    ? formatTimeMytDisplay(primaryTrack.clock_out_at)
    : statusMeta?.isIncomplete
      ? "Not Recorded"
      : "Pending";

  const leaveIdNum = Number(request?.id ?? request?.leave_id);
  const showVerifyAction =
    isApproved &&
    canVerify &&
    Number.isFinite(leaveIdNum) &&
    Boolean(actorId) &&
    statusMeta?.label !== "Leave Verified" &&
    (statusMeta?.label === "Attendance Completed" || statusMeta?.label === "Attendance Incomplete");

  const handleVerifyHalfDay = async () => {
    if (!Number.isFinite(leaveIdNum) || !actorId) return;
    setVerifying(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/leave-requests/${leaveIdNum}/verify-half-day`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": actorId,
          ...(actorRole ? { "x-user-role": actorRole } : {}),
        },
        body: JSON.stringify({
          actor_id: actorId,
          role: actorRole,
          leave_date: primaryTrack?.leave_date || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to verify half-day attendance");
      }
      const nextRows: HalfDayTrackingRecord[] = Array.isArray(data.half_day_tracking)
        ? data.half_day_tracking
        : [];
      setLocalTracking(nextRows);
      onVerified?.(nextRows);
      toast.success("Half-Day Leave Verified", {
        description: "Status updated to Leave Verified.",
      });
    } catch (err) {
      toast.error("Verification Failed", {
        description: err instanceof Error ? err.message : "Unable to verify half-day leave.",
      });
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="rounded-[20px] border border-[#942392]/25 bg-[#942392]/[0.04] dark:bg-purple-950/20 p-4 space-y-3.5 print:border print:border-[#111] print:bg-transparent print:rounded-lg print:p-3 print:space-y-2">
      {/* Header & Live Workflow Status Badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#942392] dark:text-purple-400 shrink-0 print:hidden" />
          <span className="text-[10px] print:text-[11px] font-black uppercase tracking-wider text-[#942392] dark:text-purple-300 print:text-[#111]">
            Half-Day Session &amp; Attendance Requirement • {details.badgeLabel}
          </span>
        </div>

        {isApproved && statusMeta && (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border print:border-[#111] print:text-[#111] print:bg-transparent ${statusMeta.badgeClass}`}
          >
            {statusMeta.label === "Leave Verified" ? (
              <ShieldCheck className="w-3 h-3 shrink-0 print:hidden" />
            ) : statusMeta.label === "Attendance Completed" ? (
              <CheckCircle2 className="w-3 h-3 shrink-0 print:hidden" />
            ) : statusMeta.isIncomplete ? (
              <AlertTriangle className="w-3 h-3 shrink-0 print:hidden" />
            ) : (
              <Clock className="w-3 h-3 shrink-0 print:hidden" />
            )}
            {statusMeta.label}
          </span>
        )}
      </div>

      {/* Clear Explanation Statement */}
      <p className="text-xs print:text-[11.5px] font-semibold text-foreground/90 print:text-[#222] leading-relaxed">
        {details.noticeText}
      </p>

      {/* Morning vs Afternoon Session Split */}
      <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-2.5">
        <div
          className={`rounded-xl border p-3 print:p-2 ${
            details.morningIsWorking
              ? "border-amber-300/70 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-950/20"
              : "border-sky-300/70 bg-sky-50/70 dark:border-sky-500/30 dark:bg-sky-950/20"
          } print:border-[#ccc] print:bg-transparent`}
        >
          <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 print:text-[#111]">
            <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0 print:hidden" />
            {details.morningSessionTitle}
          </div>
          <p
            className={`mt-1 text-xs font-extrabold ${
              details.morningIsWorking
                ? "text-amber-800 dark:text-amber-300"
                : "text-sky-800 dark:text-sky-300"
            } print:text-[#111] print:font-semibold`}
          >
            {details.morningSessionStatus}
          </p>
        </div>

        <div
          className={`rounded-xl border p-3 print:p-2 ${
            details.afternoonIsWorking
              ? "border-amber-300/70 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-950/20"
              : "border-sky-300/70 bg-sky-50/70 dark:border-sky-500/30 dark:bg-sky-950/20"
          } print:border-[#ccc] print:bg-transparent`}
        >
          <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 print:text-[#111]">
            <Palmtree className="w-3.5 h-3.5 text-sky-600 shrink-0 print:hidden" />
            {details.afternoonSessionTitle}
          </div>
          <p
            className={`mt-1 text-xs font-extrabold ${
              details.afternoonIsWorking
                ? "text-amber-800 dark:text-amber-300"
                : "text-sky-800 dark:text-sky-300"
            } print:text-[#111] print:font-semibold`}
          >
            {details.afternoonSessionStatus}
          </p>
        </div>
      </div>

      {/* Live Working Session Clock Record + 5-Step HR Timeline (Screen Only) */}
      {isApproved && statusMeta && (
        <div className="pt-2.5 border-t border-[#942392]/15 space-y-3 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mr-1.5">
                  Clock In:
                </span>
                <span className="font-bold text-foreground">{clockInText}</span>
              </div>
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground mr-1.5">
                  Clock Out:
                </span>
                <span
                  className={`font-bold ${
                    statusMeta.isIncomplete && !primaryTrack?.clock_out_at
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-foreground"
                  }`}
                >
                  {clockOutText}
                </span>
              </div>
              {primaryTrack?.verified_by_name && statusMeta.label === "Leave Verified" && (
                <div className="text-[11px] font-bold text-[#942392] dark:text-purple-300">
                  Verified by {primaryTrack.verified_by_name}
                </div>
              )}
            </div>

            {showVerifyAction && (
              <Button
                type="button"
                size="sm"
                disabled={verifying}
                onClick={handleVerifyHalfDay}
                className="h-8 px-3.5 rounded-xl bg-[#942392] hover:bg-[#7a1c78] text-white text-[10px] font-black uppercase tracking-wider gap-1.5 cursor-pointer"
              >
                {verifying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                {verifying ? "Verifying..." : "Verify Half-Day Leave"}
              </Button>
            )}
          </div>

          {/* 5-Step Timeline: Leave Approved -> Staff Clock In -> Working Session -> Clock Out -> Afternoon Leave Confirmed */}
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
            {details.timelineSteps.map((step, idx) => {
              const stepNumber = idx + 1;
              const isCompleted = stepNumber <= statusMeta.completedStepCount;
              const isAlertStep =
                statusMeta.isIncomplete && (stepNumber === 3 || stepNumber === 4);

              return (
                <React.Fragment key={step}>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
                      isAlertStep
                        ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800"
                        : isCompleted
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                          : "bg-background/70 text-muted-foreground border-border/60"
                    }`}
                  >
                    {step}
                  </span>
                  {idx < details.timelineSteps.length - 1 && (
                    <ArrowRight className="w-3 h-3 text-muted-foreground/60 shrink-0" />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
