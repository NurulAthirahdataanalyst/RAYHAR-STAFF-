import { describe, expect, it } from "vitest";
import { buildWorkforceReportNames } from "@/utils/reportExportNames";

describe("buildWorkforceReportNames", () => {
  it("formats Attendance Trends for Month period", () => {
    const res = buildWorkforceReportNames({
      reportType: "trends",
      periodMode: "month",
      month: "12",
      year: "2026",
    });

    expect(res.baseFileName).toBe("Rayhar_Attendance_Report_12_2026");
    expect(res.xlsxFileName).toBe("Rayhar_Attendance_Report_12_2026.xlsx");
    expect(res.csvFileName).toBe("Rayhar_Attendance_Report_12_2026.csv");
    expect(res.sheetName).toBe("attendance-12-2026");
  });

  it("formats Attendance Trends for Year period", () => {
    const res = buildWorkforceReportNames({
      reportType: "trends",
      periodMode: "year",
      month: "all",
      year: "2026",
    });

    expect(res.baseFileName).toBe("Rayhar_Attendance_Report_2026");
    expect(res.xlsxFileName).toBe("Rayhar_Attendance_Report_2026.xlsx");
    expect(res.csvFileName).toBe("Rayhar_Attendance_Report_2026.csv");
    expect(res.sheetName).toBe("attendance-2026");
  });

  it("formats Leave Utilization for Month period", () => {
    const res = buildWorkforceReportNames({
      reportType: "leave",
      periodMode: "month",
      month: "12",
      year: "2026",
    });

    expect(res.baseFileName).toBe("Rayhar_Leave_Report_12_2026");
    expect(res.xlsxFileName).toBe("Rayhar_Leave_Report_12_2026.xlsx");
    expect(res.csvFileName).toBe("Rayhar_Leave_Report_12_2026.csv");
    expect(res.sheetName).toBe("leave-12-2026");
  });

  it("formats Leave Utilization for Year period", () => {
    const res = buildWorkforceReportNames({
      reportType: "leave",
      periodMode: "year",
      month: "all",
      year: "2026",
    });

    expect(res.baseFileName).toBe("Rayhar_Leave_Report_2026");
    expect(res.xlsxFileName).toBe("Rayhar_Leave_Report_2026.xlsx");
    expect(res.csvFileName).toBe("Rayhar_Leave_Report_2026.csv");
    expect(res.sheetName).toBe("leave-2026");
  });

  it("zero-pads single-digit months", () => {
    const res = buildWorkforceReportNames({
      reportType: "leave",
      periodMode: "month",
      month: "6",
      year: "2026",
    });

    expect(res.baseFileName).toBe("Rayhar_Leave_Report_06_2026");
    expect(res.sheetName).toBe("leave-06-2026");
  });
});
