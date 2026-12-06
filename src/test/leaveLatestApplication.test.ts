import { describe, expect, it } from "vitest";
import {
  formatLatestApplicationDate,
  getLatestApplicationBySubmission,
  getLeaveSubmissionDateValue,
} from "@/utils/leaveFormat";

describe("Latest Application submission date helpers", () => {
  it("uses created_at / appliedAt rather than leave start date (from)", () => {
    const req = {
      id: "76",
      from: "2026-12-12",
      to: "2026-12-12",
      appliedAt: "2026-12-06T08:16:20.649Z",
    };

    const raw = getLeaveSubmissionDateValue(req);
    expect(raw).toBe("2026-12-06T08:16:20.649Z");
    expect(formatLatestApplicationDate(raw)).toBe("6 Dec 2026");
  });

  it("picks the most recently submitted request even if another request has a later start_date", () => {
    const earlierSubmissionForLaterLeave = {
      id: "70",
      from: "2026-12-28",
      appliedAt: "2026-12-01T09:00:00.000Z",
    };
    const newerSubmissionForEarlierLeave = {
      id: "76",
      from: "2026-12-12",
      appliedAt: "2026-12-06T08:16:20.649Z",
    };

    const latest = getLatestApplicationBySubmission([
      earlierSubmissionForLaterLeave,
      newerSubmissionForEarlierLeave,
    ]);

    expect(latest?.id).toBe("76");
    expect(formatLatestApplicationDate(getLeaveSubmissionDateValue(latest))).toBe("6 Dec 2026");
  });

  it("formats Malaysia-timezone date accurately near midnight UTC", () => {
    // 2026-12-05T16:30:00Z is 2026-12-06 00:30 AM in Asia/Kuala_Lumpur (UTC+8)
    expect(formatLatestApplicationDate("2026-12-05T16:30:00.000Z")).toBe("6 Dec 2026");
  });

  it("returns No Record when submission date is absent or invalid", () => {
    expect(formatLatestApplicationDate(null)).toBe("No Record");
    expect(formatLatestApplicationDate("")).toBe("No Record");
    expect(formatLatestApplicationDate("not-a-date")).toBe("No Record");
  });
});
