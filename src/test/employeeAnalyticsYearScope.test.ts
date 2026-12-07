import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { filterEmployeeLeavesByStatusAndYear, getLeaveRecordYear } from "../utils/employeeAnalyticsFilter";

const require = createRequire(import.meta.url);
const {
  resolveAnalyticsPeriod,
  summarizeLeavesForYear,
  getRecordYear,
} = require("../../backend/employeeAnalyticsHelper");

describe("employeeAnalyticsHelper", () => {
  // Dec 7, 2026 12:00 MYT (04:00 UTC)
  const dec2026Now = new Date("2026-12-07T04:00:00Z");

  it("keeps 2027-all scoped to 2027 and flags both month and year as future", () => {
    const period = resolveAnalyticsPeriod("all", "2027", dec2026Now);
    expect(period.yearNum).toBe(2027);
    expect(period.monthYearNum).toBe(2027);
    expect(period.targetMonthPrefix).toBe("2027-12");
    expect(period.yearsToFetch).toEqual([2027]);
    expect(period.isFutureMonth).toBe(true);
    expect(period.isFutureYear).toBe(true);
    expect(period.isCurrentMonth).toBe(false);
    expect(period.isCurrentYear).toBe(false);
  });

  it("parses both YYYY-MM and bare MM month formats cleanly", () => {
    const fullYm = resolveAnalyticsPeriod("2027-03", "2027", dec2026Now);
    expect(fullYm.monthYearNum).toBe(2027);
    expect(fullYm.monthIdx).toBe(2);
    expect(fullYm.targetMonthPrefix).toBe("2027-03");
    expect(fullYm.isFutureMonth).toBe(true);

    const bareM = resolveAnalyticsPeriod("11", "2026", dec2026Now);
    expect(bareM.monthYearNum).toBe(2026);
    expect(bareM.monthIdx).toBe(10);
    expect(bareM.targetMonthPrefix).toBe("2026-11");
    expect(bareM.isFutureMonth).toBe(false);
    expect(bareM.isCurrentMonth).toBe(false);
  });

  it("resolves 2026-all to current December 2026 non-future period", () => {
    const period = resolveAnalyticsPeriod("all", "2026", dec2026Now);
    expect(period.yearNum).toBe(2026);
    expect(period.targetMonthPrefix).toBe("2026-12");
    expect(period.yearsToFetch).toEqual([2026]);
    expect(period.isFutureMonth).toBe(false);
    expect(period.isFutureYear).toBe(false);
    expect(period.isCurrentMonth).toBe(true);
    expect(period.isCurrentYear).toBe(true);
  });

  it("filters leave counts and days strictly to the requested yearNum", () => {
    const leaves = [
      { leave_id: 77, leave_type: "Annual/Emergency Leave", start_date: "2026-12-12", days: 1, status: "Approved" },
      { leave_id: 75, leave_type: "Annual/Emergency Leave", start_date: "2026-12-01", days: 0.5, status: "Approved" },
      { leave_id: 78, leave_type: "Annual/Emergency Leave", start_date: "2026-12-15", days: 1, status: "Pending HR" },
      { leave_id: 79, leave_type: "Sick Leave", start_date: "2026-11-10", days: 1, status: "Rejected" },
    ];

    const summary2027 = summarizeLeavesForYear(leaves, 2027);
    expect(summary2027.approvedApplications).toBe(0);
    expect(summary2027.pendingLeaves).toBe(0);
    expect(summary2027.rejectedLeaves).toBe(0);
    expect(summary2027.annualTaken).toBe(0);

    const summary2026 = summarizeLeavesForYear(leaves, 2026);
    expect(summary2026.approvedApplications).toBe(2);
    expect(summary2026.pendingLeaves).toBe(1);
    expect(summary2026.rejectedLeaves).toBe(1);
    expect(summary2026.annualTaken).toBe(1.5);
  });

  it("extracts record years safely from strings and Date objects", () => {
    expect(getRecordYear("2026-12-12")).toBe(2026);
    expect(getRecordYear("2025-12-31T16:00:00.000Z")).toBe(2026);
    expect(getRecordYear(new Date(2026, 11, 12))).toBe(2026);
  });
});

describe("filterEmployeeLeavesByStatusAndYear", () => {
  const sampleLeaves = [
    { leave_id: 77, leave_type: "Annual/Emergency Leave", start_date: "2026-12-12", days: 1, status: "Approved" },
    { leave_id: 75, leave_type: "Annual/Emergency Leave", start_date: "2026-12-01", days: 0.5, status: "Approved" },
    { leave_id: 80, leave_type: "Annual/Emergency Leave", start_date: "2027-01-05", days: 1, status: "Pending HR" },
  ];

  it("returns 0 approved leaves for 2027 when all approved leaves are in 2026", () => {
    expect(filterEmployeeLeavesByStatusAndYear(sampleLeaves, "Approved", "2027-all")).toEqual([]);
  });

  it("returns only matching year and status records", () => {
    const approved2026 = filterEmployeeLeavesByStatusAndYear(sampleLeaves, "Approved", "2026-all");
    expect(approved2026.map((l) => l.leave_id)).toEqual([77, 75]);

    const pending2027 = filterEmployeeLeavesByStatusAndYear(sampleLeaves, "Pending", "2027-all");
    expect(pending2027.map((l) => l.leave_id)).toEqual([80]);
  });

  it("handles UTC midnight prior-day timestamps in Asia/Kuala_Lumpur", () => {
    expect(getLeaveRecordYear("2025-12-31T16:00:00.000Z")).toBe(2026);
    expect(getLeaveRecordYear("2026-12-31T16:00:00.000Z")).toBe(2027);
  });
});
