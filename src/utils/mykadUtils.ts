/**
 * Malaysian MyKad (NRIC) and Mobile Phone formatting and parsing utility.
 * Follows the standard Malaysian National Registration Department (JPN) format:
 * YYMMDD-SS-####
 */

export interface ParsedMyKad {
  isValid: boolean;
  rawDigits: string;
  formatted: string;
  dob: string | null;          // ISO string: "1990-01-01"
  formattedDob: string | null; // Display string: "01 January 1990"
  age: number | null;
  gender: 'Male' | 'Female' | null;
  stateCode: string | null;
}

export function formatMyKad(val: string): string {
  if (!val) return '';
  const digits = val.replace(/\D/g, '').slice(0, 12);
  if (digits.length <= 6) return digits;
  if (digits.length <= 8) return `${digits.slice(0, 6)}-${digits.slice(6)}`;
  return `${digits.slice(0, 6)}-${digits.slice(6, 8)}-${digits.slice(8)}`;
}

export function parseMyKad(val: string): ParsedMyKad {
  const emptyResult: ParsedMyKad = {
    isValid: false,
    rawDigits: '',
    formatted: '',
    dob: null,
    formattedDob: null,
    age: null,
    gender: null,
    stateCode: null
  };

  if (!val) return emptyResult;
  const digits = val.replace(/\D/g, '');
  const formatted = formatMyKad(digits);

  if (digits.length < 6) {
    return { ...emptyResult, rawDigits: digits, formatted };
  }

  const yy = parseInt(digits.slice(0, 2), 10);
  const mm = parseInt(digits.slice(2, 4), 10);
  const dd = parseInt(digits.slice(4, 6), 10);

  // Validate basic date ranges
  if (isNaN(yy) || isNaN(mm) || isNaN(dd) || mm < 1 || mm > 12 || dd < 1 || dd > 31) {
    return { ...emptyResult, rawDigits: digits, formatted };
  }

  // Century heuristic: 
  // Malaysian convention: 00-30 = 2000s, 31-99 = 1900s
  const currentYear = new Date().getFullYear();
  const year = yy > 30 ? 1900 + yy : 2000 + yy;

  const birthDate = new Date(year, mm - 1, dd);
  // Verify date validity (e.g. Feb 30th is invalid)
  if (birthDate.getFullYear() !== year || birthDate.getMonth() !== (mm - 1) || birthDate.getDate() !== dd) {
    return { ...emptyResult, rawDigits: digits, formatted };
  }

  // Age calculation: Current year − Birth year, then subtract 1 if birthday hasn't occurred yet this year
  const today = new Date();
  let age = today.getFullYear() - year;
  const monthDiff = today.getMonth() - (mm - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dd)) {
    age--;
  }

  // Gender calculation: 12th digit (last digit of MyKad)
  // Odd = Male (1, 3, 5, 7, 9)
  // Even = Female (0, 2, 4, 6, 8)
  let gender: 'Male' | 'Female' | null = null;
  if (digits.length >= 12) {
    const lastDigit = parseInt(digits[11], 10);
    gender = (lastDigit % 2 !== 0) ? 'Male' : 'Female';
  } else if (digits.length >= 7) {
    // If partially typed up to last digit
    const lastDigit = parseInt(digits[digits.length - 1], 10);
    if (!isNaN(lastDigit)) {
      gender = (lastDigit % 2 !== 0) ? 'Male' : 'Female';
    }
  }

  const stateCode = digits.length >= 8 ? digits.slice(6, 8) : null;
  const isoDob = `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const formattedDob = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  }).format(birthDate);

  return {
    isValid: digits.length === 12,
    rawDigits: digits,
    formatted,
    dob: isoDob,
    formattedDob,
    age: Math.max(0, age),
    gender,
    stateCode
  };
}

export function formatMalaysianPhone(val: string): string {
  if (!val) return '';
  const digits = val.replace(/\D/g, '').slice(0, 11);
  if (digits.startsWith('011')) {
    if (digits.length > 3) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    return digits;
  }
  if (digits.startsWith('01')) {
    if (digits.length > 3) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    return digits;
  }
  return digits;
}

/**
 * Formats a date string or Date object into standard "DD Month YYYY" format.
 * (e.g. "04 November 2026", "15 January 2025")
 * Safely parses date-only strings (YYYY-MM-DD) to prevent timezone date shifting.
 */
export function formatDisplayDate(dateVal: string | Date | null | undefined): string {
  if (!dateVal) return "-";
  if (typeof dateVal === "string") {
    const trimmed = dateVal.trim();
    if (!trimmed || trimmed === "—" || trimmed === "-") return "-";
    const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (dateOnlyMatch && !trimmed.includes("T") && !trimmed.includes(" ")) {
      const year = parseInt(dateOnlyMatch[1], 10);
      const monthIndex = parseInt(dateOnlyMatch[2], 10) - 1;
      const day = parseInt(dateOnlyMatch[3], 10);
      const d = new Date(year, monthIndex, day);
      return d.toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });
    }
  }
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });
}

/**
 * Safely parses an ISO YYYY-MM-DD string into a local Date at midnight without UTC offset shift.
 */
export function parseLocalDate(dateStr: string | null | undefined): Date | undefined {
  if (!dateStr) return undefined;
  const trimmed = String(dateStr).trim();
  const m = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const d = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    return isNaN(d.getTime()) ? undefined : d;
  }
  const fallback = new Date(trimmed);
  return isNaN(fallback.getTime()) ? undefined : fallback;
}

export function isFutureJoinDate(
  dateVal: string | Date | null | undefined,
  referenceDate?: Date
): boolean {
  if (!dateVal) return false;
  return calculateWorkExperience(dateVal, referenceDate).isFuture;
}

export interface WorkExperienceResult {
  isValid: boolean;
  isFuture: boolean;
  totalDays: number;
  years: number;
  months: number;
  days: number;
  totalDaysLabel: string;
  durationLabel: string;
}

/**
 * Calculates inclusive work experience from Date of Join up to today (Malaysia time, UTC+8)
 * or an optional referenceDate.
 * Example (on 30 Nov 2026):
 *   - 2025-01-01 -> Total Days: 699 Days, Duration: 1 year 11 months
 *   - 2026-01-01 -> Total Days: 334 Days, Duration: 11 months
 */
export function calculateWorkExperience(
  joinDateVal: string | Date | null | undefined,
  referenceDate?: Date
): WorkExperienceResult {
  const invalid: WorkExperienceResult = {
    isValid: false,
    isFuture: false,
    totalDays: 0,
    years: 0,
    months: 0,
    days: 0,
    totalDaysLabel: "0 Days",
    durationLabel: "0 months",
  };

  if (!joinDateVal) return invalid;

  let joinY: number;
  let joinM: number; // 0-indexed
  let joinD: number;

  if (joinDateVal instanceof Date) {
    if (isNaN(joinDateVal.getTime())) return invalid;
    joinY = joinDateVal.getFullYear();
    joinM = joinDateVal.getMonth();
    joinD = joinDateVal.getDate();
  } else {
    const trimmed = String(joinDateVal).trim();
    if (!trimmed) return invalid;
    const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    const dmyMatch = !isoMatch ? trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/) : null;
    if (isoMatch) {
      joinY = parseInt(isoMatch[1], 10);
      joinM = parseInt(isoMatch[2], 10) - 1;
      joinD = parseInt(isoMatch[3], 10);
    } else if (dmyMatch) {
      joinD = parseInt(dmyMatch[1], 10);
      joinM = parseInt(dmyMatch[2], 10) - 1;
      joinY = parseInt(dmyMatch[3], 10);
    } else {
      const parsed = new Date(trimmed);
      if (isNaN(parsed.getTime())) return invalid;
      joinY = parsed.getFullYear();
      joinM = parsed.getMonth();
      joinD = parsed.getDate();
    }
  }

  const checkJoin = new Date(Date.UTC(joinY, joinM, joinD));
  if (
    checkJoin.getUTCFullYear() !== joinY ||
    checkJoin.getUTCMonth() !== joinM ||
    checkJoin.getUTCDate() !== joinD
  ) {
    return invalid;
  }

  let todayY: number;
  let todayM: number; // 0-indexed
  let todayD: number;

  if (referenceDate && !isNaN(referenceDate.getTime())) {
    todayY = referenceDate.getFullYear();
    todayM = referenceDate.getMonth();
    todayD = referenceDate.getDate();
  } else {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kuala_Lumpur",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const yStr = parts.find((p) => p.type === "year")?.value;
    const mStr = parts.find((p) => p.type === "month")?.value;
    const dStr = parts.find((p) => p.type === "day")?.value;
    if (yStr && mStr && dStr) {
      todayY = parseInt(yStr, 10);
      todayM = parseInt(mStr, 10) - 1;
      todayD = parseInt(dStr, 10);
    } else {
      const now = new Date();
      todayY = now.getFullYear();
      todayM = now.getMonth();
      todayD = now.getDate();
    }
  }

  const startUtc = Date.UTC(joinY, joinM, joinD);
  const todayUtc = Date.UTC(todayY, todayM, todayD);

  if (startUtc > todayUtc) {
    return {
      isValid: true,
      isFuture: true,
      totalDays: 0,
      years: 0,
      months: 0,
      days: 0,
      totalDaysLabel: "0 Days",
      durationLabel: "0 years, 0 months, 0 days",
    };
  }

  // Inclusive total days ("Currently working here" includes today)
  const endExclUtc = Date.UTC(todayY, todayM, todayD + 1);
  const totalDays = Math.round((endExclUtc - startUtc) / 86400000);

  // Exact calendar breakdown (years, months, days) from join date to today
  const makeClampedUtc = (y: number, m: number, d: number) => {
    const targetMonthDate = new Date(Date.UTC(y, m, 1));
    const clampedY = targetMonthDate.getUTCFullYear();
    const clampedM = targetMonthDate.getUTCMonth();
    const maxDay = new Date(Date.UTC(clampedY, clampedM + 1, 0)).getUTCDate();
    return Date.UTC(clampedY, clampedM, Math.min(d, maxDay));
  };

  let years = 0;
  while (makeClampedUtc(joinY + years + 1, joinM, joinD) <= todayUtc) {
    years += 1;
  }

  let months = 0;
  while (makeClampedUtc(joinY + years, joinM + months + 1, joinD) <= todayUtc) {
    months += 1;
  }

  const anchorUtc = makeClampedUtc(joinY + years, joinM + months, joinD);
  const days = Math.max(0, Math.round((todayUtc - anchorUtc) / 86400000));

  const totalDaysLabel = `${totalDays} ${totalDays === 1 ? "Day" : "Days"}`;
  const durationLabel = `${years} ${years === 1 ? "year" : "years"}, ${months} ${months === 1 ? "month" : "months"}, ${days} ${days === 1 ? "day" : "days"}`;

  return {
    isValid: true,
    isFuture: false,
    totalDays,
    years,
    months,
    days,
    totalDaysLabel,
    durationLabel,
  };
}
