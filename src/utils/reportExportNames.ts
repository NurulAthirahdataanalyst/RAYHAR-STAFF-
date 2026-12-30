export type WorkforceReportType =
  | "stability"
  | "trends"
  | "leave"
  | "financial"
  | "outstation"
  | "company_leave"
  | "personnel";

export interface ReportNamingInput {
  reportType: WorkforceReportType;
  periodMode?: "year" | "month";
  month?: string | number | null;
  year: string | number;
  isOwnDataOnly?: boolean;
  userName?: string | null;
  companyNames?: string[];
  isAllCompanies?: boolean;
}

export interface ReportNamingResult {
  baseFileName: string;
  csvFileName: string;
  xlsxFileName: string;
  sheetName: string;
  pdfTitle: string;
}

const REPORT_TYPE_TOKENS: Record<
  WorkforceReportType,
  { fileLabel: string; sheetPrefix: string; toastModuleLabel: string }
> = {
  trends: {
    fileLabel: "Attendance",
    sheetPrefix: "attendance",
    toastModuleLabel: "Attendance report",
  },
  stability: {
    fileLabel: "Attendance",
    sheetPrefix: "attendance",
    toastModuleLabel: "Attendance report",
  },
  leave: {
    fileLabel: "Leave",
    sheetPrefix: "leave",
    toastModuleLabel: "Leave Utilization report",
  },
  outstation: {
    fileLabel: "Outstation",
    sheetPrefix: "outstation",
    toastModuleLabel: "Outstation Assignment report",
  },
  company_leave: {
    fileLabel: "Company_Leave",
    sheetPrefix: "company-leave",
    toastModuleLabel: "Company Leave Calendar report",
  },
  financial: {
    fileLabel: "Financial",
    sheetPrefix: "financial",
    toastModuleLabel: "Financial report",
  },
  personnel: {
    fileLabel: "Personnel_Information",
    sheetPrefix: "personnel",
    toastModuleLabel: "Personnel Information report",
  },
};

export function buildWorkforceReportToast(
  reportType: WorkforceReportType,
  recordCount?: number
): { title: string; description: string } {
  const moduleLabel =
    REPORT_TYPE_TOKENS[reportType]?.toastModuleLabel ||
    `${String(reportType)} report`;
  const countSuffix =
    typeof recordCount === "number" && Number.isFinite(recordCount)
      ? ` (${recordCount} ${recordCount === 1 ? "record" : "records"})`
      : "";
  return {
    title: "Export Completed",
    description: `${moduleLabel} successfully generated${countSuffix}.`,
  };
}

function toTitleWord(word: string): string {
  if (!word) return "";
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/**
 * Formats company name(s) into a safe filename prefix.
 * Examples:
 * - "Rayhar Travels" -> "Rayhar"
 * - "Ray Rent Travels" / "RayRent" -> "Ray_Rent"
 * - Multiple / All Companies -> "Rayhar_Group"
 */
export function formatCompanyReportPrefix(
  companyNames?: string[],
  isAllCompanies = false
): string {
  const cleanedList = (Array.isArray(companyNames) ? companyNames : [])
    .map((name) => String(name || "").trim())
    .filter(Boolean);

  if (isAllCompanies || cleanedList.length > 1) {
    return "Rayhar_Group";
  }

  const single = cleanedList[0];
  if (!single) return "Rayhar";

  if (/^ray\s*rent(?:\s+travels?)?$/i.test(single)) {
    return "Ray_Rent";
  }

  const stripped = single
    .replace(/\b(sdn\.?\s*bhd\.?|bhd\.?|travels?)\b/gi, "")
    .replace(/[^a-zA-Z0-9\s_-]+/g, " ")
    .trim();

  if (!stripped) return "Rayhar";

  return stripped
    .split(/\s+/)
    .map(toTitleWord)
    .join("_");
}

/**
 * Builds standardized file names and Excel sheet names for Workforce Reports & Analytics.
 * Examples:
 * - Rayhar Travels + Attendance Trends + Month 12/2026 -> "Rayhar_Attendance_Report_12_2026", sheet "attendance-12-2026"
 * - Rayhar Travels + Leave Utilization + Month 12/2026 -> "Rayhar_Leave_Report_12_2026", sheet "leave-12-2026"
 * - Ray Rent Travels + Leave Utilization + Month 12/2026 -> "Ray_Rent_Leave_Report_12_2026", sheet "leave-12-2026"
 */
export function buildWorkforceReportNames(
  input: ReportNamingInput
): ReportNamingResult {
  const {
    reportType,
    periodMode,
    month,
    year,
    isOwnDataOnly = false,
    userName,
    companyNames,
    isAllCompanies = false,
  } = input;

  const meta = REPORT_TYPE_TOKENS[reportType] || {
    fileLabel: String(reportType).toUpperCase(),
    sheetPrefix: String(reportType).toLowerCase(),
  };

  const yearStr = String(year ?? new Date().getFullYear()).trim();
  const rawMonth = month === null || month === undefined ? "" : String(month).trim();
  const isYearly =
    periodMode === "year" ||
    !rawMonth ||
    rawMonth.toLowerCase() === "all";

  const paddedMonth = !isYearly
    ? String(parseInt(rawMonth, 10) || rawMonth).padStart(2, "0")
    : "";

  const periodFileSuffix = isYearly ? yearStr : `${paddedMonth}_${yearStr}`;
  const periodSheetSuffix = isYearly ? yearStr : `${paddedMonth}-${yearStr}`;

  const cleanUser = String(userName || "My")
    .trim()
    .replace(/\s+/g, "_");
  const companyPrefix = formatCompanyReportPrefix(companyNames, isAllCompanies);
  const reportPrefix = isOwnDataOnly
    ? `Personal_${cleanUser}_`
    : `${companyPrefix}_`;

  const baseFileName = `${reportPrefix}${meta.fileLabel}_Report_${periodFileSuffix}`;
  const sheetName = `${meta.sheetPrefix}-${periodSheetSuffix}`.slice(0, 31);

  return {
    baseFileName,
    csvFileName: `${baseFileName}.csv`,
    xlsxFileName: `${baseFileName}.xlsx`,
    sheetName,
    pdfTitle: baseFileName.replace(/_/g, " "),
  };
}

/**
 * Formats a Date into local YYYY-MM-DD (avoiding UTC off-by-one shifts).
 */
export function formatLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Formats a full company name into a safe Title_Case filename token
 * while preserving suffixes such as "Sdn Bhd" and "Travels".
 */
export function formatFullCompanyFileToken(companyName?: string | null): string {
  const cleaned = String(companyName || "")
    .replace(/[^a-zA-Z0-9\s_-]+/g, " ")
    .replace(/[_-]+/g, " ")
    .trim();

  if (!cleaned) return "Rayhar_Travels";

  return cleaned
    .split(/\s+/)
    .map(toTitleWord)
    .join("_");
}

/**
 * Builds an employee CSV export filename based on the full company name
 * (preserving suffixes such as "Sdn Bhd" and "Travels", Title Case, underscores for spaces)
 * and the browser's local date.
 * Examples:
 * - "WORLD CURRENCY SDN BHD" -> "Employee_World_Currency_Sdn_Bhd_2026-12-30.csv"
 * - "Ray Rent" -> "Employee_Ray_Rent_2026-12-30.csv"
 * - "Rayhar Travels" -> "Employee_Rayhar_Travels_2026-12-30.csv"
 */
export function buildEmployeeExportFileName(
  companyName?: string | null,
  date: Date = new Date()
): string {
  return `Employee_${formatFullCompanyFileToken(companyName)}_${formatLocalIsoDate(date)}.csv`;
}

/**
 * Builds standardized file names and Excel sheet names for the Personnel Information report
 * in Workforce Reports & Analytics.
 * Examples:
 * - Single company: "Personnel_Information_World_Currency_Sdn_Bhd_2026-12-30"
 * - Multiple / All companies: "Personnel_Information_Rayhar_Group_2026-12-30"
 * - Own Data Only: "Personal_<UserName>_Personnel_Information_2026-12-30"
 */
export function buildPersonnelReportNames(input: {
  companyNames?: string[];
  isAllCompanies?: boolean;
  isOwnDataOnly?: boolean;
  userName?: string | null;
  date?: Date;
}): ReportNamingResult {
  const {
    companyNames,
    isAllCompanies = false,
    isOwnDataOnly = false,
    userName,
    date = new Date(),
  } = input;

  const dateStr = formatLocalIsoDate(date);
  const cleanedList = (Array.isArray(companyNames) ? companyNames : [])
    .map((name) => String(name || "").trim())
    .filter(Boolean);

  let baseFileName: string;
  if (isOwnDataOnly) {
    const cleanUser = String(userName || "My")
      .trim()
      .replace(/[^a-zA-Z0-9\s_-]+/g, " ")
      .replace(/\s+/g, "_") || "My";
    baseFileName = `Personal_${cleanUser}_Personnel_Information_${dateStr}`;
  } else if (isAllCompanies || cleanedList.length > 1) {
    baseFileName = `Personnel_Information_Rayhar_Group_${dateStr}`;
  } else {
    baseFileName = `Personnel_Information_${formatFullCompanyFileToken(cleanedList[0])}_${dateStr}`;
  }

  return {
    baseFileName,
    csvFileName: `${baseFileName}.csv`,
    xlsxFileName: `${baseFileName}.xlsx`,
    sheetName: `personnel-${dateStr}`.slice(0, 31),
    pdfTitle: baseFileName.replace(/_/g, " "),
  };
}
