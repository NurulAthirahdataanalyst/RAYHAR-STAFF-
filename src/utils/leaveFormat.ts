import { branchMap, toProperCase } from "@/utils/branchUtils";

export type BoundarySession = "FULL" | "AM" | "PM";
export type LeaveSessionCode = "FULL" | "HALF_AM" | "HALF_PM" | "MULTI_HALF" | string;

/**
 * Safely rounds any numeric leave value to 1 decimal place (e.g., 0.5-day increments)
 * avoiding IEEE-754 float artifacts like 13.500000000000002.
 */
export function roundLeaveDays(value: unknown, fallback = 0): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(num * 10) / 10;
}

/**
 * Formats a numeric leave value to 1 decimal place (e.g. 14 -> "14.0", 13.5 -> "13.5", 0.5 -> "0.5").
 */
export function formatLeaveDays(value: unknown, fallback = "0.0"): string {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return (Math.round(num * 10) / 10).toFixed(1);
}

/**
 * Formats nullable/optional leave values, preserving "-" when unknown or non-numeric.
 */
export function formatNullableLeaveDays(value: unknown, emptyFallback = "-"): string {
  if (value === null || value === undefined || value === "" || value === "-") {
    return emptyFallback;
  }
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return emptyFallback;
  return (Math.round(num * 10) / 10).toFixed(1);
}

/**
 * Formats a leave balance or quota with unit (default "Days"), e.g. "14.0 Days", "0.5 Days".
 * Always uses plural unit (e.g. "14.0 Days" instead of "14 Day") for consistent decimal display.
 */
export function formatLeaveBalance(value: unknown, unit = "Days"): string {
  return `${formatLeaveDays(value)} ${unit}`;
}

/**
 * Formats signed adjustments with 1 decimal place, e.g. "+0.5 Days", "-1.0 Days".
 */
export function formatSignedLeaveDays(value: unknown, unit?: string): string {
  const rounded = roundLeaveDays(value, 0);
  const sign = rounded > 0 ? "+" : "";
  const formatted = `${sign}${rounded.toFixed(1)}`;
  return unit ? `${formatted} ${unit}` : formatted;
}

/**
 * Computes leave days for Idea A (Single Half-Day) + Idea B (Multi-Day with Start/End Half-Day sessions).
 */
export function computeHalfAwareLeaveDays(params: {
  baseDays: number;
  durationMode: "full" | "half";
  halfDaySession?: "AM" | "PM";
  startSession?: BoundarySession;
  endSession?: BoundarySession;
}): number {
  const {
    baseDays,
    durationMode,
    startSession = "FULL",
    endSession = "FULL",
  } = params;

  if (!Number.isFinite(baseDays) || baseDays <= 0) return 0;
  if (durationMode === "half") return 0.5;

  if (baseDays === 1) {
    return startSession === "AM" || startSession === "PM" ? 0.5 : 1.0;
  }

  let deduction = 0;
  if (startSession === "AM" || startSession === "PM") deduction += 0.5;
  if (endSession === "AM" || endSession === "PM") deduction += 0.5;

  return Math.max(0.5, roundLeaveDays(baseDays - deduction));
}

export interface SessionBearingRequest {
  leave_session?: string | null;
  leaveSession?: string | null;
  start_session?: string | null;
  startSession?: string | null;
  end_session?: string | null;
  endSession?: string | null;
  days?: number | string | null;
  from?: string | null;
  to?: string | null;
  start_date?: string | null;
  end_date?: string | null;
}

/**
 * Returns a descriptive human-readable label for Half-Day or Multi-Day boundary sessions, or null if full-day.
 */
export function getLeaveSessionLabel(req?: SessionBearingRequest | null): string | null {
  if (!req) return null;
  const sess = String(req.leave_session || req.leaveSession || "").trim().toUpperCase();
  const sSess = String(req.start_session || req.startSession || "").trim().toUpperCase();
  const eSess = String(req.end_session || req.endSession || "").trim().toUpperCase();

  if (sess === "HALF_AM") return "Half Day • Morning (AM)";
  if (sess === "HALF_PM") return "Half Day • Afternoon (PM)";

  const startStr = String(req.from || req.start_date || "").slice(0, 10);
  const endStr = String(req.to || req.end_date || "").slice(0, 10);
  const isSingleDate = Boolean(startStr && endStr && startStr === endStr);

  if (isSingleDate) {
    if (sSess === "AM") return "Half Day • Morning (AM)";
    if (sSess === "PM") return "Half Day • Afternoon (PM)";
  }

  const parts: string[] = [];
  if (sSess === "AM") parts.push("Start: Morning (AM)");
  else if (sSess === "PM") parts.push("Start: Afternoon (PM)");

  if (!isSingleDate) {
    if (eSess === "AM") parts.push("End: Morning (AM)");
    else if (eSess === "PM") parts.push("End: Afternoon (PM)");
  }

  if (parts.length > 0) return parts.join(" • ");

  const numericDays = Number(req.days);
  if (Number.isFinite(numericDays) && numericDays === 0.5) {
    return "Half Day (0.5)";
  }
  return null;
}

/**
 * Returns a compact pill label for tables (e.g. "HALF • AM", "HALF • PM", "START PM", "END AM").
 */
export function getCompactSessionBadge(req?: SessionBearingRequest | null): string | null {
  if (!req) return null;
  const sess = String(req.leave_session || req.leaveSession || "").trim().toUpperCase();
  const sSess = String(req.start_session || req.startSession || "").trim().toUpperCase();
  const eSess = String(req.end_session || req.endSession || "").trim().toUpperCase();

  if (sess === "HALF_AM") return "HALF • AM";
  if (sess === "HALF_PM") return "HALF • PM";

  const startStr = String(req.from || req.start_date || "").slice(0, 10);
  const endStr = String(req.to || req.end_date || "").slice(0, 10);
  const isSingleDate = Boolean(startStr && endStr && startStr === endStr);

  if (isSingleDate && (sSess === "AM" || sSess === "PM")) {
    return `HALF • ${sSess}`;
  }

  if ((sSess === "AM" || sSess === "PM") && (eSess === "AM" || eSess === "PM")) {
    return `${sSess} → ${eSess}`;
  }
  if (sSess === "AM" || sSess === "PM") return `START ${sSess}`;
  if (eSess === "AM" || eSess === "PM") return `END ${eSess}`;

  const numericDays = Number(req.days);
  if (Number.isFinite(numericDays) && numericDays % 1 !== 0) {
    return "HALF DAY";
  }
  return null;
}

export const HALF_DAY_TRACKING_STATUSES = [
  "Pending Attendance",
  "Working Session In Progress",
  "Attendance Completed",
  "Attendance Incomplete",
  "Leave Verified",
] as const;

export type HalfDayTrackingStatus = (typeof HALF_DAY_TRACKING_STATUSES)[number];

export interface HalfDayTrackingRecord {
  id?: number;
  leave_date: string;
  half_day_session: "HALF_PM" | "HALF_AM" | string;
  tracking_status: HalfDayTrackingStatus | string;
  clock_in_at?: string | null;
  clock_out_at?: string | null;
  rest_cutoff_time?: string | null;
  verified_by?: string | null;
  verified_by_name?: string | null;
  verified_at?: string | null;
  notes?: string | null;
}

export interface HalfDayDialogDetails {
  sessionCode: "HALF_PM" | "HALF_AM";
  badgeLabel: string;
  noticeText: string;
  morningSessionTitle: string;
  morningSessionStatus: string;
  morningIsWorking: boolean;
  afternoonSessionTitle: string;
  afternoonSessionStatus: string;
  afternoonIsWorking: boolean;
  timelineSteps: string[];
}

/**
 * Resolves effective single-day or boundary half-day session ("HALF_PM" | "HALF_AM" | null)
 * for displaying the Half-Day Attendance Requirement dialog callout.
 */
export function resolvePrimaryHalfDaySession(
  req?: SessionBearingRequest | null
): "HALF_PM" | "HALF_AM" | null {
  if (!req) return null;
  const sess = String(req.leave_session || req.leaveSession || "").trim().toUpperCase();
  const sSess = String(req.start_session || req.startSession || "").trim().toUpperCase();
  const eSess = String(req.end_session || req.endSession || "").trim().toUpperCase();

  if (sess === "HALF_PM") return "HALF_PM";
  if (sess === "HALF_AM") return "HALF_AM";

  const startStr = String(req.from || req.start_date || "").slice(0, 10);
  const endStr = String(req.to || req.end_date || "").slice(0, 10);
  const isSingleDate = Boolean(startStr && endStr && startStr === endStr);

  if (isSingleDate) {
    if (sSess === "PM" || eSess === "PM") return "HALF_PM";
    if (sSess === "AM" || eSess === "AM") return "HALF_AM";
  } else {
    if (sSess === "PM") return "HALF_PM";
    if (sSess === "AM") return "HALF_AM";
    if (eSess === "PM") return "HALF_PM";
    if (eSess === "AM") return "HALF_AM";
  }

  return null;
}

/**
 * Builds structured copy for Leave Details / Leave Form dialogs explaining Half-Day
 * attendance expectations before/after the rest period and the 5-step HR timeline.
 */
export function getHalfDayDialogDetails(
  req?: SessionBearingRequest | null,
  options: { perspective?: "admin" | "employee" } = {}
): HalfDayDialogDetails | null {
  const sessionCode = resolvePrimaryHalfDaySession(req);
  if (!sessionCode) return null;

  const isEmployee = options.perspective === "employee";

  if (sessionCode === "HALF_PM") {
    return {
      sessionCode: "HALF_PM",
      badgeLabel: "Half Day • Afternoon (PM)",
      noticeText: isEmployee
        ? "You applied for Half Day • Afternoon (PM), which means after the rest period you are On Leave. Before the rest period, you are still required to come to the office and complete Morning Session Clock In & Clock Out."
        : "This staff applied for Half Day • Afternoon (PM), which means after the rest period the staff is On Leave. Before the rest period, the staff still needs to come to the office and complete Morning Session Clock In & Clock Out.",
      morningSessionTitle: "Morning Session (Before Rest • 8:30 AM – 1:00 PM)",
      morningSessionStatus: "Working Session (Clock In & Clock Out Required)",
      morningIsWorking: true,
      afternoonSessionTitle: "Afternoon Session (After Rest • 2:00 PM – 5:30 PM)",
      afternoonSessionStatus: "On Leave (Half Day - Afternoon PM)",
      afternoonIsWorking: false,
      timelineSteps: [
        "Leave Approved",
        "Staff Clock In",
        "Working Session",
        "Clock Out",
        "Afternoon Leave Confirmed",
      ],
    };
  }

  return {
    sessionCode: "HALF_AM",
    badgeLabel: "Half Day • Morning (AM)",
    noticeText: isEmployee
      ? "You applied for Half Day • Morning (AM), which means before the rest period you are On Leave. After the rest period, you are still required to come to the office and complete Afternoon Session Clock In & Clock Out."
      : "This staff applied for Half Day • Morning (AM), which means before the rest period the staff is On Leave. After the rest period, the staff still needs to come to the office and complete Afternoon Session Clock In & Clock Out.",
    morningSessionTitle: "Morning Session (Before Rest • 8:30 AM – 1:00 PM)",
    morningSessionStatus: "On Leave (Half Day - Morning AM)",
    morningIsWorking: false,
    afternoonSessionTitle: "Afternoon Session (After Rest • 2:00 PM – 5:30 PM)",
    afternoonSessionStatus: "Working Session (Clock In & Clock Out Required)",
    afternoonIsWorking: true,
    timelineSteps: [
      "Leave Approved",
      "Morning Leave",
      "Staff Clock In",
      "Clock Out",
      "Half Day Leave Confirmed",
    ],
  };
}

/**
 * Maps the 5 Half-Day Attendance workflow statuses to badge styling and completed step count (out of 5).
 */
export function getHalfDayStatusMeta(status?: string | null): {
  label: HalfDayTrackingStatus;
  badgeClass: string;
  completedStepCount: number;
  isIncomplete: boolean;
} {
  const normalized = String(status || "Pending Attendance").trim();
  switch (normalized) {
    case "Working Session In Progress":
      return {
        label: "Working Session In Progress",
        badgeClass:
          "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/40",
        completedStepCount: 3,
        isIncomplete: false,
      };
    case "Attendance Completed":
      return {
        label: "Attendance Completed",
        badgeClass:
          "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40",
        completedStepCount: 4,
        isIncomplete: false,
      };
    case "Attendance Incomplete":
      return {
        label: "Attendance Incomplete",
        badgeClass:
          "bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/40",
        completedStepCount: 2,
        isIncomplete: true,
      };
    case "Leave Verified":
      return {
        label: "Leave Verified",
        badgeClass:
          "bg-purple-50 text-[#942392] border-purple-300 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/40",
        completedStepCount: 5,
        isIncomplete: false,
      };
    case "Pending Attendance":
    default:
      return {
        label: "Pending Attendance",
        badgeClass:
          "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600",
        completedStepCount: 1,
        isIncomplete: false,
      };
  }
}

export const AUTO_REJECT_LEAVE_REASON =
  "Automatically rejected because the leave was not approved before the leave start date.";

/**
 * Returns today's date in YYYY-MM-DD format in Malaysia Time (Asia/Kuala_Lumpur).
 */
export function getMalaysiaTodayIso(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kuala_Lumpur",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
}

/**
 * Normalizes a date value (YYYY-MM-DD, DD/MM/YYYY, or ISO string) to YYYY-MM-DD.
 */
export function normalizeLeaveIsoDate(value?: string | Date | null): string {
  if (!value) return "";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.slice(0, 10);
    }
    const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) {
      return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    }
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kuala_Lumpur",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/**
 * Returns true if the leave status is still Pending/Awaiting and the start date (DARI)
 * is today or any past date in Malaysia Time.
 */
export function isExpiredPendingLeave(
  status?: string | null,
  startDate?: string | Date | null,
  todayIso: string = getMalaysiaTodayIso()
): boolean {
  const s = String(status || "").trim();
  if (!/^(Pending|Awaiting)/i.test(s)) return false;
  const startIso = normalizeLeaveIsoDate(startDate);
  if (!startIso) return false;
  return startIso <= todayIso;
}

/**
 * Resolves effective status to "Rejected" if a leave request is still Pending
 * and its start date (DARI) is today or earlier.
 */
export function resolveEffectiveLeaveStatus(
  status?: string | null,
  startDate?: string | Date | null,
  fallbackStatus = "Pending HOD"
): string {
  const raw = String(status || "").trim() || fallbackStatus;
  if (isExpiredPendingLeave(raw, startDate)) {
    return "Rejected";
  }
  return raw;
}

/**
 * Ensures an approvalHistory array contains a System Auto-Rejected record when a
 * pending leave has been auto-rejected on or after its start date.
 */
export function ensureAutoRejectApprovalHistory<T extends Record<string, any>>(
  history: T[] | null | undefined,
  priorStatus?: string | null
): T[] {
  const list = Array.isArray(history) ? [...history] : [];
  const hasRejected = list.some((h) => String(h?.status || "").toLowerCase() === "rejected");
  if (hasRejected) return list;

  const rolePart =
    String(priorStatus || "")
      .replace(/^(Pending|Awaiting)\s+/i, "")
      .replace(/\s+Approval$/i, "")
      .trim() || "System";

  list.push({
    id: -1,
    approver_id: "SYSTEM",
    approver_name: "SYSTEM",
    approver_role: rolePart,
    status: "Rejected",
    remarks: AUTO_REJECT_LEAVE_REASON,
    created_at: new Date().toISOString(),
  } as unknown as T);
  return list;
}

export interface SubmissionTimestampBearingRequest {
  id?: string | number | null;
  leave_id?: string | number | null;
  appliedAt?: string | Date | null;
  applied_at?: string | Date | null;
  created_at?: string | Date | null;
  submitted_date?: string | Date | null;
}

/**
 * Extracts the application submission timestamp (created_at / submitted_date / appliedAt),
 * never using leave start_date / from.
 */
export function getLeaveSubmissionDateValue(
  req?: SubmissionTimestampBearingRequest | null
): string | Date | null {
  if (!req) return null;
  return req.appliedAt || req.created_at || req.submitted_date || req.applied_at || null;
}

/**
 * Returns the most recently submitted leave application based on submission timestamp
 * (created_at / submitted_date / appliedAt), never leave start_date.
 */
export function getLatestApplicationBySubmission<T extends SubmissionTimestampBearingRequest>(
  requests: T[] | null | undefined
): T | null {
  if (!Array.isArray(requests) || requests.length === 0) return null;

  const parseTimestamp = (req: T): number => {
    const raw = getLeaveSubmissionDateValue(req);
    if (!raw) return Number.NEGATIVE_INFINITY;
    const ts = raw instanceof Date ? raw.getTime() : new Date(raw).getTime();
    return Number.isFinite(ts) ? ts : Number.NEGATIVE_INFINITY;
  };

  const parseId = (req: T): number => {
    const num = Number(req?.leave_id ?? req?.id);
    return Number.isFinite(num) ? num : 0;
  };

  const sorted = [...requests].sort((a, b) => {
    const diff = parseTimestamp(b) - parseTimestamp(a);
    if (diff !== 0) return diff;
    return parseId(b) - parseId(a);
  });

  return sorted[0] ?? null;
}

/**
 * Formats a leave submission timestamp for the "Latest Application" card in Malaysia time.
 */
export function formatLatestApplicationDate(
  value?: string | Date | null,
  emptyLabel = "No Record"
): string {
  if (!value) return emptyLabel;
  if (typeof value === "string") {
    const isoDateOnly = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoDateOnly) {
      const [, y, m, day] = isoDateOnly;
      const localNoon = new Date(Date.UTC(Number(y), Number(m) - 1, Number(day), 4, 0, 0));
      if (!Number.isNaN(localNoon.getTime())) {
        return localNoon.toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kuala_Lumpur",
        });
      }
    }
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return emptyLabel;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kuala_Lumpur",
  });
}

export interface SearchableLeaveRecord {
  id?: string | number | null;
  leave_id?: string | number | null;
  employee?: string | null;
  full_name?: string | null;
  userId?: string | null;
  user_id?: string | null;
  employee_id?: string | null;
  branch?: string | null;
  department?: string | null;
}

const EXPLICIT_LEAVE_ID_PREFIX_REGEX =
  /^\(?\s*(?:hr\s*approval\s*registry\s*[•·-]?\s*)?(?:leave\s*)?(?:id\s*:?\s*|#)\s*(\d+)\s*\)?$/i;

/**
 * Returns true when the search query is purely targeting a numeric Leave ID (e.g. "77", "#77", "ID: 77", "( ID: 77 )").
 */
export function isPureLeaveIdSearch(rawQuery?: string | null): boolean {
  const q = String(rawQuery ?? "").trim();
  if (!q) return false;
  return /^\d+$/.test(q) || EXPLICIT_LEAVE_ID_PREFIX_REGEX.test(q);
}

/**
 * Matches a leave request against a search query by employee name, employee ID, branch, department, or leave ID.
 */
export function matchesLeaveSearchQuery(
  req?: SearchableLeaveRecord | null,
  rawQuery?: string | null
): boolean {
  const q = String(rawQuery ?? "").trim().toLowerCase();
  if (!q) return true;
  if (!req) return false;

  const leaveIdStr = String(req.id ?? req.leave_id ?? "").trim().toLowerCase();

  const explicitIdMatch = q.match(EXPLICIT_LEAVE_ID_PREFIX_REGEX);
  if (explicitIdMatch) {
    return Boolean(leaveIdStr && leaveIdStr === explicitIdMatch[1].toLowerCase());
  }

  if (leaveIdStr && leaveIdStr.includes(q)) return true;

  const empName = String(req.employee ?? req.full_name ?? "").toLowerCase();
  if (empName && empName.includes(q)) return true;

  const empId = String(req.userId ?? req.user_id ?? req.employee_id ?? "").toLowerCase();
  if (empId && empId.includes(q)) return true;

  const branch = String(req.branch ?? "").toLowerCase();
  if (branch && branch.includes(q)) return true;

  const dept = String(req.department ?? "").toLowerCase();
  if (dept && dept.includes(q)) return true;

  return false;
}

/**
 * Formats a leave date into `12 Dec 2026` style for the printable A4 leave form.
 */
export function formatLeavePrintDate(value?: string | null): string {
  if (!value) return "-";
  const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Converts ALL-CAPS strings (e.g. "MOHD FAIZAL BIN ISMAIL") to Title Case for clean print output.
 */
export function formatLeavePrintText(value?: string | null): string {
  if (!value) return "-";
  const s = String(value).trim();
  if (!s) return "-";
  if (s === s.toUpperCase() && /[A-Z]/.test(s)) {
    return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return s;
}

/**
 * Resolves the human-readable status label used in leave details and printable forms.
 */
export function getLeaveDisplayStatus(
  status?: string | null,
  branch?: string | null,
  companyName?: string | null
): string {
  const s = String(status || "").trim();
  const isRayRent =
    (branch && branch.toUpperCase() === "RAYRENT") ||
    (companyName && companyName.toLowerCase().includes("rayrent"));

  const isRayharVacation =
    (branch && branch.toUpperCase().includes("RV")) ||
    (companyName && companyName.toLowerCase().includes("vacation"));

  if (isRayRent && (s === "Pending MD" || s === "Pending Managing Director")) {
    return "Awaiting Branch Leader Approval";
  }

  if (
    isRayharVacation &&
    (s === "Pending Travel Consultant" ||
      s === "Pending Travel Consultant Approval" ||
      s === "Pending MD" ||
      s === "Pending Managing Director" ||
      s === "Pending HOD")
  ) {
    return "Awaiting Administrative Assistant Approval";
  }

  switch (s) {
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
      if (s && s.startsWith("Pending ")) {
        const rolePart = s.replace(/^Pending\s+/, "");
        return `Awaiting ${rolePart} Approval`;
      }
      return s;
  }
}

/**
 * Formats the PDF / browser print document title for a leave form:
 * `LEAVE REQUEST ( <FULL NAME OF EMPLOYEE> - <BRANCH CODE> (<Proper Case Branch Name>) )`
 */
export function formatLeavePdfTitle(
  employeeName?: string | null,
  branch?: string | null,
  branchName?: string | null
): string {
  const cleanName =
    String(employeeName || "UNKNOWN")
      .trim()
      .replace(/\s+/g, " ")
      .toUpperCase() || "UNKNOWN";
  const cleanBranch =
    String(branch || "HQ")
      .trim()
      .replace(/\s+/g, " ")
      .toUpperCase() || "HQ";

  const rawBranchName = String(branchName || "").trim() || branchMap[cleanBranch] || "";
  let cleanBranchName = toProperCase(rawBranchName);
  const codePrefix = `${cleanBranch} - `;
  if (cleanBranchName.toUpperCase().startsWith(codePrefix)) {
    cleanBranchName = cleanBranchName.slice(codePrefix.length).trim();
  }

  const branchLabel =
    cleanBranchName && cleanBranchName.toUpperCase() !== cleanBranch
      ? `${cleanBranch} (${cleanBranchName})`
      : cleanBranch;

  return `LEAVE REQUEST ( ${cleanName} - ${branchLabel} )`;
}
