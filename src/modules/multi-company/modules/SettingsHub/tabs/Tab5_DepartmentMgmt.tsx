import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Layers, Check, Loader2, Building2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useCompany } from '../../../contexts/CompanyContext';
import { multiCompanyApi } from '../../../services/multiCompanyApi';
import { CompanyDepartment } from '../../../types/multiCompany.types';
import PageActions from '@/components/layout/PageActions';
import { DepartmentDetailView } from '@/components/departments/DepartmentDetailView';

export const Tab5_DepartmentMgmt: React.FC = () => {
  const { companies, activeCompany } = useCompany();
  const [searchParams, setSearchParams] = useSearchParams();
  const departmentParam = searchParams.get('department');

  const [selectedCompanyId, setSelectedCompanyId] = useState<number>(activeCompany?.id || 1);
  const [departments, setDepartments] = useState<CompanyDepartment[]>([]);
  const [loading, setLoading] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (activeCompany) setSelectedCompanyId(activeCompany.id);
  }, [activeCompany]);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail?.company?.id) {
        setSelectedCompanyId(e.detail.company.id);
        setSearchParams({});
      }
    };
    window.addEventListener('rayhar_company_switched', handler);
    return () => window.removeEventListener('rayhar_company_switched', handler);
  }, []);

  const selectedDepartment = useMemo(() => {
    if (!departmentParam) return null;
    const q = departmentParam.trim().toLowerCase();
    return (
      departments.find(
        (d) =>
          (d.name || '').trim().toLowerCase() === q ||
          (d.code || '').trim().toLowerCase() === q
      ) || null
    );
  }, [departments, departmentParam]);

  const totalDepartmentEmployees = useMemo(
    () => departments.reduce((sum, d) => sum + Number(d.employee_count || 0), 0),
    [departments]
  );

  const fetchDepts = async (cId: number) => {
    try {
      setLoading(true);
      const res = await multiCompanyApi.getCompanyDepartments(cId);
      setDepartments(res);
    } catch (err) {
      console.error('Failed to load departments:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchDepts(selectedCompanyId);
  }, [selectedCompanyId]);

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptName.trim()) {
      toast.error('Department name is required');
      return;
    }

    try {
      setSaving(true);
      await multiCompanyApi.createCompanyDepartment(selectedCompanyId, deptName.trim(), deptCode.trim());
      toast.success(`Department "${deptName}" created successfully!`);
      setDeptName('');
      setDeptCode('');
      setModalOpen(false);
      await fetchDepts(selectedCompanyId);
    } catch (err: any) {
      toast.error(err.message || 'Error creating department');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {selectedDepartment ? (
        <DepartmentDetailView
          department={selectedDepartment}
          companyId={selectedCompanyId}
          onBack={() => setSearchParams({})}
          onRefreshDepartments={() => fetchDepts(selectedCompanyId)}
        />
      ) : (
        <>
          <PageActions>
            <Button
              onClick={() => setModalOpen(true)}
              className="bg-[#942392] hover:bg-[#800A7A] text-white font-black text-xs uppercase tracking-wider shadow-sm h-9 px-4 rounded-xl cursor-pointer"
            >
              Create Department
            </Button>
          </PageActions>

          {/* Active Company Context Badge */}
          <div className="flex items-center">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#942392]/10 dark:bg-purple-950/40 border border-[#942392]/20 text-xs font-bold text-foreground">
              <Building2 className="w-3.5 h-3.5 text-[#942392] dark:text-purple-300 shrink-0" />
              <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Active Company:</span>
              <span className="font-black text-[#942392] dark:text-purple-200 uppercase tracking-wide">
                {companies.find(c => c.id === selectedCompanyId)?.company_name || activeCompany?.company_name || 'Rayhar Travels'}
              </span>
            </div>
          </div>

          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* KPI Card 1: Total Department */}
            <div className="ui-stat-card relative overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 sm:p-6 flex items-center">
              <div className="absolute left-0 top-0 bottom-0 w-2 bg-[#942392] rounded-l-2xl" />
              <div className="pl-3 pr-4 sm:pr-6 flex items-center justify-center shrink-0">
                <Layers className="w-10 h-10 sm:w-11 sm:h-11 text-[#942392]" strokeWidth={2.2} />
              </div>
              <div className="h-11 sm:h-12 w-[1px] bg-slate-200 dark:bg-slate-700 mr-5 sm:mr-6 shrink-0" />
              <div className="flex flex-col min-w-0">
                <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
                  Total Department
                </span>
                <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight mt-0.5">
                  {loading ? <Skeleton className="h-8 w-12 mt-1" /> : departments.length}
                </span>
              </div>
            </div>

            {/* KPI Card 2: Total Employees (Department) */}
            <div className="ui-stat-card relative overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 sm:p-6 flex items-center">
              <div className="absolute left-0 top-0 bottom-0 w-2 bg-emerald-500 rounded-l-2xl" />
              <div className="pl-3 pr-4 sm:pr-6 flex items-center justify-center shrink-0">
                <Users className="w-10 h-10 sm:w-11 sm:h-11 text-emerald-500" strokeWidth={2.2} />
              </div>
              <div className="h-11 sm:h-12 w-[1px] bg-slate-200 dark:bg-slate-700 mr-5 sm:mr-6 shrink-0" />
              <div className="flex flex-col min-w-0">
                <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
                  Total Employees (Department)
                </span>
                <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight mt-0.5">
                  {loading ? <Skeleton className="h-8 w-12 mt-1" /> : totalDepartmentEmployees}
                </span>
              </div>
            </div>
          </div>

          {/* Departments Table */}
          <Card className="border border-border dark:border-neutral-800 shadow-xs bg-white/70 dark:bg-card/70 backdrop-blur-md rounded-2xl overflow-hidden">
            {loading ? (
              <div className="p-6 space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex items-center justify-between gap-4 py-3 border-b border-border/40 last:border-0">
                    <Skeleton className="h-4 w-16 rounded" />
                    <Skeleton className={`h-4 ${i % 2 === 0 ? 'w-44' : 'w-36'} rounded`} />
                    <Skeleton className="h-4 w-16 rounded" />
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </div>
                ))}
              </div>
            ) : departments.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Layers className="w-8 h-8 mx-auto text-muted-foreground/30" />
                <p className="text-xs text-muted-foreground font-medium">
                  No departments configured yet for {companies.find(c => c.id === selectedCompanyId)?.company_name}.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/50 dark:bg-neutral-800/60 border-b border-border dark:border-neutral-800 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">
                    <tr>
                      <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Code</th>
                      <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Department Name</th>
                      <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Headcount</th>
                      <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 dark:divide-neutral-800/40">
                    {departments.map((d) => (
                      <tr
                        key={d.id}
                        onClick={() => setSearchParams({ department: d.name })}
                        className="cursor-pointer hover:bg-muted/40 dark:hover:bg-neutral-800/40 transition-colors group"
                      >
                        <td className="px-4 py-3.5">
                          <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                            {d.code || '—'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-sm font-bold text-black dark:text-white group-hover:text-[#942392] dark:group-hover:text-purple-300 transition-colors">
                          {d.name}
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-[#942392]/30 bg-[#942392]/10 text-[#942392] dark:text-[#f885d5]">
                            {d.employee_count || 0} Staff
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                            Active
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Create Department Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md overflow-hidden [&>button]:text-white [&>button]:hover:text-white/80 border-none shadow-2xl rounded-3xl p-0 bg-card">
          <DialogHeader className="bg-[#942392] p-6 sm:rounded-t-lg m-0 text-left border-b border-white/20">
            <DialogTitle className="text-white font-black uppercase tracking-tight m-0 text-lg">
              Create Department
            </DialogTitle>
            <DialogDescription className="text-xs font-bold uppercase tracking-wider text-white/80 m-0 mt-1">
              Add a functional department unit to {companies.find(c => c.id === selectedCompanyId)?.company_name || 'Selected Entity'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateDepartment} className="p-6 space-y-4 bg-card">
            <div className="space-y-1.5">
              <Label className="text-xs font-black uppercase tracking-wider text-black dark:text-white">Department Name *</Label>
              <Input
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="e.g. Marketing & Media, Fleet Operations"
                className="text-xs h-10 bg-background dark:bg-neutral-900 border-border dark:border-neutral-800 font-medium placeholder:font-normal text-black dark:text-white rounded-xl"
                required
              />
            </div>

            <div className="border-b border-border/60 my-2" />

            <div className="space-y-1.5">
              <Label className="text-xs font-black uppercase tracking-wider text-black dark:text-white">Department Code</Label>
              <Input
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value.toUpperCase())}
                placeholder="e.g. MKT, OPS, IT"
                className="text-xs h-10 bg-background dark:bg-neutral-900 border-border dark:border-neutral-800 font-mono font-medium placeholder:font-normal text-black dark:text-white rounded-xl"
              />
            </div>

            <div className="border-t border-border/60 pt-4 flex justify-end gap-3">
              <Button type="button" variant="ghost" onClick={() => setModalOpen(false)} className="rounded-xl text-xs font-black uppercase">
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving || !deptName.trim()}
                className="rounded-xl px-6 bg-[#942392] hover:bg-[#800A7A] text-white shadow-md text-xs font-black uppercase flex items-center gap-2"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <Check className="w-3.5 h-3.5 mr-1" />}
                Create Department
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
