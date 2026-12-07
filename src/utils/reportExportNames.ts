export type WorkforceReportType =
  | "stability"
  | "trends"
  | "leave"
  | "financial"
  | "outstation"
  | "company_leave";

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
