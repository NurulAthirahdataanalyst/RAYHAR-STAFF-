import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Layers, Check, Loader2, Building2, Users, Search, X, Trash2 } from 'lucide-react';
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
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [loading, setLoading] = useState(false);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDepartment, setEditingDepartment] = useState<CompanyDepartment | null>(null);
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptStatus, setDeptStatus] = useState<'active' | 'inactive'>('active');
  const [saving, setSaving] = useState(false);

  // Delete confirmation modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [departmentToDelete, setDepartmentToDelete] = useState<CompanyDepartment | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (activeCompany) setSelectedCompanyId(activeCompany.id);
  }, [activeCompany]);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail?.company?.id) {
        setSelectedCompanyId(e.detail.company.id);
        setSearchParams({});
        setSearchQuery('');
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

  const filteredDepartments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return departments;
    return departments.filter((d) => {
      const statusLabel = String(d.status || 'active').toLowerCase();
      return (
        (d.name || '').toLowerCase().includes(q) ||
        (d.code || '').toLowerCase().includes(q) ||
        statusLabel.includes(q)
      );
    });
  }, [departments, searchQuery]);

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

  const handleOpenCreateModal = () => {
    setEditingDepartment(null);
    setDeptName('');
    setDeptCode('');
    setDeptStatus('active');
    setModalOpen(true);
  };

  const handleOpenEditModal = (dept: CompanyDepartment) => {
    setEditingDepartment(dept);
    setDeptName(dept.name || '');
    setDeptCode(dept.code || '');
    setDeptStatus(String(dept.status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active');
    setModalOpen(true);
  };

  const handleCloseFormModal = (open: boolean) => {
    setModalOpen(open);
    if (!open) {
      setEditingDepartment(null);
      setDeptName('');
      setDeptCode('');
      setDeptStatus('active');
    }
  };

  const handleSaveDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptName.trim()) {
      toast.error('Department name is required');
      return;
    }

    try {
      setSaving(true);
      if (editingDepartment) {
        await multiCompanyApi.updateCompanyDepartment(selectedCompanyId, editingDepartment.id, {
          name: deptName.trim(),
          code: deptCode.trim() ? deptCode.trim().toUpperCase() : null,
          status: deptStatus,
        });
        toast.success(`Department "${deptName.trim()}" updated successfully!`);
      } else {
        await multiCompanyApi.createCompanyDepartment(
          selectedCompanyId,
          deptName.trim(),
          deptCode.trim(),
          deptStatus
        );
        toast.success(`Department "${deptName.trim()}" created successfully!`);
      }
      handleCloseFormModal(false);
      await fetchDepts(selectedCompanyId);
    } catch (err: any) {
      toast.error(err.message || (editingDepartment ? 'Error updating department' : 'Error creating department'));
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDeleteModal = (dept: CompanyDepartment) => {
    const activeCount = Number(dept.employee_count || 0);
    if (activeCount > 0) {
      toast.error(
        `Cannot delete "${dept.name}": ${activeCount} active employee${activeCount === 1 ? '' : 's'} currently assigned.`
      );
      return;
    }
    setDepartmentToDelete(dept);
    setDeleteModalOpen(true);
  };

  const handleConfirmDeleteDepartment = async () => {
    if (!departmentToDelete) return;
    try {
      setDeleting(true);
      const deletedName = departmentToDelete.name;
      await multiCompanyApi.deleteCompanyDepartment(selectedCompanyId, departmentToDelete.id);
      toast.success(`Department "${deletedName}" deleted successfully`);
      setDeleteModalOpen(false);
      setDepartmentToDelete(null);
      if (departmentParam && departmentParam.trim().toLowerCase() === deletedName.trim().toLowerCase()) {
        setSearchParams({});
      }
      await fetchDepts(selectedCompanyId);
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete department');
    } finally {
      setDeleting(false);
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
              onClick={handleOpenCreateModal}
              className="bg-[#942392] hover:bg-[#800A7A] text-white font-black text-xs uppercase tracking-wider shadow-sm h-9 px-4 rounded-xl cursor-pointer"
            >
              Create Department
            </Button>
          </PageActions>

          {/* Active Company Context Badge + Search Box */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center flex-wrap gap-2">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#942392]/10 dark:bg-purple-950/40 border border-[#942392]/20 text-xs font-bold text-foreground">
                <Building2 className="w-3.5 h-3.5 text-[#942392] dark:text-purple-300 shrink-0" />
                <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Active Company:</span>
                <span className="font-black text-[#942392] dark:text-purple-200 uppercase tracking-wide">
                  {companies.find(c => c.id === selectedCompanyId)?.company_name || activeCompany?.company_name || 'Rayhar Travels'}
                </span>
              </div>

              <Badge
                variant="outline"
                className="px-2.5 py-1.5 text-xs font-bold bg-muted/30 border-border/60 flex items-center justify-center rounded-xl h-8 shrink-0"
              >
                Total{' '}
                <span className="ml-1.5 flex items-center justify-center bg-[#942392] text-white rounded-md h-5 min-w-[20px] px-1.5 text-[9px] font-black leading-none shrink-0">
                  {filteredDepartments.length}
                </span>
              </Badge>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
              <Input
                placeholder="Search departments..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-8 h-9 rounded-xl border-border dark:border-neutral-800 bg-background dark:bg-neutral-900 focus-visible:ring-[#942392]/30 text-xs font-medium"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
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
                    <Skeleton className="h-7 w-24 rounded-full" />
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
            ) : filteredDepartments.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <Search className="w-8 h-8 mx-auto text-muted-foreground/30" />
                <p className="text-xs text-muted-foreground font-medium">
                  No departments match &ldquo;{searchQuery}&rdquo;.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSearchQuery('')}
                  className="rounded-xl text-xs font-bold cursor-pointer"
                >
                  Clear Search
                </Button>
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
                      <th className="px-4 py-3.5 text-right text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 dark:divide-neutral-800/40">
                    {filteredDepartments.map((d) => {
                      const activeCount = Number(d.employee_count || 0);
                      const isInactive = String(d.status || 'active').toLowerCase() === 'inactive';
                      const canDelete = activeCount === 0;
                      return (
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
                              {activeCount} Staff
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            {isInactive ? (
                              <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-slate-400/40 bg-slate-200/60 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                                Inactive
                              </span>
                            ) : (
                              <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                                Active
                              </span>
                            )}
                          </td>
                          <td
                            className="px-4 py-3.5 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleOpenEditModal(d)}
                                className="h-8 px-3 rounded-full text-xs font-bold border-border/80 hover:bg-muted cursor-pointer"
                              >
                                Edit
                              </Button>
                              <span
                                title={
                                  canDelete
                                    ? `Delete department ${d.name}`
                                    : `Cannot delete: ${activeCount} active employee${activeCount === 1 ? '' : 's'} currently assigned`
                                }
                                className="inline-flex"
                              >
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={!canDelete}
                                  onClick={() => handleOpenDeleteModal(d)}
                                  className={
                                    canDelete
                                      ? 'h-8 w-8 p-0 rounded-full text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/40 flex items-center justify-center shrink-0 cursor-pointer'
                                      : 'h-8 w-8 p-0 rounded-full text-muted-foreground border border-border/60 flex items-center justify-center shrink-0 opacity-45 cursor-not-allowed'
                                  }
                                  aria-label={`Delete department ${d.name}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Create / Edit Department Dialog */}
      <Dialog open={modalOpen} onOpenChange={handleCloseFormModal}>
        <DialogContent className="max-w-md overflow-hidden [&>button]:text-white [&>button]:hover:text-white/80 border-none shadow-2xl rounded-3xl p-0 bg-card">
          <DialogHeader className="bg-[#942392] p-6 sm:rounded-t-lg m-0 text-left border-b border-white/20">
            <DialogTitle className="text-white font-black uppercase tracking-tight m-0 text-lg">
              {editingDepartment ? 'Edit Department' : 'Create Department'}
            </DialogTitle>
            <DialogDescription className="text-xs font-bold uppercase tracking-wider text-white/80 m-0 mt-1">
              {editingDepartment
                ? `Update department details for ${companies.find(c => c.id === selectedCompanyId)?.company_name || 'Selected Entity'}`
                : `Add a functional department unit to ${companies.find(c => c.id === selectedCompanyId)?.company_name || 'Selected Entity'}`}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveDepartment} className="p-6 space-y-4 bg-card">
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

            <div className="border-b border-border/60 my-2" />

            <div className="space-y-1.5">
              <Label className="text-xs font-black uppercase tracking-wider text-black dark:text-white">Department Status</Label>
              <Select value={deptStatus} onValueChange={(v) => setDeptStatus(v === 'inactive' ? 'inactive' : 'active')}>
                <SelectTrigger className="text-xs h-10 bg-background dark:bg-neutral-900 border-border dark:border-neutral-800 font-medium text-black dark:text-white rounded-xl">
                  <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="border-t border-border/60 pt-4 flex justify-end gap-3">
              <Button type="button" variant="ghost" onClick={() => handleCloseFormModal(false)} className="rounded-xl text-xs font-black uppercase">
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving || !deptName.trim()}
                className="rounded-xl px-6 bg-[#942392] hover:bg-[#800A7A] text-white shadow-md text-xs font-black uppercase flex items-center gap-2 cursor-pointer"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <Check className="w-3.5 h-3.5 mr-1" />}
                {editingDepartment ? 'Save' : 'Create Department'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Department Confirmation Modal */}
      <Dialog open={deleteModalOpen} onOpenChange={(open) => { if (!open && !deleting) { setDeleteModalOpen(false); setDepartmentToDelete(null); } }}>
        <DialogContent className="sm:max-w-[425px] overflow-hidden p-0 gap-0 border-0 border-none shadow-2xl rounded-2xl [&>button]:text-white [&>button]:hover:text-white/80 bg-card">
          <DialogHeader className="bg-[#ff0000] p-5 border-b border-red-700/30 text-left">
            <DialogTitle className="text-xl font-black text-white">
              Delete Department
            </DialogTitle>
          </DialogHeader>
          <div className="p-5 space-y-4 bg-card">
            <p className="text-sm text-foreground">
              Are you sure you want to delete department{' '}
              <strong>
                {departmentToDelete?.code ? `${departmentToDelete.code} - ` : ''}
                {departmentToDelete?.name}
              </strong>
              ?
            </p>
            <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 rounded-lg p-3">
              <p className="text-xs text-[#ff0000] font-medium leading-relaxed">
                This action is permanent and cannot be undone. Departments can only be deleted when no active employees are assigned to them.
              </p>
            </div>
          </div>
          <DialogFooter className="p-5 pt-0 flex items-center justify-end gap-2 bg-card">
            <Button
              type="button"
              variant="outline"
              onClick={() => { setDeleteModalOpen(false); setDepartmentToDelete(null); }}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDeleteDepartment}
              disabled={deleting}
              className="bg-[#ff0000] hover:bg-[#cc0000] text-white cursor-pointer"
            >
              {deleting ? 'Deleting...' : 'Delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
