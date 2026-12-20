import { LeaveTenurePolicy, LeaveTenureTier, LeaveTypeSetting } from "@/modules/multi-company/types/multiCompany.types";
import { calculateWorkExperience } from "@/utils/mykadUtils";
import { roundLeaveDays } from "@/utils/leaveFormat";

export interface CompanyLeavePolicyData {
  leave_types?: LeaveTypeSetting[];
  tenure_policy?: LeaveTenurePolicy;
}

export interface CalculatedLeaveAllocation {
  annualDays: number;
  medicalDays: number;
  replacementDays: number;
  unpaidDays: number;
  source: "tenure" | "default";
  tierLabel: string | null;
  serviceYears: number | null;
}

const DEFAULT_ANNUAL_TIERS: LeaveTenureTier[] = [
  { min_years: 0, max_years: 2, days: 8 },
  { min_years: 2, max_years: 5, days: 12 },
  { min_years: 5, max_years: null, days: 16 },
];

const DEFAULT_MEDICAL_TIERS: LeaveTenureTier[] = [
  { min_years: 0, max_years: 2, days: 14 },
  { min_years: 2, max_years: 5, days: 18 },
  { min_years: 5, max_years: null, days: 22 },
];

function findMatchingTier(tiers: LeaveTenureTier[], serviceYears: number): LeaveTenureTier | null {
  if (!Array.isArray(tiers) || tiers.length === 0) return null;
  const sorted = [...tiers].sort((a, b) => Number(b.min_years || 0) - Number(a.min_years || 0));
  for (const tier of sorted) {
    const minY = Number(tier.min_years ?? 0);
    const maxY =
      tier.max_years === null || tier.max_years === undefined || String(tier.max_years).trim() === ""
        ? null
        : Number(tier.max_years);
    if (serviceYears >= minY && (maxY === null || serviceYears < maxY)) {
      return tier;
    }
  }
  return null;
}

function formatTierLabel(tier: LeaveTenureTier | null): string | null {
  if (!tier) return null;
  const minY = Number(tier.min_years ?? 0);
  const maxY =
    tier.max_years === null || tier.max_years === undefined || String(tier.max_years).trim() === ""
      ? null
      : Number(tier.max_years);
  if (maxY === null) return `${minY}+ yrs tier`;
  return `${minY}–${maxY} yrs tier`;
}

/**
 * Calculates the 4 Leave Allocation values (Annual & Emergency, Sick, Replacement, Unpaid)
 * based on a company's Leave Policy configured in Settings > Leave & Approvals.
 *
 * Rule:
 * - If Tenure Policy is enabled AND a valid Date of Join is provided:
 *   Annual & Sick Leave match the configured tenure tiers (completed years of service),
 *   while Replacement & Unpaid Leave use the company's default entitlements.
 * - Otherwise (Tenure Policy disabled OR Date of Join empty):
 *   All 4 leave types use the company's default entitlements.
 */
export function calculatePolicyLeaveAllocation(
  policy: CompanyLeavePolicyData | null | undefined,
  joinDate?: string | Date | null,
  referenceDate?: Date
): CalculatedLeaveAllocation {
  const leaveTypes = Array.isArray(policy?.leave_types) ? policy!.leave_types! : [];

  const findDefault = (targetName: string, fallback: number): number => {
    const match = leaveTypes.find(
      (l) => String(l.leave_type || "").trim().toLowerCase() === targetName.toLowerCase()
    );
    if (!match || match.default_entitlement_days === null || match.default_entitlement_days === undefined) {
      return fallback;
    }
    return roundLeaveDays(match.default_entitlement_days, fallback);
  };

  const defaultAnnual = findDefault("Annual Leave", 14);
  const defaultMedical = findDefault("Sick Leave", 14);
  const defaultReplacement = findDefault("Replacement Leave", 0);
  const defaultUnpaid = findDefault("Unpaid Leave", 30);

  const tenurePolicy = policy?.tenure_policy;
  const tenureEnabled = tenurePolicy ? tenurePolicy.enabled !== false : false;

  if (tenureEnabled && joinDate) {
    const exp = calculateWorkExperience(joinDate, referenceDate);
    if (exp.isValid && !exp.isFuture) {
      const serviceYears = Math.max(0, Number(exp.years || 0));
      const annualTiers =
        Array.isArray(tenurePolicy?.annual_tiers) && tenurePolicy!.annual_tiers.length > 0
          ? tenurePolicy!.annual_tiers
          : DEFAULT_ANNUAL_TIERS;
      const medicalTiers =
        Array.isArray(tenurePolicy?.medical_tiers) && tenurePolicy!.medical_tiers.length > 0
          ? tenurePolicy!.medical_tiers
          : DEFAULT_MEDICAL_TIERS;

      const matchedAnnual = findMatchingTier(annualTiers, serviceYears);
      const matchedMedical = findMatchingTier(medicalTiers, serviceYears);

      return {
        annualDays: matchedAnnual ? roundLeaveDays(matchedAnnual.days, defaultAnnual) : defaultAnnual,
        medicalDays: matchedMedical ? roundLeaveDays(matchedMedical.days, defaultMedical) : defaultMedical,
        replacementDays: defaultReplacement,
        unpaidDays: defaultUnpaid,
        source: "tenure",
        tierLabel: formatTierLabel(matchedAnnual || matchedMedical),
        serviceYears,
      };
    }
  }

  return {
    annualDays: defaultAnnual,
    medicalDays: defaultMedical,
    replacementDays: defaultReplacement,
    unpaidDays: defaultUnpaid,
    source: "default",
    tierLabel: null,
    serviceYears: null,
  };
}
