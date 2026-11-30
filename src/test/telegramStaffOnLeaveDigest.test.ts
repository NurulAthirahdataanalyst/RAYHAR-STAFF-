import { describe, it, expect } from "vitest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const {
  formatDigestLeaveType,
  resolveLeaveDaySession,
  buildStaffOnLeaveTodayMessage,
  buildHalfDayAttendanceTelegramMessage,
  extractStaffOnLeaveMessageDateIso,
} = require("../../backend/services/telegramService.js");

describe("Telegram Staff On Leave Today digest & Half-Day Attendance formatting", () => {
  it("normalizes English and Malay leave type variants consistently", () => {
    expect(formatDigestLeaveType("Annual/Emergency Leave")).toBe("Annual & Emergency Leave");
    expect(formatDigestLeaveType("Annual & Emergency Leave")).toBe("Annual & Emergency Leave");
    expect(formatDigestLeaveType("Annual Leave")).toBe("Annual & Emergency Leave");
    expect(formatDigestLeaveType("Emergency Leave")).toBe("Annual & Emergency Leave");
    expect(formatDigestLeaveType("Cuti Tahunan")).toBe("Annual & Emergency Leave");
    expect(formatDigestLeaveType("Replacement Leave")).toBe("Replacement Leave");
    expect(formatDigestLeaveType("Cuti Ganti")).toBe("Replacement Leave");
    expect(formatDigestLeaveType("Sick Leave")).toBe("Sick Leave");
    expect(formatDigestLeaveType("Cuti Sakit")).toBe("Sick Leave");
    expect(formatDigestLeaveType("Unpaid Leave")).toBe("Unpaid Leave");
    expect(formatDigestLeaveType("Cuti Tanpa Gaji")).toBe("Unpaid Leave");
    expect(formatDigestLeaveType("Maternity Leave")).toBe("Maternity Leave");
    expect(formatDigestLeaveType("Compassionate Leave")).toBe("Compassionate Leave");
  });

  it("formats Half Day PM, Half Day AM, and Full Day Leave attendance requirements without clock times", () => {
    const html = buildStaffOnLeaveTodayMessage(
      [
        {
          full_name: "MUHAMMAD HAFIZ BIN AHMAD",
          company_name: "Ray Rent Travels",
          leave_type: "Annual/Emergency Leave",
          leave_session: "HALF_PM",
          start_date: "2026-11-30",
          end_date: "2026-11-30",
        },
        {
          full_name: "SITI NUR AINA",
          company_name: "Rayhar Travels",
          leave_type: "Annual/Emergency Leave",
          leave_session: "FULL",
          start_date: "2026-11-30",
          end_date: "2026-11-30",
        },
      ],
      "2026-11-30"
    );

    expect(html).toBe(
      [
        "🏖️ <b>Staff On Leave Today</b>",
        "<i>30 November 2026</i>",
        "",
        "<b>Annual &amp; Emergency Leave</b>",
        "",
        "• MUHAMMAD HAFIZ BIN AHMAD • Ray Rent Travels",
        "  Half Day - Afternoon (PM)",
        "  Morning: Working Session (Clock In &amp; Clock Out Required)",
        "  Afternoon: On Leave",
        "",
        "• SITI NUR AINA • Rayhar Travels",
        "  🏖️ Full Day Leave",
      ].join("\n")
    );
  });

  it("combines Malay and English variants and supports Half Day AM session requirements", () => {
    const html = buildStaffOnLeaveTodayMessage(
      [
        {
          full_name: "AHMAD BIN ALI",
          company_name: "Rayhar Travels",
          leave_type: "Cuti Tahunan",
          leave_session: "HALF_AM",
          start_date: "2026-11-28",
          end_date: "2026-11-28",
        },
        {
          full_name: "NURUL AINA BINTI ZAINAL",
          company_name: "Rayhar Travels",
          leave_type: "Cuti Sakit",
        },
      ],
      "2026-11-28"
    );

    expect(html).toBe(
      [
        "🏖️ <b>Staff On Leave Today</b>",
        "<i>28 November 2026</i>",
        "",
        "<b>Annual &amp; Emergency Leave</b>",
        "",
        "• AHMAD BIN ALI • Rayhar Travels",
        "  Half Day - Morning (AM)",
        "  Morning: On Leave",
        "  Afternoon: Working Session (Clock In &amp; Clock Out Required)",
        "",
        "<b>Sick Leave</b>",
        "",
        "• NURUL AINA BINTI ZAINAL • Rayhar Travels",
        "  🏖️ Full Day Leave",
      ].join("\n")
    );
  });

  it("resolves multi-day boundary half-day sessions per target date", () => {
    const multiLeave = {
      leave_session: "MULTI_HALF",
      start_session: "PM",
      end_session: "AM",
      start_date: "2026-11-30",
      end_date: "2026-12-02",
    };
    expect(resolveLeaveDaySession(multiLeave, "2026-11-30")).toBe("HALF_PM");
    expect(resolveLeaveDaySession(multiLeave, "2026-12-01")).toBe("FULL");
    expect(resolveLeaveDaySession(multiLeave, "2026-12-02")).toBe("HALF_AM");
  });

  it("builds all 3 Half Day PM Attendance Telegram lifecycle messages (Started, Completed, Incomplete)", () => {
    // 1. Started (8:02 AM MYT = 00:02 UTC)
    const startedMsg = buildHalfDayAttendanceTelegramMessage({
      stage: "started",
      half_day_session: "HALF_PM",
      full_name: "Muhammad Hafiz Bin Ahmad",
      leave_date: "2026-11-30",
      clock_in_at: "2026-11-30T00:02:00.000Z",
      clock_out_at: null,
    });
    expect(startedMsg).toBe(
      [
        "📌 <b>Half Day PM Attendance Started</b>",
        "",
        "<b>Employee:</b>",
        "MUHAMMAD HAFIZ BIN AHMAD",
        "",
        "<b>Date:</b>",
        "30 November 2026",
        "",
        "☀️ Morning Working Session",
        "",
        "⏰ Clock In: 8:02 AM",
        "⏰ Clock Out: Pending",
        "",
        "🟡 Attendance Status:",
        "Working Session In Progress",
        "",
        "🏖️ Afternoon Session:",
        "Pending Verification",
      ].join("\n")
    );

    // 2. Completed (Clock Out 12:35 PM MYT = 04:35 UTC)
    const completedMsg = buildHalfDayAttendanceTelegramMessage({
      stage: "completed",
      half_day_session: "HALF_PM",
      full_name: "Muhammad Hafiz Bin Ahmad",
      leave_date: "2026-11-30",
      clock_in_at: "2026-11-30T00:02:00.000Z",
      clock_out_at: "2026-11-30T04:35:00.000Z",
    });
    expect(completedMsg).toBe(
      [
        "📌 <b>Half Day PM Attendance Completed</b>",
        "",
        "<b>Employee:</b>",
        "MUHAMMAD HAFIZ BIN AHMAD",
        "",
        "<b>Date:</b>",
        "30 November 2026",
        "",
        "☀️ Morning Working Session",
        "",
        "⏰ Clock In: 8:02 AM",
        "⏰ Clock Out: 12:35 PM",
        "",
        "✅ Attendance Status:",
        "Completed",
        "",
        "🏖️ Afternoon Session:",
        "On Leave (Approved Half Day PM)",
      ].join("\n")
    );

    // 3. Incomplete (Clock Out Not Recorded before rest period)
    const incompleteMsg = buildHalfDayAttendanceTelegramMessage({
      stage: "incomplete",
      half_day_session: "HALF_PM",
      full_name: "Muhammad Hafiz Bin Ahmad",
      leave_date: "2026-11-30",
      clock_in_at: "2026-11-30T00:02:00.000Z",
      clock_out_at: null,
    });
    expect(incompleteMsg).toBe(
      [
        "⚠️ <b>Half Day PM Attendance Incomplete</b>",
        "",
        "<b>Employee:</b>",
        "MUHAMMAD HAFIZ BIN AHMAD",
        "",
        "<b>Date:</b>",
        "30 November 2026",
        "",
        "☀️ Morning Working Session",
        "",
        "⏰ Clock In: 8:02 AM",
        "⏰ Clock Out: Not Recorded",
        "",
        "🔴 Attendance Status:",
        "Pending HR Review",
        "",
        "🏖️ Afternoon Session:",
        "Approved Half Day PM Leave",
      ].join("\n")
    );
  });

  it("returns empty string when no staff are on leave and preserves pinned date extraction", () => {
    expect(buildStaffOnLeaveTodayMessage([], "2026-11-28")).toBe("");

    const html = buildStaffOnLeaveTodayMessage(
      [
        {
          full_name: "SITI IZZATI BIN IZZAT",
          company_name: "Ray Rent Travels",
          leave_type: "Replacement Leave",
        },
      ],
      "2026-11-28"
    );
    const plainTelegramText = html.replace(/<[^>]+>/g, "");
    expect(extractStaffOnLeaveMessageDateIso({ text: plainTelegramText })).toBe("2026-11-28");
  });
});
