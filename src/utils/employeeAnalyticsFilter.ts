/**
 * Extract the calendar year (Asia/Kuala_Lumpur for ISO timestamps) from a leave start_date.
 */
export function getLeaveRecordYear(startDate: unknown): number | null {
  if (!startDate) return null;
  if (startDate instanceof Date) {
    return Number.isNaN(startDate.getTime()) ? null : startDate.getFullYear();
  }
  const str = String(startDate).trim();
  if (!str) return null;
  if (!str.includes("T")) {
    const match = str.match(/^(\d{4})/);
    return match ? parseInt(match[1], 10) : null;
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  const klYear = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
  }).format(parsed);
  const yearNum = parseInt(klYear, 10);
  return Number.isFinite(yearNum) ? yearNum : null;
}

/**
 * Filter an employee's leave requests by selected modal status and selected analytics year.
 */
export function filterEmployeeLeavesByStatusAndYear<T extends { status?: string; start_date?: unknown }>(
  leaves: T[] | null | undefined,
  viewStatus: "Approved" | "Pending" | "Rejected" | null,
  monthYear: string
): T[] {
  if (!Array.isArray(leaves) || !viewStatus) return [];
  const parsedYear = parseInt(String(monthYear || "").split("-")[0], 10);
  const targetYear = Number.isFinite(parsedYear) ? parsedYear : null;
  const targetStatus = viewStatus.toLowerCase().trim();

  return leaves.filter((req) => {
    const status = String(req?.status || "").toLowerCase().trim();
    const statusMatches = targetStatus === "pending" ? status.includes("pending") : status === targetStatus;
    if (!statusMatches) return false;
    if (targetYear === null) return true;
    return getLeaveRecordYear(req?.start_date) === targetYear;
  });
}
