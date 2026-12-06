import { describe, expect, it } from "vitest";
import { isPureLeaveIdSearch, matchesLeaveSearchQuery } from "@/utils/leaveFormat";

describe("Leave search filter by employee or leave ID", () => {
  const sample = {
    id: 77,
    employee: "MOHD FAIZAL BIN ISMAIL",
    userId: "E050",
    branch: "RAYRENT",
    department: "Rental Coordinator",
  };

  it("matches numeric leave ID directly (e.g. 77)", () => {
    expect(matchesLeaveSearchQuery(sample, "77")).toBe(true);
    expect(matchesLeaveSearchQuery(sample, "99")).toBe(false);
    expect(isPureLeaveIdSearch("77")).toBe(true);
  });

  it("matches explicit ID prefixes copied from Telegram or HR Approval Registry", () => {
    expect(matchesLeaveSearchQuery(sample, "ID: 77")).toBe(true);
    expect(matchesLeaveSearchQuery(sample, "( ID: 77 )")).toBe(true);
    expect(matchesLeaveSearchQuery(sample, "#77")).toBe(true);
    expect(matchesLeaveSearchQuery(sample, "HR APPROVAL REGISTRY • ID: 77")).toBe(true);
    expect(matchesLeaveSearchQuery(sample, "ID: 7")).toBe(false);
    expect(isPureLeaveIdSearch("( ID: 77 )")).toBe(true);
  });

  it("still matches employee name, employee ID, branch, and department", () => {
    expect(matchesLeaveSearchQuery(sample, "faizal")).toBe(true);
    expect(matchesLeaveSearchQuery(sample, "E050")).toBe(true);
    expect(matchesLeaveSearchQuery(sample, "rayrent")).toBe(true);
    expect(matchesLeaveSearchQuery(sample, "rental")).toBe(true);
    expect(isPureLeaveIdSearch("faizal")).toBe(false);
    expect(isPureLeaveIdSearch("E050")).toBe(false);
  });
});
