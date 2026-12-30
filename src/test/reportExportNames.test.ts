import { describe, expect, it } from "vitest";
import {
  buildEmployeeExportFileName,
  buildPersonnelReportNames,
  buildWorkforceReportNames,
  buildWorkforceReportToast,
  formatCompanyReportPrefix,
} from "@/utils/reportExportNames";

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

  it("prefixes file names with the selected company name", () => {
    const rayhar = buildWorkforceReportNames({
      reportType: "leave",
      periodMode: "month",
      month: "12",
      year: "2026",
      companyNames: ["Rayhar Travels"],
    });
    expect(rayhar.baseFileName).toBe("Rayhar_Leave_Report_12_2026");
    expect(rayhar.sheetName).toBe("leave-12-2026");

    const rayRent = buildWorkforceReportNames({
      reportType: "leave",
      periodMode: "month",
      month: "12",
      year: "2026",
      companyNames: ["Ray Rent Travels"],
    });
    expect(rayRent.baseFileName).toBe("Ray_Rent_Leave_Report_12_2026");
    expect(rayRent.xlsxFileName).toBe("Ray_Rent_Leave_Report_12_2026.xlsx");
    expect(rayRent.sheetName).toBe("leave-12-2026");

    const rayRentUpper = buildWorkforceReportNames({
      reportType: "trends",
      periodMode: "year",
      month: "all",
      year: "2026",
      companyNames: ["RAY RENT TRAVELS"],
    });
    expect(rayRentUpper.baseFileName).toBe("Ray_Rent_Attendance_Report_2026");
    expect(rayRentUpper.sheetName).toBe("attendance-2026");

    expect(formatCompanyReportPrefix(["RayRent"])).toBe("Ray_Rent");
    expect(formatCompanyReportPrefix(["Rayhar Vacation"])).toBe("Rayhar_Vacation");
    expect(
      formatCompanyReportPrefix(["Rayhar Travels", "Ray Rent Travels"], true)
    ).toBe("Rayhar_Group");
  });

  it("formats Export Completed toast messages per module", () => {
    expect(buildWorkforceReportToast("trends", 91)).toEqual({
      title: "Export Completed",
      description: "Attendance report successfully generated (91 records).",
    });
    expect(buildWorkforceReportToast("leave", 16)).toEqual({
      title: "Export Completed",
      description: "Leave Utilization report successfully generated (16 records).",
    });
    expect(buildWorkforceReportToast("outstation", 1)).toEqual({
      title: "Export Completed",
      description: "Outstation Assignment report successfully generated (1 record).",
    });
    expect(buildWorkforceReportToast("company_leave")).toEqual({
      title: "Export Completed",
      description: "Company Leave Calendar report successfully generated.",
    });
  });
});

describe("buildEmployeeExportFileName", () => {
  const fixedDate = new Date(2026, 11, 30, 0, 30, 0); // 2026-12-30 00:30 local time

  it("keeps full company name in Title Case with underscores and local date", () => {
    expect(buildEmployeeExportFileName("WORLD CURRENCY SDN BHD", fixedDate)).toBe(
      "Employee_World_Currency_Sdn_Bhd_2026-12-30.csv"
    );
    expect(buildEmployeeExportFileName("Ray Rent", fixedDate)).toBe(
      "Employee_Ray_Rent_2026-12-30.csv"
    );
    expect(buildEmployeeExportFileName("Rayhar Travels", fixedDate)).toBe(
      "Employee_Rayhar_Travels_2026-12-30.csv"
    );
  });

  it("sanitizes punctuation and falls back to Rayhar_Travels when empty", () => {
    expect(buildEmployeeExportFileName("World Currency Sdn. Bhd.", fixedDate)).toBe(
      "Employee_World_Currency_Sdn_Bhd_2026-12-30.csv"
    );
    expect(buildEmployeeExportFileName("", fixedDate)).toBe(
      "Employee_Rayhar_Travels_2026-12-30.csv"
    );
    expect(buildEmployeeExportFileName(null, fixedDate)).toBe(
      "Employee_Rayhar_Travels_2026-12-30.csv"
    );
  });
});

describe("buildPersonnelReportNames", () => {
  const fixedDate = new Date(2026, 11, 30, 0, 30, 0);

  it("formats single company with full company name and local date", () => {
    const res = buildPersonnelReportNames({
      companyNames: ["WORLD CURRENCY SDN BHD"],
      date: fixedDate,
    });
    expect(res.baseFileName).toBe("Personnel_Information_World_Currency_Sdn_Bhd_2026-12-30");
    expect(res.csvFileName).toBe("Personnel_Information_World_Currency_Sdn_Bhd_2026-12-30.csv");
    expect(res.xlsxFileName).toBe("Personnel_Information_World_Currency_Sdn_Bhd_2026-12-30.xlsx");
    expect(res.sheetName).toBe("personnel-2026-12-30");
    expect(res.pdfTitle).toBe("Personnel Information World Currency Sdn Bhd 2026-12-30");
  });

  it("uses Rayhar_Group when multiple or all companies are selected", () => {
    const allRes = buildPersonnelReportNames({
      companyNames: ["Rayhar Travels", "Ray Rent Travels", "WORLD CURRENCY SDN BHD"],
      isAllCompanies: true,
      date: fixedDate,
    });
    expect(allRes.csvFileName).toBe("Personnel_Information_Rayhar_Group_2026-12-30.csv");

    const multiRes = buildPersonnelReportNames({
      companyNames: ["Rayhar Travels", "Ray Rent Travels"],
      date: fixedDate,
    });
    expect(multiRes.xlsxFileName).toBe("Personnel_Information_Rayhar_Group_2026-12-30.xlsx");
  });

  it("uses Personal prefix when Own Data Only scope is active", () => {
    const ownRes = buildPersonnelReportNames({
      companyNames: ["Rayhar Travels"],
      isOwnDataOnly: true,
      userName: "Nurul Athirah",
      date: fixedDate,
    });
    expect(ownRes.csvFileName).toBe("Personal_Nurul_Athirah_Personnel_Information_2026-12-30.csv");
  });

  it("formats toast message for personnel report", () => {
    expect(buildWorkforceReportToast("personnel", 42)).toEqual({
      title: "Export Completed",
      description: "Personnel Information report successfully generated (42 records).",
    });
  });
});
