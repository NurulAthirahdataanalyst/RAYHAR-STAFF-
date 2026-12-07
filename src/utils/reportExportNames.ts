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
  { fileLabel: string; sheetPrefix: string }
> = {
  trends: { fileLabel: "Attendance", sheetPrefix: "attendance" },
  stability: { fileLabel: "Attendance", sheetPrefix: "attendance" },
  leave: { fileLabel: "Leave", sheetPrefix: "leave" },
  outstation: { fileLabel: "Outstation", sheetPrefix: "outstation" },
  company_leave: { fileLabel: "Company_Leave", sheetPrefix: "company-leave" },
  financial: { fileLabel: "Financial", sheetPrefix: "financial" },
};

/**
 * Builds standardized file names and Excel sheet names for Workforce Reports & Analytics.
 * Examples:
 * - Attendance Trends + Month 12/2026 -> "Rayhar_Attendance_Report_12_2026", sheet "attendance-12-2026"
 * - Attendance Trends + Year 2026 -> "Rayhar_Attendance_Report_2026", sheet "attendance-2026"
 * - Leave Utilization + Month 12/2026 -> "Rayhar_Leave_Report_12_2026", sheet "leave-12-2026"
 * - Leave Utilization + Year 2026 -> "Rayhar_Leave_Report_2026", sheet "leave-2026"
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
  const reportPrefix = isOwnDataOnly ? `Personal_${cleanUser}_` : "Rayhar_";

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
