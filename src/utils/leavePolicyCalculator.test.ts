import { describe, it, expect } from "vitest";
import { calculatePolicyLeaveAllocation, CompanyLeavePolicyData } from "./leavePolicyCalculator";

const samplePolicy: CompanyLeavePolicyData = {
  leave_types: [
    { company_id: 1, leave_type: "Annual Leave", default_entitlement_days: 14, escalate_to_parent: true, mc_required: false },
    { company_id: 1, leave_type: "Sick Leave", default_entitlement_days: 14, escalate_to_parent: true, mc_required: true },
    { company_id: 1, leave_type: "Replacement Leave", default_entitlement_days: 0, escalate_to_parent: true, mc_required: false },
    { company_id: 1, leave_type: "Unpaid Leave", default_entitlement_days: 30, escalate_to_parent: true, mc_required: false },
  ],
  tenure_policy: {
    enabled: true,
    effective_year: 2027,
    annual_tiers: [
      { min_years: 0, max_years: 2, days: 8 },
      { min_years: 2, max_years: 5, days: 12 },
      { min_years: 5, max_years: null, days: 16 },
    ],
    medical_tiers: [
      { min_years: 0, max_years: 2, days: 14 },
      { min_years: 2, max_years: 5, days: 18 },
      { min_years: 5, max_years: null, days: 22 },
    ],
  },
};

describe("calculatePolicyLeaveAllocation", () => {
  const refDate = new Date("2026-12-20T00:00:00Z");

  it("uses 0-2 yrs tenure tier when Tenure Policy is enabled and staff joined recently", () => {
    const res = calculatePolicyLeaveAllocation(samplePolicy, "2026-12-16", refDate);
    expect(res.source).toBe("tenure");
    expect(res.annualDays).toBe(8);
    expect(res.medicalDays).toBe(14);
    expect(res.replacementDays).toBe(0);
    expect(res.unpaidDays).toBe(30);
    expect(res.tierLabel).toBe("0–2 yrs tier");
  });

  it("uses 2-5 yrs tenure tier when staff has 3 years of service", () => {
    const res = calculatePolicyLeaveAllocation(samplePolicy, "2023-06-01", refDate);
    expect(res.source).toBe("tenure");
    expect(res.annualDays).toBe(12);
    expect(res.medicalDays).toBe(18);
    expect(res.tierLabel).toBe("2–5 yrs tier");
  });

  it("uses 5+ yrs tenure tier when staff has 6 years of service", () => {
    const res = calculatePolicyLeaveAllocation(samplePolicy, "2020-01-15", refDate);
    expect(res.source).toBe("tenure");
    expect(res.annualDays).toBe(16);
    expect(res.medicalDays).toBe(22);
    expect(res.tierLabel).toBe("5+ yrs tier");
  });

  it("falls back to company defaults when Date of Join is empty", () => {
    const res = calculatePolicyLeaveAllocation(samplePolicy, "", refDate);
    expect(res.source).toBe("default");
    expect(res.annualDays).toBe(14);
    expect(res.medicalDays).toBe(14);
    expect(res.replacementDays).toBe(0);
    expect(res.unpaidDays).toBe(30);
  });

  it("uses company defaults when Tenure Policy is disabled", () => {
    const disabledPolicy: CompanyLeavePolicyData = {
      ...samplePolicy,
      leave_types: [
        { company_id: 2, leave_type: "Annual Leave", default_entitlement_days: 4, escalate_to_parent: true, mc_required: false },
        { company_id: 2, leave_type: "Sick Leave", default_entitlement_days: 10, escalate_to_parent: true, mc_required: true },
        { company_id: 2, leave_type: "Replacement Leave", default_entitlement_days: 2, escalate_to_parent: true, mc_required: false },
        { company_id: 2, leave_type: "Unpaid Leave", default_entitlement_days: 15, escalate_to_parent: true, mc_required: false },
      ],
      tenure_policy: { ...samplePolicy.tenure_policy!, enabled: false },
    };
    const res = calculatePolicyLeaveAllocation(disabledPolicy, "2020-01-15", refDate);
    expect(res.source).toBe("default");
    expect(res.annualDays).toBe(4);
    expect(res.medicalDays).toBe(10);
    expect(res.replacementDays).toBe(2);
    expect(res.unpaidDays).toBe(15);
  });
});
