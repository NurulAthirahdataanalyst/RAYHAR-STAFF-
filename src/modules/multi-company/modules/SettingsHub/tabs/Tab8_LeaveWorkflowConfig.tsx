import React, { useState, useEffect, useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  CalendarDays,
  ShieldCheck,
  Check,
  ArrowDown,
  Save,
  Loader2,
  FileText,
  Palmtree,
  RotateCcw,
  Clock,
  HeartPulse,
  Coins,
  AlertCircle,
  Building2,
  Plus,
  Trash2,
  TrendingUp
} from 'lucide-react';
import { toast } from 'sonner';
import { useCompany } from '../../../contexts/CompanyContext';
import { multiCompanyApi } from '../../../services/multiCompanyApi';
import { LeaveTypeSetting, LeaveTenureTier } from '../../../types/multiCompany.types';
import { ApprovalBuilder } from '../../../workflow/ApprovalBuilder';
import { toProperCase } from '@/utils/branchUtils';
import { formatLeaveDays, roundLeaveDays } from '@/utils/leaveFormat';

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

export const Tab8_LeaveWorkflowConfig: React.FC<{ readOnly?: boolean }> = ({ readOnly = false }) => {
  const { companies, activeCompany } = useCompany();
  const [selectedCompanyId, setSelectedCompanyId] = useState<number>(activeCompany?.id || 1);
  const [leaveTypes, setLeaveTypes] = useState<LeaveTypeSetting[]>([]);
  const [escalateToParent, setEscalateToParent] = useState(true);
  const [mcRequired, setMcRequired] = useState(true);
  const [allowHalfDay, setAllowHalfDay] = useState(true);

  // 4 Leave Types State (stored as 0.5-capable numbers, rendered as 14.0 Days)
  // 1. Annual & Emergency Leave
  const [annualDays, setAnnualDays] = useState(14.0);
  const [emergencyDays, setEmergencyDays] = useState(5.0);

  // 2. Replacement Leave (Cuti Ganti)
  const [replacementDays, setReplacementDays] = useState(0.0);

  // 3. Unpaid Leave (Cuti Tanpa Gaji)
  const [unpaidDays, setUnpaidDays] = useState(30.0);

  // 4. Medical Leave (Sick Leave)
  const [sickDays, setSickDays] = useState(14.0);

  // Tenure-Based Entitlement Policy State
  const [tenurePolicyEnabled, setTenurePolicyEnabled] = useState(true);
  const [tenureEffectiveYear, setTenureEffectiveYear] = useState(2027);
  const [annualTiers, setAnnualTiers] = useState<LeaveTenureTier[]>(DEFAULT_ANNUAL_TIERS);
  const [medicalTiers, setMedicalTiers] = useState<LeaveTenureTier[]>(DEFAULT_MEDICAL_TIERS);

  const [editingField, setEditingField] = useState<string | null>(null);
  const [editingRawValue, setEditingRawValue] = useState<string>('');

  const [savingPolicies, setSavingPolicies] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (activeCompany) setSelectedCompanyId(activeCompany.id);
  }, [activeCompany]);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail?.companyId) {
        setSelectedCompanyId(e.detail.companyId);
      }
    };
    window.addEventListener('rayhar_company_switched', handler);
    return () => window.removeEventListener('rayhar_company_switched', handler);
  }, []);

  useEffect(() => {
    const fetchLeaveData = async () => {
      try {
        setLoading(true);
        const data = await multiCompanyApi.getLeaveSettings(selectedCompanyId);
        setLeaveTypes(data.leave_types);

        const annual = data.leave_types.find(l => l.leave_type === 'Annual Leave');
        const sick = data.leave_types.find(l => l.leave_type === 'Sick Leave');
        const emerg = data.leave_types.find(l => l.leave_type === 'Emergency Leave');
        const rep = data.leave_types.find(l => l.leave_type === 'Replacement Leave');
        const unpaid = data.leave_types.find(l => l.leave_type === 'Unpaid Leave');

        if (annual) setAnnualDays(roundLeaveDays(annual.default_entitlement_days, 14));
        if (sick) setSickDays(roundLeaveDays(sick.default_entitlement_days, 14));
        if (emerg) setEmergencyDays(roundLeaveDays(emerg.default_entitlement_days, 5));
        if (rep) setReplacementDays(roundLeaveDays(rep.default_entitlement_days, 0));
        if (unpaid) setUnpaidDays(roundLeaveDays(unpaid.default_entitlement_days, 30));

        if (annual) {
          setEscalateToParent(annual.escalate_to_parent !== false);
          setAllowHalfDay(annual.allow_half_day !== false);
        }
        if (sick) setMcRequired(sick.mc_required !== false);

        if (data.tenure_policy) {
          setTenurePolicyEnabled(data.tenure_policy.enabled !== false);
          setTenureEffectiveYear(Number(data.tenure_policy.effective_year || 2027));
          setAnnualTiers(
            Array.isArray(data.tenure_policy.annual_tiers) && data.tenure_policy.annual_tiers.length > 0
              ? data.tenure_policy.annual_tiers
              : DEFAULT_ANNUAL_TIERS
          );
          setMedicalTiers(
            Array.isArray(data.tenure_policy.medical_tiers) && data.tenure_policy.medical_tiers.length > 0
              ? data.tenure_policy.medical_tiers
              : DEFAULT_MEDICAL_TIERS
          );
        } else {
          setTenurePolicyEnabled(true);
          setTenureEffectiveYear(2027);
          setAnnualTiers(DEFAULT_ANNUAL_TIERS);
          setMedicalTiers(DEFAULT_MEDICAL_TIERS);
        }
      } catch (err) {
        console.error('Failed to load leave settings:', err);
      } finally {
        setLoading(false);
      }
    };
    void fetchLeaveData();
  }, [selectedCompanyId]);

  const handleSavePolicies = async () => {
    if (readOnly) {
      toast.error("View-only access: you do not have permission to edit leave policies.");
      return;
    }
    try {
      setSavingPolicies(true);
      const nextAnnual = roundLeaveDays(annualDays, 14);
      const nextSick = roundLeaveDays(sickDays, 14);
      const nextEmerg = roundLeaveDays(emergencyDays, nextAnnual);
      const nextRep = roundLeaveDays(replacementDays, 0);
      const nextUnpaid = roundLeaveDays(unpaidDays, 30);

      const safeEffectiveYear = Math.min(2100, Math.max(2026, parseInt(String(tenureEffectiveYear), 10) || 2027));

      await multiCompanyApi.saveLeaveSettings(selectedCompanyId, {
        annual_days: nextAnnual,
        sick_days: nextSick,
        emergency_days: nextEmerg,
        replacement_days: nextRep,
        unpaid_days: nextUnpaid,
        mc_required: mcRequired,
        escalate_to_parent: escalateToParent,
        allow_half_day: allowHalfDay,
        tenure_policy_enabled: tenurePolicyEnabled,
        tenure_policy_effective_year: safeEffectiveYear,
        annual_tenure_tiers: annualTiers,
        medical_tenure_tiers: medicalTiers,
      });
      await multiCompanyApi.logActivity({
        category: 'LEAVE_SETTINGS_UPDATE',
        description: `HR saved leave entitlements & tenure policies for ${currentCompanyName} (Default Annual: ${formatLeaveDays(nextAnnual)}d, Sick Leave: ${formatLeaveDays(nextSick)}d, Tenure Policy: ${tenurePolicyEnabled ? `Enabled from ${safeEffectiveYear}` : 'Disabled'})`,
        company_id: selectedCompanyId,
        new_values: {
          annual_days: nextAnnual,
          sick_days: nextSick,
          replacement_days: nextRep,
          unpaid_days: nextUnpaid,
          mc_required: mcRequired,
          allow_half_day: allowHalfDay,
          tenure_policy_enabled: tenurePolicyEnabled,
          tenure_policy_effective_year: safeEffectiveYear,
          annual_tenure_tiers: annualTiers,
          medical_tenure_tiers: medicalTiers,
        }
      });
      try {
        localStorage.setItem(`rayhar_allow_half_day_${selectedCompanyId}`, allowHalfDay ? 'true' : 'false');
        window.dispatchEvent(new CustomEvent('rayhar_leave_refresh', {
          detail: { companyId: selectedCompanyId, annualDays: nextAnnual, sickDays: nextSick, allowHalfDay }
        }));
        new BroadcastChannel('rayhar_leave_refresh').postMessage('refresh');
      } catch (_) {}
      toast.success(`Leave entitlements and policies saved for ${currentCompanyName}!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to save leave policies');
    } finally {
      setSavingPolicies(false);
    }
  };

  const currentCompanyName = useMemo(() => {
    const found = companies.find((c) => c.id === selectedCompanyId);
    return found ? toProperCase(found.company_name) : 'Rayhar Travels';
  }, [companies, selectedCompanyId]);

  return (
    <div className="space-y-6">
      <fieldset
        disabled={readOnly}
        className={`space-y-6 border-0 p-0 m-0 min-w-0 ${
          readOnly
            ? "[&_[role=switch]]:pointer-events-none [&_[role=switch]]:opacity-70 [&_[role=combobox]]:pointer-events-none [&_[role=combobox]]:opacity-70"
            : ""
        }`}
      >
      {/* Top Company Scope */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-muted/30 dark:bg-neutral-900/40 rounded-xl border border-border dark:border-neutral-800">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#942392]/10 dark:bg-purple-950/40 border border-[#942392]/20 text-xs font-bold text-foreground self-start sm:self-auto">
          <Building2 className="w-3.5 h-3.5 text-[#942392] dark:text-purple-300 shrink-0" />
          <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Active Company:</span>
          <span className="font-black text-[#942392] dark:text-purple-200 uppercase tracking-wide">
            {currentCompanyName}
          </span>
        </div>

        <span className="text-xs text-muted-foreground">
          Configuring entitlements &amp; approval ladder for <strong className="text-black dark:text-white">{currentCompanyName}</strong>
        </span>
      </div>

      {/* Part 1: Leave Entitlements Configuration — 4 Specific Leave Types */}
      <Card className="no-card-anim border border-border dark:border-neutral-800 shadow-xs bg-card rounded-2xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/50 dark:border-neutral-800">
          <div className="space-y-1">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-foreground dark:text-white">
              Default Annual Entitlements & Policies (4 Leave Types)
            </h4>
            <p className="text-[11px] text-muted-foreground">
              Standard quota allocations and baseline entitlements for employees assigned to <strong className="text-foreground">{currentCompanyName}</strong>.
            </p>
          </div>

          {!readOnly && (
            <Button
              type="button"
              size="sm"
              onClick={handleSavePolicies}
              disabled={savingPolicies || loading}
              className="bg-[#942392] hover:bg-[#800A7A] text-white font-bold text-xs h-8 shadow-xs shrink-0 cursor-pointer"
            >
              {savingPolicies ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
              ) : (
                <Save className="w-3.5 h-3.5 mr-1" />
              )}
              Save Entitlements
            </Button>
          )}
        </div>

        {/* 4 Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* 1. Annual & Emergency Leave */}
          <div className="p-4 rounded-xl border border-purple-500/25 bg-gradient-to-b from-purple-500/5 to-transparent dark:bg-neutral-900/80 space-y-3.5 relative overflow-hidden flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h5 className="text-[11px] font-black text-foreground uppercase tracking-wider">
                  Annual & Emergency Leave
                </h5>
                {allowHalfDay && (
                  <Badge variant="outline" className="text-[9px] font-black px-1.5 py-0 h-4 border-[#942392]/30 bg-[#942392]/10 text-[#942392] dark:text-purple-300 shrink-0">
                    0.5d Ready
                  </Badge>
                )}
              </div>

              <p className="text-[10.5px] text-muted-foreground leading-relaxed">
                Standard paid vacation and sudden emergency leave allowance (supports 0.5 half-day balance).
              </p>
            </div>

            <div className="space-y-2 pt-2 border-t border-border/40 dark:border-neutral-800">
              <div className="flex justify-between items-center bg-background/60 dark:bg-neutral-950 p-2 rounded-lg border border-border/50">
                <Label className="text-[11px] font-bold text-black dark:text-white leading-tight min-w-0 flex-1 pr-1">Annual & Emergency Leave</Label>
                <div className="flex items-center gap-1.5 shrink-0 ml-1.5">
                  <Input
                    type="number"
                    min={0}
                    step={0.5}
                    value={editingField === 'annual' ? editingRawValue : formatLeaveDays(annualDays)}
                    onFocus={() => {
                      setEditingField('annual');
                      setEditingRawValue(formatLeaveDays(annualDays));
                    }}
                    onChange={(e) => {
                      setEditingRawValue(e.target.value);
                      const val = roundLeaveDays(e.target.value, 0);
                      setAnnualDays(val);
                      setEmergencyDays(val);
                    }}
                    onBlur={() => setEditingField(null)}
                    className="w-16 h-7 text-xs text-center font-bold text-black dark:text-white px-1"
                  />
                  <span className="text-[10px] text-muted-foreground font-semibold shrink-0">Days</span>
                </div>
              </div>
            </div>
          </div>

          {/* 2. Replacement Leave (Cuti Ganti) */}
          <div className="p-4 rounded-xl border border-emerald-500/25 bg-gradient-to-b from-emerald-500/5 to-transparent dark:bg-neutral-900/80 space-y-3.5 relative overflow-hidden flex flex-col justify-between">
            <div className="space-y-2">
              <h5 className="text-[11px] font-black text-foreground uppercase tracking-wider">
                Replacement Leave
              </h5>

              <p className="text-[10.5px] text-muted-foreground leading-relaxed">
                Compensatory leave earned from duty on public holidays, rest days, or approved overtime.
              </p>
            </div>

            <div className="space-y-2 pt-2 border-t border-border/40 dark:border-neutral-800">
              <div className="flex justify-between items-center bg-background/60 dark:bg-neutral-950 p-2 rounded-lg border border-border/50">
                <Label className="text-[11px] font-bold text-black dark:text-white leading-tight min-w-0 flex-1 pr-1">Starting Base Quota</Label>
                <div className="flex items-center gap-1.5 shrink-0 ml-1.5">
                  <Input
                    type="number"
                    min={0}
                    step={0.5}
                    value={editingField === 'replacement' ? editingRawValue : formatLeaveDays(replacementDays)}
                    onFocus={() => {
                      setEditingField('replacement');
                      setEditingRawValue(formatLeaveDays(replacementDays));
                    }}
                    onChange={(e) => {
                      setEditingRawValue(e.target.value);
                      setReplacementDays(roundLeaveDays(e.target.value, 0));
                    }}
                    onBlur={() => setEditingField(null)}
                    className="w-16 h-7 text-xs text-center font-bold text-black dark:text-white px-1"
                  />
                  <span className="text-[10px] text-muted-foreground font-semibold shrink-0">Days</span>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Unpaid Leave (Cuti Tanpa Gaji) */}
          <div className="p-4 rounded-xl border border-amber-500/25 bg-gradient-to-b from-amber-500/5 to-transparent dark:bg-neutral-900/80 space-y-3.5 relative overflow-hidden flex flex-col justify-between">
            <div className="space-y-2">
              <h5 className="text-[11px] font-black text-foreground uppercase tracking-wider">
                Unpaid Leave
              </h5>

              <p className="text-[10.5px] text-muted-foreground leading-relaxed">
                Absence without pay, subject to approval. Automatically applies payroll salary deduction.
              </p>
            </div>

            <div className="space-y-2 pt-2 border-t border-border/40 dark:border-neutral-800">
              <div className="flex justify-between items-center bg-background/60 dark:bg-neutral-950 p-2 rounded-lg border border-border/50">
                <Label className="text-[11px] font-bold text-black dark:text-white leading-tight min-w-0 flex-1 pr-1">Max Allowed Days</Label>
                <div className="flex items-center gap-1.5 shrink-0 ml-1.5">
                  <Input
                    type="number"
                    min={0}
                    step={0.5}
                    value={editingField === 'unpaid' ? editingRawValue : formatLeaveDays(unpaidDays)}
                    onFocus={() => {
                      setEditingField('unpaid');
                      setEditingRawValue(formatLeaveDays(unpaidDays));
                    }}
                    onChange={(e) => {
                      setEditingRawValue(e.target.value);
                      setUnpaidDays(roundLeaveDays(e.target.value, 0));
                    }}
                    onBlur={() => setEditingField(null)}
                    className="w-16 h-7 text-xs text-center font-bold text-black dark:text-white px-1"
                  />
                  <span className="text-[10px] text-muted-foreground font-semibold shrink-0">Days</span>
                </div>
              </div>
            </div>
          </div>

          {/* 4. Sick Leave */}
          <div className="p-4 rounded-xl border border-sky-500/25 bg-gradient-to-b from-sky-500/5 to-transparent dark:bg-neutral-900/80 space-y-3.5 relative overflow-hidden flex flex-col justify-between">
            <div className="space-y-2">
              <h5 className="text-[11px] font-black text-foreground uppercase tracking-wider">
                Sick Leave
              </h5>

              <p className="text-[10.5px] text-muted-foreground leading-relaxed">
                Paid sick outpatient leaves for verified illness with clinical slip.
              </p>
            </div>

            <div className="space-y-2 pt-2 border-t border-border/40 dark:border-neutral-800">
              <div className="flex justify-between items-center bg-background/60 dark:bg-neutral-950 p-2 rounded-lg border border-border/50">
                <Label className="text-[11px] font-bold text-black dark:text-white leading-tight min-w-0 flex-1 pr-1">Sick Leave Quota</Label>
                <div className="flex items-center gap-1.5 shrink-0 ml-1.5">
                  <Input
                    type="number"
                    min={0}
                    step={0.5}
                    value={editingField === 'sick' ? editingRawValue : formatLeaveDays(sickDays)}
                    onFocus={() => {
                      setEditingField('sick');
                      setEditingRawValue(formatLeaveDays(sickDays));
                    }}
                    onChange={(e) => {
                      setEditingRawValue(e.target.value);
                      setSickDays(roundLeaveDays(e.target.value, 0));
                    }}
                    onBlur={() => setEditingField(null)}
                    className="w-16 h-7 text-xs text-center font-bold text-black dark:text-white px-1"
                  />
                  <span className="text-[10px] text-muted-foreground font-semibold shrink-0">Days</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Global Policy Switches */}
        <div className="pt-3 border-t border-border/50 dark:border-neutral-800 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="flex items-center gap-2.5">
            <Switch
              checked={allowHalfDay}
              onCheckedChange={setAllowHalfDay}
              className="data-[state=checked]:bg-[#942392]"
            />
            <div className="leading-tight">
              <span className="font-bold text-foreground block">
                Allow Half-Day (0.5 Days) Leave Applications
              </span>
              <span className="text-[10px] text-muted-foreground">
                Staff can apply Morning (AM) / Afternoon (PM) or multi-day + 0.5d
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Switch
              checked={mcRequired}
              onCheckedChange={setMcRequired}
              className="data-[state=checked]:bg-[#942392]"
            />
            <span className="font-bold text-foreground">
              Enforce Medical Certificate (MC) Slip Upload for Sick Leave
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <Switch
              checked={escalateToParent}
              onCheckedChange={setEscalateToParent}
              className="data-[state=checked]:bg-[#942392]"
            />
            <span className="font-bold text-foreground">
              Escalate to Main Company if Local Approver is Unassigned
            </span>
          </div>
        </div>
      </Card>

      {/* Part 1.5: Tenure-Based Leave Entitlement Policy */}
      <Card className="no-card-anim border border-border dark:border-neutral-800 shadow-xs bg-card rounded-2xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/50 dark:border-neutral-800">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#942392]" />
              <h4 className="text-[11px] font-black uppercase tracking-wider text-foreground dark:text-white">
                Tenure-Based Leave Entitlement Policy (By Years of Service)
              </h4>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Automatically sets Annual &amp; Sick Leave base entitlements from each staff&apos;s <strong className="text-foreground">Date of Join</strong> (as of 1 Jan). Staff without a join date fall back to the default quota above.
            </p>
          </div>

          {!readOnly && (
            <Button
              type="button"
              size="sm"
              onClick={handleSavePolicies}
              disabled={savingPolicies || loading}
              className="bg-[#942392] hover:bg-[#800A7A] text-white font-bold text-xs h-8 shadow-xs shrink-0 cursor-pointer"
            >
              {savingPolicies ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
              ) : (
                <Save className="w-3.5 h-3.5 mr-1" />
              )}
              Save Policy
            </Button>
          )}
        </div>

        {/* Enable Toggle + Effective Year */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3.5 rounded-xl bg-muted/30 dark:bg-neutral-900/40 border border-border/60">
          <div className="flex items-center gap-3">
            <Switch
              checked={tenurePolicyEnabled}
              onCheckedChange={setTenurePolicyEnabled}
              className="data-[state=checked]:bg-[#942392]"
            />
            <div className="leading-tight">
              <span className="text-xs font-bold text-foreground block">
                Enable Tenure-Based Entitlement Policy for {currentCompanyName}
              </span>
              <span className="text-[10.5px] text-muted-foreground">
                {tenurePolicyEnabled
                  ? 'Active: Employees with a join date use the brackets below.'
                  : 'Disabled: All employees use the flat default days configured above.'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Label className="text-[11px] font-bold text-foreground whitespace-nowrap">Effective From Year:</Label>
            <Input
              type="number"
              min={2026}
              max={2100}
              value={tenureEffectiveYear}
              disabled={!tenurePolicyEnabled}
              onChange={(e) => setTenureEffectiveYear(parseInt(e.target.value, 10) || 2027)}
              className="w-20 h-8 text-xs text-center font-black"
            />
          </div>
        </div>

        {/* Editable Tier Tables: Annual & Medical */}
        <div className={`grid grid-cols-1 lg:grid-cols-2 gap-4 transition-opacity ${tenurePolicyEnabled ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}>
          {[
            {
              title: 'Annual & Emergency Leave Tiers',
              accent: 'border-purple-500/25 bg-purple-500/[0.03]',
              badgeText: 'Annual',
              tiers: annualTiers,
              setTiers: setAnnualTiers,
            },
            {
              title: 'Sick Leave Tiers',
              accent: 'border-sky-500/25 bg-sky-500/[0.03]',
              badgeText: 'Sick Leave',
              tiers: medicalTiers,
              setTiers: setMedicalTiers,
            },
          ].map((group) => (
            <div key={group.title} className={`p-4 rounded-xl border ${group.accent} space-y-3`}>
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-[11px] font-black uppercase tracking-wider text-foreground">
                  {group.title}
                </h5>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const last = group.tiers[group.tiers.length - 1];
                    const nextMin = last ? (last.max_years !== null ? last.max_years : last.min_years + 3) : 0;
                    group.setTiers([...group.tiers, { min_years: nextMin, max_years: null, days: last ? last.days + 2 : 14 }]);
                  }}
                  className="h-7 text-[10px] font-black uppercase tracking-wider border-[#942392]/30 text-[#942392] hover:bg-[#942392]/10 gap-1"
                >
                  <Plus className="w-3 h-3" /> Add Tier
                </Button>
              </div>

              <div className="space-y-2">
                <div className="grid grid-cols-12 gap-2 px-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  <span className="col-span-3">Min Yrs (&ge;)</span>
                  <span className="col-span-4">Max Yrs (&lt;, blank = +)</span>
                  <span className="col-span-3">Entitlement</span>
                  <span className="col-span-2 text-right">Action</span>
                </div>

                {group.tiers.map((tier, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-background p-2 rounded-lg border border-border/60">
                    <div className="col-span-3">
                      <Input
                        type="number"
                        min={0}
                        step={1}
                        value={tier.min_years}
                        onChange={(e) => {
                          const next = [...group.tiers];
                          next[idx] = { ...next[idx], min_years: Math.max(0, Number(e.target.value) || 0) };
                          group.setTiers(next);
                        }}
                        className="h-7 text-xs font-bold text-center px-1.5"
                      />
                    </div>
                    <div className="col-span-4">
                      <Input
                        type="number"
                        min={0}
                        step={1}
                        placeholder="No limit (+)"
                        value={tier.max_years === null || tier.max_years === undefined ? '' : tier.max_years}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const next = [...group.tiers];
                          next[idx] = {
                            ...next[idx],
                            max_years: raw === '' ? null : Math.max(0, Number(raw) || 0),
                          };
                          group.setTiers(next);
                        }}
                        className="h-7 text-xs font-bold text-center px-1.5"
                      />
                    </div>
                    <div className="col-span-3 flex items-center gap-1">
                      <Input
                        type="number"
                        min={0}
                        step={0.5}
                        value={tier.days}
                        onChange={(e) => {
                          const next = [...group.tiers];
                          next[idx] = { ...next[idx], days: roundLeaveDays(e.target.value, 0) };
                          group.setTiers(next);
                        }}
                        className="h-7 text-xs font-black text-center text-[#942392] px-1"
                      />
                      <span className="text-[10px] font-semibold text-muted-foreground">d</span>
                    </div>
                    <div className="col-span-2 flex justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={group.tiers.length <= 1}
                        onClick={() => group.setTiers(group.tiers.filter((_, i) => i !== idx))}
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        title="Remove tier"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>

      </fieldset>

      {/* Part 2: Visual Multi-Tier Approval Sequence Builder */}
      <Card className="no-card-anim border border-border dark:border-neutral-800 shadow-xs bg-card rounded-2xl p-5">
        <ApprovalBuilder
          companyId={selectedCompanyId}
          companyName={currentCompanyName}
          readOnly={readOnly}
        />
      </Card>
    </div>
  );
};
