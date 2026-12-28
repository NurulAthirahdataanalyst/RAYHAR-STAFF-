import { describe, it, expect } from "vitest";
import {
  computeHalfAwareLeaveDays,
  formatLeaveBalance,
  formatLeaveDays,
  formatLeavePdfTitle,
  formatSignedLeaveDays,
  getCompactSessionBadge,
  getHalfDayDialogDetails,
  getHalfDayStatusMeta,
  getLeaveSessionLabel,
  HALF_DAY_TRACKING_STATUSES,
  roundLeaveDays,
} from "@/utils/leaveFormat";

describe("Leave 14.0 Days formatting & Idea A + B Half-Day calculations", () => {
  it("formats whole and half-day balances consistently to 1 decimal place (14.0 Days)", () => {
    expect(formatLeaveDays(14)).toBe("14.0");
    expect(formatLeaveDays(13.5)).toBe("13.5");
    expect(formatLeaveDays(0.5)).toBe("0.5");
    expect(formatLeaveDays(0)).toBe("0.0");

    expect(formatLeaveBalance(14)).toBe("14.0 Days");
    expect(formatLeaveBalance(1)).toBe("1.0 Days");
    expect(formatLeaveBalance(0.5)).toBe("0.5 Days");
    expect(formatLeaveBalance(roundLeaveDays(14 - 0.5))).toBe("13.5 Days");

    expect(formatSignedLeaveDays(0.5, "Days")).toBe("+0.5 Days");
    expect(formatSignedLeaveDays(-0.5, "Days")).toBe("-0.5 Days");
  });

  it("calculates Idea A single half-day leave as 0.5 days", () => {
    expect(
      computeHalfAwareLeaveDays({
        baseDays: 1,
        durationMode: "half",
        halfDaySession: "AM",
      })
    ).toBe(0.5);

    expect(
      computeHalfAwareLeaveDays({
        baseDays: 1,
        durationMode: "half",
        halfDaySession: "PM",
      })
    ).toBe(0.5);
  });

  it("calculates Idea B multi-day + half-day boundary combinations (e.g. 1.5, 2.5 days)", () => {
    // 2 calendar working days: Full Day 1 + Morning (AM) Day 2 = 1.5 Days
    expect(
      computeHalfAwareLeaveDays({
        baseDays: 2,
        durationMode: "full",
        startSession: "FULL",
        endSession: "AM",
      })
    ).toBe(1.5);

    // 3 calendar working days: Afternoon (PM) Day 1 + Full Day 2 + Full Day 3 = 2.5 Days
    expect(
      computeHalfAwareLeaveDays({
        baseDays: 3,
        durationMode: "full",
        startSession: "PM",
        endSession: "FULL",
      })
    ).toBe(2.5);

    // 2 calendar working days: Afternoon (PM) Day 1 + Morning (AM) Day 2 = 1.0 Day
    expect(
      computeHalfAwareLeaveDays({
        baseDays: 2,
        durationMode: "full",
        startSession: "PM",
        endSession: "AM",
      })
    ).toBe(1.0);
  });

  it("renders descriptive and compact session labels for Idea A and Idea B requests", () => {
    expect(
      getLeaveSessionLabel({
        leaveSession: "HALF_AM",
        from: "2026-12-01",
        to: "2026-12-01",
        days: 0.5,
      })
    ).toBe("Half Day • Morning (AM)");
    expect(getCompactSessionBadge({ leaveSession: "HALF_PM" })).toBe("HALF • PM");

    expect(
      getLeaveSessionLabel({
        leaveSession: "MULTI_HALF",
        startSession: "FULL",
        endSession: "AM",
        from: "2026-12-01",
        to: "2026-12-02",
        days: 1.5,
      })
    ).toBe("End: Morning (AM)");
    expect(
      getCompactSessionBadge({
        leaveSession: "MULTI_HALF",
        startSession: "FULL",
        endSession: "AM",
        from: "2026-12-01",
        to: "2026-12-02",
        days: 1.5,
      })
    ).toBe("END AM");
  });

  it("provides clear Half-Day PM dialog notice, 5-step HR timeline, and all 5 tracking statuses", () => {
    expect(HALF_DAY_TRACKING_STATUSES).toEqual([
      "Pending Attendance",
      "Working Session In Progress",
      "Attendance Completed",
      "Attendance Incomplete",
      "Leave Verified",
    ]);

    const pmDetails = getHalfDayDialogDetails(
      {
        leaveSession: "HALF_PM",
        from: "2026-11-30",
        to: "2026-11-30",
        days: 0.5,
      },
      { perspective: "admin" }
    );
    expect(pmDetails).not.toBeNull();
    expect(pmDetails?.sessionCode).toBe("HALF_PM");
    expect(pmDetails?.noticeText).toContain("Half Day • Afternoon (PM)");
    expect(pmDetails?.noticeText).toContain("Before the rest period");
    expect(pmDetails?.morningIsWorking).toBe(true);
    expect(pmDetails?.afternoonIsWorking).toBe(false);
    expect(pmDetails?.timelineSteps).toEqual([
      "Leave Approved",
      "Staff Clock In",
      "Working Session",
      "Clock Out",
      "Afternoon Leave Confirmed",
    ]);

    expect(getHalfDayStatusMeta("Pending Attendance").completedStepCount).toBe(1);
    expect(getHalfDayStatusMeta("Working Session In Progress").completedStepCount).toBe(3);
    expect(getHalfDayStatusMeta("Attendance Completed").completedStepCount).toBe(4);
    expect(getHalfDayStatusMeta("Attendance Incomplete").isIncomplete).toBe(true);
    expect(getHalfDayStatusMeta("Leave Verified").completedStepCount).toBe(5);
  });

  it("formats leave request PDF title with uppercase full name and branch code + proper-case name", () => {
    expect(formatLeavePdfTitle("Siti Nur Faqieha Binti Duis", "hq")).toBe(
      "LEAVE REQUEST ( SITI NUR FAQIEHA BINTI DUIS - HQ (Rayhar HQ) )"
    );
    expect(formatLeavePdfTitle("Siti Nur Faqieha Binti Duis", "hq", "Casa Limbong")).toBe(
      "LEAVE REQUEST ( SITI NUR FAQIEHA BINTI DUIS - HQ (Casa Limbong) )"
    );
    expect(formatLeavePdfTitle("  mohd   faizal bin ismail ", " rayrent ")).toBe(
      "LEAVE REQUEST ( MOHD FAIZAL BIN ISMAIL - RAYRENT (Rayhar Rent) )"
    );
    expect(formatLeavePdfTitle("Ali Bin Abu", "kmm", "Kemaman")).toBe(
      "LEAVE REQUEST ( ALI BIN ABU - KMM (Kemaman) )"
    );
    expect(formatLeavePdfTitle(undefined, null)).toBe(
      "LEAVE REQUEST ( UNKNOWN - HQ (Rayhar HQ) )"
    );
    expect(formatLeavePdfTitle("Ali", "XYZ")).toBe("LEAVE REQUEST ( ALI - XYZ )");
  });
});
