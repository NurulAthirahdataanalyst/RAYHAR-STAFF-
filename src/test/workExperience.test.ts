import { describe, it, expect } from "vitest";
import { calculateWorkExperience, formatMyKad, parseMyKad } from "@/utils/mykadUtils";

describe("calculateWorkExperience", () => {
  it("computes 699 Days and full year/month/day breakdown for 2025-01-01 on 2026-11-30", () => {
    const refDate = new Date(2026, 10, 30); // 30 Nov 2026
    const res = calculateWorkExperience("2025-01-01", refDate);
    expect(res.isValid).toBe(true);
    expect(res.isFuture).toBe(false);
    expect(res.totalDays).toBe(699);
    expect(res.totalDaysLabel).toBe("699 Days");
    expect(res.durationLabel).toBe("1 year, 10 months, 29 days");
  });

  it("computes 334 Days and full year/month/day breakdown for 2026-01-01 on 2026-11-30", () => {
    const refDate = new Date(2026, 10, 30);
    const res = calculateWorkExperience("2026-01-01", refDate);
    expect(res.isValid).toBe(true);
    expect(res.isFuture).toBe(false);
    expect(res.totalDays).toBe(334);
    expect(res.totalDaysLabel).toBe("334 Days");
    expect(res.durationLabel).toBe("0 years, 10 months, 29 days");
  });

  it("computes days for less than 1 month of experience", () => {
    const refDate = new Date(2026, 10, 30);
    const res = calculateWorkExperience("2026-11-19", refDate);
    expect(res.isValid).toBe(true);
    expect(res.totalDays).toBe(12);
    expect(res.totalDaysLabel).toBe("12 Days");
    expect(res.durationLabel).toBe("0 years, 0 months, 11 days");
  });

  it("handles future join date gracefully", () => {
    const refDate = new Date(2026, 10, 30);
    const res = calculateWorkExperience("2026-12-15", refDate);
    expect(res.isValid).toBe(true);
    expect(res.isFuture).toBe(true);
    expect(res.totalDays).toBe(0);
    expect(res.totalDaysLabel).toBe("0 Days");
    expect(res.durationLabel).toBe("0 years, 0 months, 0 days");
  });

  it("handles invalid or empty input", () => {
    expect(calculateWorkExperience("").isValid).toBe(false);
    expect(calculateWorkExperience(null).isValid).toBe(false);
    expect(calculateWorkExperience("2026-02-31").isValid).toBe(false);
  });
});

describe("MyKad IC formatting and parsing", () => {
  it("formats and parses valid MyKad IC numbers", () => {
    expect(formatMyKad("040307110236")).toBe("040307-11-0236");
    const parsed = parseMyKad("040307-11-0236");
    expect(parsed.isValid).toBe(true);
    expect(parsed.dob).toBe("2004-03-07");
    expect(parsed.gender).toBe("Female");
  });
});
