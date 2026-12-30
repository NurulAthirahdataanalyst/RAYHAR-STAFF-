import React, { useState, useEffect, useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { 
  ShieldCheck, 
  Plus, 
  Edit, 
  Trash2, 
  Users, 
  Sparkles, 
  Check, 
  AlertCircle, 
  Loader2, 
  Shield, 
  ChevronRight, 
  ChevronDown,
  Building2,
  Clock,
  Calendar,
  CalendarDays,
  ClipboardList,
  Plane,
  PieChart,
  FileSearch,
  MapPinned,
  Settings as SettingsIcon,
  LayoutDashboard
} from 'lucide-react';
import { toast } from 'sonner';
import { useCompany } from '../../../contexts/CompanyContext';
import { multiCompanyApi } from '../../../services/multiCompanyApi';
import { CompanyRole, RoleTemplate, RoleType, ScopeType, CompanyModuleSetting, ModulePermission } from '../../../types/multiCompany.types';
import { saveRoleCopySource, resolveRoleCopySource } from '../../../utils/roleCopySource';
import { API_BASE_URL } from '@/config/api';
import PageActions from '@/components/layout/PageActions';
import { DeleteConfirmDialog } from '@/components/shared/DeleteConfirmDialog';

const MODULE_ICONS: Record<string, React.ElementType> = {
  dashboard: LayoutDashboard,
  calendar: Calendar,
  attendance: Clock,
  leave_management: CalendarDays,
  leave_admin: ClipboardList,
  organization_entities: Building2,
  employee_management: Users,
  outstation: Plane,
  analytics: PieChart,
  reports: FileSearch,
  gps: MapPinned,
  settings: SettingsIcon,
};


export const AUTHORIZATION_SCOPES = [
  {
    value: 'Own Data Only' as ScopeType,
    title: 'Own Data Only',
    desc: 'User can only view their own attendance, leave, profile, reports',
    badge: 'Self'
  },
  {
    value: 'Branch Data Only' as ScopeType,
    title: 'Branch Data Only',
    desc: 'User can view employees under the same branch only',
    badge: 'Branch'
  },
  {
    value: 'Department Data Only' as ScopeType,
    title: 'Department Data Only',
    desc: 'User can view employees under the same department only',
    badge: 'Department'
  },
  {
    value: 'Company Staff Data' as ScopeType,
    title: 'Company Staff Data',
    desc: 'User can view all employees within the same company (1 company workspace, no dropdown)',
    badge: 'Company'
  },
  {
    value: 'Parent Group Data' as ScopeType,
    title: 'Parent Group Data',
    desc: 'User can view multiple companies (can see all company workspaces with dropdown)',
    badge: 'Group HQ'
  }
];

export const Tab9_IAM: React.FC = () => {
  const { companies, activeCompany } = useCompany();
  const [selectedCompanyId, setSelectedCompanyId] = useState<number>(activeCompany?.id || 1);
  const [roles, setRoles] = useState<CompanyRole[]>([]);
  const [mainCompanyRoles, setMainCompanyRoles] = useState<any[]>([]);
  const [companyModules, setCompanyModules] = useState<CompanyModuleSetting[]>([]);
  const [loading, setLoading] = useState(false);

  // Modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<CompanyRole | null>(null);
  const [roleName, setRoleName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const [roleType, setRoleType] = useState<RoleType>('Operational Role');
  const [scopeType, setScopeType] = useState<ScopeType>('Current Company Only');
  const [roleStatus, setRoleStatus] = useState<'Active' | 'Inactive'>('Active');
  const [attendanceExempt, setAttendanceExempt] = useState<boolean>(false);
  const [approvalCompanyIds, setApprovalCompanyIds] = useState<number[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState('blank');
  const [copySourceCompanyId, setCopySourceCompanyId] = useState<number>(1);
  const [copySourceRoleId, setCopySourceRoleId] = useState<string>('');
  const [allCompaniesRoles, setAllCompaniesRoles] = useState<Record<number, CompanyRole[]>>({});
  const [selectedPermissions, setSelectedPermissions] = useState<Set<string>>(new Set());
  const [selectedPermissionLevels, setSelectedPermissionLevels] = useState<Record<string, 'view' | 'edit'>>({});
  const [collapsedModules, setCollapsedModules] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  // Assigned Users List Modal (Matches master/role design)
  const [isUsersModalOpen, setIsUsersModalOpen] = useState(false);
  const [roleUsers, setRoleUsers] = useState<any[]>([]);
  const [selectedRoleForUsers, setSelectedRoleForUsers] = useState<CompanyRole | null>(null);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Delete Role confirmation modal state
  const [roleToDelete, setRoleToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deletingRole, setDeletingRole] = useState(false);
  const [deleteRoleError, setDeleteRoleError] = useState<string | null>(null);

  // Open Users Modal (Active staff only)
  const handleViewRoleUsers = async (roleItem: CompanyRole) => {
    setSelectedRoleForUsers(roleItem);
    setIsUsersModalOpen(true);
    setLoadingUsers(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/roles/${roleItem.id}/users`);
      const data = await res.json();
      if (data.success) {
        // Strictly only Active staff
        const activeUsers = (data.users || []).filter((u: any) => {
          const s = String(u.status || 'Active').trim().toLowerCase();
          const email = String(u.email || '').toLowerCase();
          const uid = String(u.user_id || '').toLowerCase();
          return s === 'active' && !email.includes('_deleted_') && !uid.includes('_deleted_');
        });
        setRoleUsers(activeUsers);
      } else {
        setRoleUsers([]);
      }
    } catch (err) {
      console.error("Error fetching role users:", err);
      setRoleUsers([]);
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (activeCompany) setSelectedCompanyId(activeCompany.id);
  }, [activeCompany]);

  const fetchRolesAndModules = async (cId: number) => {
    try {
      setLoading(true);
      const [rList, modRes, mainRolesRes] = await Promise.all([
        multiCompanyApi.getCompanyRoles(cId),
        multiCompanyApi.getCompanyModules(cId),
        fetch(`${API_BASE_URL}/api/roles?company_id=1`).then(r => r.json()).catch(() => ({ roles: [] }))
      ]);
      setRoles(rList || []);
      setCompanyModules(modRes.modules || []);
      setMainCompanyRoles(mainRolesRes.roles || []);
    } catch (err) {
      console.error('Error fetching IAM data:', err);
      toast.error('Failed to load role definitions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchRolesAndModules(selectedCompanyId);
  }, [selectedCompanyId]);


  const fetchAllCompanyRoles = async () => {
    try {
      const entries = await Promise.all(
        companies.map(async (c) => {
          const rList = await multiCompanyApi.getCompanyRoles(c.id);
          return [c.id, rList] as const;
        })
      );
      const roleMap: Record<number, CompanyRole[]> = {};
      entries.forEach(([cId, rList]) => {
        roleMap[cId] = rList || [];
      });
      setAllCompaniesRoles(roleMap);
    } catch (e) {
      console.error('Failed to load roles for companies:', e);
    }
  };

  useEffect(() => {
    if (companies.length > 0) {
      void fetchAllCompanyRoles();
    }
  }, [companies]);

  const availableRolesForCopy = useMemo(() => {
    const fromMap = allCompaniesRoles[copySourceCompanyId] || [];
    if (copySourceCompanyId === 1) {
      const combined: any[] = [...fromMap];
      const seenIds = new Set(combined.map(r => String(r.id)));
      const seenNames = new Set(combined.map(r => String(r.name || '').toLowerCase()));
      mainCompanyRoles.forEach((mr: any) => {
        if (mr && !seenIds.has(String(mr.id)) && !seenNames.has(String(mr.name || '').toLowerCase())) {
          combined.push(mr);
        }
      });
      return combined;
    }
    return fromMap;
  }, [allCompaniesRoles, copySourceCompanyId, mainCompanyRoles]);

  useEffect(() => {
    if (!modalOpen || !copySourceRoleId || copySourceRoleId === 'blank') return;
    if (availableRolesForCopy.length === 0) return;
    const exactIdMatch = availableRolesForCopy.find(r => String(r.id) === String(copySourceRoleId));
    if (!exactIdMatch) {
      const byName = availableRolesForCopy.find(
        r =>
          String(r.name || '').trim().toLowerCase() === String(copySourceRoleId).trim().toLowerCase() ||
          (selectedTemplate && String(r.name || '').trim().toLowerCase() === String(selectedTemplate).trim().toLowerCase())
      );
      if (byName) {
        setCopySourceRoleId(String(byName.id));
      }
    }
  }, [modalOpen, availableRolesForCopy, copySourceRoleId, selectedTemplate]);

  const currentCompany = companies.find(c => c.id === selectedCompanyId) || activeCompany;

  // Filter modules to only those enabled for this company
  const visibleModules = useMemo(() => {
    return companyModules.filter(m => m.is_enabled);
  }, [companyModules]);

  const totalVisiblePerms = useMemo(() => {
    return visibleModules.reduce((acc, m) => acc + (m.permissions?.length || 0), 0);
  }, [visibleModules]);

  const handleOpenAdd = () => {
    setEditingRole(null);
    setRoleName('');
    setDisplayName('');
    setDescription('');
    setRoleType('Operational Role');
    setScopeType('Own Data Only');
    setRoleStatus('Active');
    setAttendanceExempt(false);
    setApprovalCompanyIds([]);
    setCopySourceCompanyId(1);
    setCopySourceRoleId('');
    setSelectedTemplate('blank');
    setSelectedPermissions(new Set());
    setSelectedPermissionLevels({});
    setCollapsedModules({});
    setModalOpen(true);
  };

  const handleOpenEdit = (r: CompanyRole) => {
    setEditingRole(r);
    setRoleName(r.name);
    setDisplayName(r.name);
    setDescription(r.description || '');
    setRoleType(r.role_type || 'Operational Role');
    let sType: ScopeType = (r.scope_type as any) || 'Company Staff Data';
    if (sType === 'Current Company Only') {
      const lower = r.name.toLowerCase();
      if (lower.includes('employee') || lower.includes('driver') || lower.includes('staff')) {
        sType = 'Own Data Only';
      } else if (lower.includes('branch') || lower.includes('department') || lower.includes('hod') || lower.includes('leader')) {
        sType = 'Branch Data Only';
      } else {
        sType = 'Company Staff Data';
      }
    } else if (sType === 'Parent Group Access') {
      sType = 'Parent Group Data';
    }
    setScopeType(sType);
    setRoleStatus(r.status || 'Active');
    setAttendanceExempt(Boolean(r.attendance_exempt));
    setApprovalCompanyIds(
      Array.isArray(r.approval_company_ids)
        ? r.approval_company_ids.map((id) => Number(id)).filter((n) => Number.isFinite(n) && n > 0)
        : []
    );

    const allowedCompanyPerms = new Set(
      visibleModules.flatMap(m => (m.permissions || []).map(p => p.permission_key))
    );
    const resolvedCopy = resolveRoleCopySource({
      role: r,
      mainCompanyRoles,
      allCompaniesRoles,
      enabledPermissionKeys: allowedCompanyPerms,
    });

    if (resolvedCopy) {
      setCopySourceCompanyId(resolvedCopy.sourceCompanyId);
      setCopySourceRoleId(String(resolvedCopy.sourceRoleId));
      setSelectedTemplate(resolvedCopy.sourceRoleName || String(resolvedCopy.sourceRoleId));
    } else {
      setCopySourceCompanyId(r.company_id || selectedCompanyId || 1);
      setCopySourceRoleId(String(r.id));
      setSelectedTemplate(r.name);
    }

    const keys = r.permission_keys || [];
    setSelectedPermissions(new Set(keys));

    const levels: Record<string, 'view' | 'edit'> = { ...(r.permission_levels || {}) };
    keys.forEach(k => {
      if (!levels[k]) levels[k] = 'edit';
    });
    setSelectedPermissionLevels(levels);
    setCollapsedModules({});
    setModalOpen(true);
  };

  // Copy Permissions From Selected Company Role & Auto-Update Authorization Scope
  const handleApplyRoleCopy = (sourceRoleId: string) => {
    setCopySourceRoleId(sourceRoleId);
    setSelectedTemplate(sourceRoleId);
    if (sourceRoleId === 'blank') {
      setSelectedPermissions(new Set());
      setSelectedPermissionLevels({});
      toast.info('Cleared permissions (Blank Role)');
      return;
    }

    // Find role in available roles or across all companies
    let sourceRole: any = availableRolesForCopy.find((r: any) => String(r.id) === String(sourceRoleId) || r.name.toLowerCase() === sourceRoleId.toLowerCase());
    if (!sourceRole) {
      for (const cId in allCompaniesRoles) {
        const found = allCompaniesRoles[cId]?.find((r: any) => String(r.id) === String(sourceRoleId) || r.name.toLowerCase() === sourceRoleId.toLowerCase());
        if (found) { sourceRole = found; break; }
      }
    }
    if (!sourceRole && mainCompanyRoles.length > 0) {
      sourceRole = mainCompanyRoles.find((r: any) => String(r.id) === String(sourceRoleId) || r.name.toLowerCase() === sourceRoleId.toLowerCase());
    }
    if (!sourceRole) return;

    setSelectedTemplate(sourceRole.name);

    if (!roleName.trim()) {
      setRoleName(sourceRole.name);
    }

    // Filter permissions to only those enabled for the target company
    const allowedCompanyPerms = new Set(
      visibleModules.flatMap(m => (m.permissions || []).map(p => p.permission_key))
    );

    const rawKeys: string[] = sourceRole.permission_keys || [];
    const filteredKeys = rawKeys.filter((k: string) => allowedCompanyPerms.has(k));
    const sourceLevels = sourceRole.permission_levels || {};
    const nextLevels: Record<string, 'view' | 'edit'> = {};
    filteredKeys.forEach((k: string) => {
      nextLevels[k] = sourceLevels[k] || 'edit';
    });

    setSelectedPermissions(new Set(filteredKeys));
    setSelectedPermissionLevels(nextLevels);

    // Auto-update Authorization Scope based on role
    const lowerName = (sourceRole.name || '').toLowerCase();
    let autoScope: ScopeType = 'Own Data Only';

    if (sourceRole.scope_type === 'Own Data Only') {
      autoScope = 'Own Data Only';
    } else if (sourceRole.scope_type === 'Branch Data Only') {
      autoScope = 'Branch Data Only';
    } else if (sourceRole.scope_type === 'Department Data Only') {
      autoScope = 'Department Data Only';
    } else if (sourceRole.scope_type === 'Company Staff Data') {
      autoScope = 'Company Staff Data';
    } else if (sourceRole.scope_type === 'Parent Group Data') {
      autoScope = 'Parent Group Data';
    } else if (lowerName.includes('employee') || lowerName.includes('driver') || lowerName.includes('staff')) {
      autoScope = 'Own Data Only';
    } else if (lowerName.includes('branch leader') || lowerName.includes('branch manager') || lowerName.includes('head of department') || lowerName.includes('hod') || lowerName.includes('supervisor')) {
      autoScope = 'Branch Data Only';
    } else if (lowerName.includes('hr admin') || lowerName.includes('operation manager') || lowerName.includes('finance manager')) {
      autoScope = 'Company Staff Data';
    } else if (lowerName.includes('managing director') || lowerName.includes('super admin') || lowerName.includes('director')) {
      autoScope = 'Parent Group Data';
    } else {
      autoScope = sourceRole.scope_type === 'Parent Group Access' ? 'Parent Group Data' : 'Company Staff Data';
    }

    setScopeType(autoScope);
    toast.success(`Copied permissions from "${sourceRole.name}". Authorization Scope auto-updated to: ${autoScope}`);
  };

  const handleSelectTemplate = handleApplyRoleCopy;

  // Toggle submodule
  const handleTogglePermission = (permKey: string) => {
    setSelectedPermissions(prev => {
      const next = new Set(prev);
      if (next.has(permKey)) next.delete(permKey);
      else next.add(permKey);
      return next;
    });
    setSelectedPermissionLevels(prev => ({
      ...prev,
      [permKey]: prev[permKey] || 'edit'
    }));
  };

  // Set explicit level ('view' | 'edit')
  const handleSetLevel = (permKey: string, level: 'view' | 'edit') => {
    setSelectedPermissions(prev => new Set(prev).add(permKey));
    setSelectedPermissionLevels(prev => ({
      ...prev,
      [permKey]: level
    }));
  };

  // Toggle whole module
  const handleToggleModuleAll = (modulePerms: ModulePermission[]) => {
    const keys = modulePerms.map(p => p.permission_key);
    const allChecked = keys.every(k => selectedPermissions.has(k));
    setSelectedPermissions(prev => {
      const next = new Set(prev);
      keys.forEach(k => {
        if (allChecked) next.delete(k);
        else next.add(k);
      });
      return next;
    });
  };

  // Global Select / Clear All
  const handleGlobalSelect = (select: boolean) => {
    if (select) {
      const allKeys = visibleModules.flatMap(m => (m.permissions || []).map(p => p.permission_key));
      setSelectedPermissions(new Set(allKeys));
    } else {
      setSelectedPermissions(new Set());
    }
  };

  // Toggle collapse
  const toggleCollapse = (modKey: string) => {
    setCollapsedModules(prev => ({ ...prev, [modKey]: !prev[modKey] }));
  };

  const handleToggleAllCollapse = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    visibleModules.forEach(m => { next[m.module_key] = !expand; });
    setCollapsedModules(next);
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = roleName.trim();
    if (!trimmed) {
      toast.error('Role Name is required');
      return;
    }

    // Client-side guard for duplicate role name within the current company
    const isDup = roles.some(
      r => r.name.trim().toLowerCase() === trimmed.toLowerCase() && (!editingRole || r.id !== editingRole.id)
    );
    if (isDup) {
      toast.error(`A role named "${trimmed}" already exists for ${currentCompany?.company_name || 'this company'}. Please choose a different name.`);
      return;
    }

    try {
      setSaving(true);

      let copiedSourceRole: any = null;
      if (copySourceRoleId && copySourceRoleId !== 'blank') {
        copiedSourceRole = availableRolesForCopy.find(
          (r: any) => String(r.id) === String(copySourceRoleId) || String(r.name || '').toLowerCase() === String(copySourceRoleId).toLowerCase()
        );
        if (!copiedSourceRole) {
          for (const cId in allCompaniesRoles) {
            const found = allCompaniesRoles[cId]?.find(
              (r: any) => String(r.id) === String(copySourceRoleId) || String(r.name || '').toLowerCase() === String(copySourceRoleId).toLowerCase()
            );
            if (found) { copiedSourceRole = found; break; }
          }
        }
        if (!copiedSourceRole && mainCompanyRoles.length > 0) {
          copiedSourceRole = mainCompanyRoles.find(
            (r: any) => String(r.id) === String(copySourceRoleId) || String(r.name || '').toLowerCase() === String(copySourceRoleId).toLowerCase()
          );
        }
      }

      const payload = {
        role_name: roleName.trim(),
        name: roleName.trim(),
        display_name: displayName.trim() || roleName.trim(),
        description: description.trim(),
        role_type: roleType,
        scope_type: scopeType,
        status: roleStatus,
        permissions: Array.from(selectedPermissions),
        permission_levels: selectedPermissionLevels,
        company_id: selectedCompanyId,
        copied_from_company_id: copySourceRoleId && copySourceRoleId !== 'blank' ? copySourceCompanyId : null,
        copied_from_role_id: copySourceRoleId && copySourceRoleId !== 'blank' ? String(copiedSourceRole?.id || copySourceRoleId) : null,
        copied_from_role_name: copySourceRoleId && copySourceRoleId !== 'blank' ? String(copiedSourceRole?.name || selectedTemplate || '') : null,
        attendance_exempt: attendanceExempt,
        approval_company_ids: approvalCompanyIds
      };

      let savedRole: CompanyRole | null = null;
      if (editingRole) {
        savedRole = await multiCompanyApi.updateRole(editingRole.id, payload);
        toast.success(`Role "${roleName}" updated successfully!`);
      } else {
        savedRole = await multiCompanyApi.createCompanyRole(selectedCompanyId, payload);
        toast.success(`Role "${roleName}" registered for ${currentCompany?.company_name}!`);
      }

      if (copySourceRoleId) {
        saveRoleCopySource({
          roleId: savedRole?.id || editingRole?.id,
          companyId: selectedCompanyId,
          roleName: roleName.trim(),
          sourceCompanyId: copySourceCompanyId,
          sourceRoleId: copySourceRoleId === 'blank' ? 'blank' : String(copiedSourceRole?.id || copySourceRoleId),
          sourceRoleName: copySourceRoleId === 'blank' ? 'blank' : String(copiedSourceRole?.name || selectedTemplate || ''),
        });
      }

      await Promise.all([
        fetchRolesAndModules(selectedCompanyId),
        fetchAllCompanyRoles()
      ]);
      setModalOpen(false);
    } catch (err: any) {
      toast.error(err.message || 'Error saving role');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRole = (roleId: string, roleName: string) => {
    setDeleteRoleError(null);
    setRoleToDelete({ id: roleId, name: roleName });
  };

  const confirmDeleteRole = async () => {
    if (!roleToDelete) return;
    setDeletingRole(true);
    setDeleteRoleError(null);
    try {
      await multiCompanyApi.deleteRole(roleToDelete.id);
      toast.success(`Role "${roleToDelete.name}" deleted`);
      setRoleToDelete(null);
      await fetchRolesAndModules(selectedCompanyId);
    } catch (err: any) {
      const msg = err.message || 'Failed to delete role';
      setDeleteRoleError(msg);
      toast.error(msg);
    } finally {
      setDeletingRole(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageActions>
        <Button
          onClick={handleOpenAdd}
          className="rounded-xl px-3.5 py-2 h-9 text-xs font-black uppercase tracking-wider bg-[#942392] hover:bg-[#5e0080] text-white shadow-md flex items-center gap-1.5 shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Company Role</span>
        </Button>
      </PageActions>

      {/* Active Company Context Badge */}
      <div className="flex items-center">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#942392]/10 dark:bg-purple-950/40 border border-[#942392]/20 text-xs font-bold text-foreground">
          <Building2 className="w-3.5 h-3.5 text-[#942392] dark:text-purple-300 shrink-0" />
          <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Active Company:</span>
          <span className="font-black text-[#942392] dark:text-purple-200 uppercase tracking-wide">
            {currentCompany?.company_name || 'Rayhar Travels'}
          </span>
        </div>
      </div>

      {/* Roles Table */}
      <Card className="border border-border dark:border-neutral-800 shadow-xs bg-white/70 dark:bg-card/70 backdrop-blur-md rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 py-3 border-b border-border/40 last:border-0">
                <Skeleton className={`h-4 ${i % 2 === 0 ? 'w-40' : 'w-32'} rounded`} />
                <Skeleton className="h-4 w-48 rounded hidden sm:block" />
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
            ))}
          </div>
        ) : roles.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <ShieldCheck className="w-8 h-8 mx-auto text-muted-foreground/30" />
            <p className="text-xs text-muted-foreground font-medium">
              No roles defined yet for {currentCompany?.company_name}. Click "+ Add Company Role" to begin.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/50 dark:bg-neutral-800/60 border-b border-border dark:border-neutral-800 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">
                <tr>
                  <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Role Name</th>
                  <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Role Type</th>
                  <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Scope Boundary</th>
                  <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Assigned Staff</th>
                  <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Status</th>
                  <th className="px-4 py-3.5 text-right text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 dark:divide-neutral-800/40">
                {roles.map((r) => {
                  const isGroup = r.scope_type === 'Parent Group Access' || r.scope_type === 'Parent Group Data';

                  return (
                    <tr key={r.id} className="hover:bg-muted/40 dark:hover:bg-neutral-800/40 transition-colors">
                      {/* Role Name */}
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col gap-1">
                          <span className="text-sm font-bold text-black dark:text-white">
                            {r.name}
                          </span>
                          {r.description && (
                            <span className="text-xs text-muted-foreground truncate max-w-xs">{r.description}</span>
                          )}
                          {(r.attendance_exempt || (Array.isArray(r.approval_company_ids) && r.approval_company_ids.length > 0)) && (
                            <div className="flex flex-wrap items-center gap-1 mt-0.5">
                              {r.attendance_exempt && (
                                <span className="inline-flex items-center px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider rounded-full border border-teal-500/30 bg-teal-500/10 text-teal-700 dark:text-teal-300">
                                  Attendance Exempt
                                </span>
                              )}
                              {Array.isArray(r.approval_company_ids) && r.approval_company_ids.length > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider rounded-full border border-[#942392]/30 bg-[#942392]/10 text-[#942392] dark:text-[#f885d5]">
                                  Approves: {r.approval_company_ids
                                    .map((cid) => companies.find((c) => c.id === Number(cid))?.company_name || `Company #${cid}`)
                                    .join(', ')}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Role Type Pill Badge */}
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400">
                          {r.role_type || 'Operational Role'}
                        </span>
                      </td>

                      {/* Scope Boundary Pill Badge */}
                      <td className="px-4 py-3.5">
                        {(() => {
                          const rawS = r.scope_type || 'Company Staff Data';
                          const lower = (r.name || '').toLowerCase();
                          const dispS = rawS === 'Current Company Only'
                            ? (lower.includes('employee') || lower.includes('driver') || lower.includes('staff') ? 'Own Data Only' : (lower.includes('branch') || lower.includes('leader') ? 'Branch Data Only' : 'Company Staff Data'))
                            : (rawS === 'Parent Group Access' ? 'Parent Group Data' : rawS);
                          return (
                            <span className={`inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] ${
                              dispS === 'Parent Group Data'
                                ? 'border-[#942392]/30 bg-[#942392]/10 text-[#942392] dark:text-[#f885d5]' 
                                : dispS === 'Branch Data Only'
                                ? 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                : dispS === 'Department Data Only'
                                ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                                : dispS === 'Own Data Only'
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : 'border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                            }`}>
                              {dispS}
                            </span>
                          );
                        })()}
                      </td>

                      {/* Assigned Staff Pill Badge - Clickable */}
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => handleViewRoleUsers(r)}
                          className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-[#942392]/10 hover:text-[#942392] hover:border-[#942392]/30 transition-all cursor-pointer group active:scale-95 shadow-2xs"
                          title={`Click to view assigned employees for ${r.name}`}
                        >
                          {r.total_users || 0} Staff
                        </button>
                      </td>

                      {/* Status Pill Badge */}
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                          Active
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenEdit(r)}
                            className="h-8 px-3 rounded-full text-xs font-bold border-border/80 hover:bg-muted"
                          >
                            Edit
                          </Button>

                          {!r.is_system_role && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteRole(r.id, r.name)}
                              className="h-8 w-8 p-0 rounded-full text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                              title="Delete role"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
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

      {/* Upgraded Wide Modal Matching /master/role */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden rounded-3xl bg-card border-none shadow-2xl [&>button]:text-white [&>button]:hover:text-white/80">
          <form onSubmit={handleSaveRole} className="flex flex-col h-full max-h-[92vh] overflow-hidden">
            {/* Modal Header Bar */}
            <DialogHeader className="bg-[#942392] p-6 sm:rounded-t-2xl m-0 text-left shrink-0 border-b border-white/20">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <DialogTitle className="text-lg font-black uppercase tracking-tight text-white">
                    {editingRole ? `Edit Role: ${editingRole.name}` : `Create New Role for ${currentCompany?.company_name}`}
                  </DialogTitle>
                  <DialogDescription className="text-xs font-bold uppercase tracking-wider text-white/80 mt-1">
                    Define role specifications, copy permissions from Main Company, and toggle granular View | Edit access
                  </DialogDescription>
                </div>

                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-white/30 bg-white/20 text-white">
                    {selectedPermissions.size} of {totalVisiblePerms} Permissions Selected
                  </span>
                </div>
              </div>
            </DialogHeader>

            {/* Scrollable Form Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              {/* Role Metadata Box */}
              <div className="space-y-4 p-5 rounded-2xl bg-muted/20 border border-border/50">
                {/* Copy Access By Role Card */}
                <div className="p-4 rounded-xl border border-purple-200/80 dark:border-purple-800/50 bg-purple-50/50 dark:bg-purple-950/20 space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-black uppercase tracking-wider text-[#942392]">
                      Copy Access By Role
                    </Label>
                    <span className="text-[11px] text-muted-foreground font-medium">
                      Copy permissions & auto-update authorization scope
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Company Selector */}
                    <div className="space-y-1">
                      <Label className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                        Company:
                      </Label>
                      <Select 
                        value={copySourceCompanyId.toString()} 
                        onValueChange={(val) => {
                          setCopySourceCompanyId(Number(val));
                          setCopySourceRoleId('');
                        }}
                      >
                        <SelectTrigger className="h-9 text-xs font-bold rounded-xl border-border/60 bg-background text-foreground">
                          <SelectValue placeholder="▼ Select Company" />
                        </SelectTrigger>
                        <SelectContent className="rounded-xl">
                          {companies.map(c => (
                            <SelectItem key={c.id} value={c.id.toString()} className="font-bold text-xs">
                              {c.company_type === 'main' ? `🏛️ MAIN COMPANY (${c.company_name.toUpperCase()})` : `🏢 COMPANY ROLE (${c.company_name.toUpperCase()})`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Role Selector */}
                    <div className="space-y-1">
                      <Label className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                        Role:
                      </Label>
                      <Select value={copySourceRoleId} onValueChange={handleApplyRoleCopy}>
                        <SelectTrigger className="h-9 text-xs font-bold rounded-xl border-border/60 bg-background text-foreground">
                          <SelectValue placeholder="▼ Select Role" />
                        </SelectTrigger>
                        <SelectContent className="rounded-xl max-h-60">
                          <SelectItem value="blank" className="font-bold text-muted-foreground text-xs">
                            ⚪ Blank Template (Clear Permissions)
                          </SelectItem>
                          {availableRolesForCopy.map(r => (
                            <SelectItem
                              key={r.id}
                              value={String(r.id)}
                              className="font-bold text-xs"
                              onPointerUp={() => {
                                if (String(copySourceRoleId) === String(r.id)) {
                                  handleApplyRoleCopy(String(r.id));
                                }
                              }}
                            >
                              🛡️ {r.name} ({r.permission_keys ? r.permission_keys.length : 0} perms)
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>

                {/* Role Details & Authorization Scope */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {/* Role Name */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                      Role Name <span className="text-rose-500">*</span>
                    </Label>
                    <Input
                      value={roleName}
                      onChange={(e) => setRoleName(e.target.value)}
                      placeholder="e.g. Finance Manager, Fleet Supervisor"
                      className="h-10 text-xs font-medium placeholder:font-normal rounded-xl border-border/60 bg-background text-black dark:text-white"
                      required
                    />
                  </div>

                  {/* Status */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                      Status
                    </Label>
                    <Select value={roleStatus} onValueChange={(val: any) => setRoleStatus(val)}>
                      <SelectTrigger className="h-10 text-xs font-bold rounded-xl border-border/60 bg-background text-black dark:text-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl">
                        <SelectItem value="Active" className="font-bold">Active</SelectItem>
                        <SelectItem value="Inactive" className="font-bold">Inactive</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Role Type */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                      Role Type
                    </Label>
                    <Select value={roleType} onValueChange={(val: any) => setRoleType(val)}>
                      <SelectTrigger className="h-10 text-xs font-bold rounded-xl border-border/60 bg-background text-black dark:text-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl">
                        <SelectItem value="Management Role" className="font-bold">Management Role (Director, OM, HOD)</SelectItem>
                        <SelectItem value="Department Role" className="font-bold">Department Role (HR, Finance)</SelectItem>
                        <SelectItem value="Operational Role" className="font-bold">Operational Role (Supervisor, Leader)</SelectItem>
                        <SelectItem value="Employee Role" className="font-bold">Employee Role (Staff, Driver)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Authorization Scope */}
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center justify-between">
                      <span>Authorization Scope</span>
                      <span className="text-[10px] font-medium text-muted-foreground normal-case">
                        Defines employee visibility boundaries
                      </span>
                    </Label>
                    <Select value={scopeType} onValueChange={(val: any) => setScopeType(val)}>
                      <SelectTrigger className="h-auto min-h-10 py-2 text-xs font-bold rounded-xl border-border/60 bg-background text-black dark:text-white">
                        <SelectValue placeholder="▼ Select Authorization" />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl">
                        {AUTHORIZATION_SCOPES.map(s => (
                          <SelectItem key={s.value} value={s.value} className="py-2.5">
                            <div className="flex flex-col items-start gap-0.5 text-left">
                              <span className="font-black text-xs text-foreground flex items-center gap-1.5">
                                <span>{s.title}</span>
                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-purple-100 dark:bg-purple-950 text-[#942392] font-bold">
                                  {s.badge}
                                </span>
                              </span>
                              <span className="text-[11px] text-muted-foreground font-normal">
                                - {s.desc}
                              </span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Role Description */}
                  <div className="space-y-1.5 sm:col-span-2 md:col-span-1">
                    <Label className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                      Role Description
                    </Label>
                    <Input
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Responsibilities for this role..."
                      className="h-10 text-xs font-medium placeholder:font-normal rounded-xl border-border/60 bg-background text-black dark:text-white"
                    />
                  </div>

                  {/* Attendance Exemption (Approver-Only / No Clock-In) */}
                  <div className="sm:col-span-2 md:col-span-3 pt-2 border-t border-border/50 grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-border/60 bg-background p-3.5 flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-teal-600" />
                          Exempt from Attendance Tracking
                        </Label>
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          Users with this role do not need to clock in/out and are automatically excluded from Absent counts, Live Presence absentees, and Attendance Reports.
                        </p>
                      </div>
                      <Switch
                        checked={attendanceExempt}
                        onCheckedChange={setAttendanceExempt}
                        className="shrink-0 mt-0.5 data-[state=checked]:bg-[#942392]"
                      />
                    </div>

                    {/* Cross-Company Leave Approval Targets */}
                    <div className="rounded-xl border border-border/60 bg-background p-3.5 space-y-2">
                      <div className="space-y-0.5">
                        <Label className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-[#942392]" />
                          Cross-Company Leave Approval Access
                        </Label>
                        <p className="text-[11px] text-muted-foreground">
                          Allow holders of this role to switch into and approve leave requests for selected other companies:
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {companies
                          .filter((c) => c.id !== selectedCompanyId)
                          .map((comp) => {
                            const isSelected = approvalCompanyIds.includes(comp.id);
                            return (
                              <button
                                key={comp.id}
                                type="button"
                                onClick={() => {
                                  setApprovalCompanyIds((prev) =>
                                    prev.includes(comp.id)
                                      ? prev.filter((id) => id !== comp.id)
                                      : [...prev, comp.id]
                                  );
                                }}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                                  isSelected
                                    ? 'bg-[#942392] text-white border-[#942392] shadow-xs'
                                    : 'bg-muted/40 text-foreground border-border hover:border-[#942392]/50'
                                }`}
                              >
                                {isSelected && <Check className="w-3 h-3" />}
                                <span>{comp.company_name}</span>
                              </button>
                            );
                          })}
                        {companies.filter((c) => c.id !== selectedCompanyId).length === 0 && (
                          <span className="text-[11px] italic text-muted-foreground">
                            No other companies registered yet.
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-b border-border/60 my-2" />

              {/* Module Permissions Matrix Section */}
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-border/60">
                  <div>
                    <h3 className="text-sm font-bold text-black dark:text-white">
                      Module Permissions Matrix
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Select modules and submodules available for {currentCompany?.company_name} with granular View | Edit access
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleGlobalSelect(true)}
                      className="h-8 px-2.5 text-xs font-black text-[#942392] hover:bg-[#942392]/10 rounded-lg uppercase"
                    >
                      Select All
                    </Button>
                    <span className="text-muted-foreground/40">•</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleGlobalSelect(false)}
                      className="h-8 px-2.5 text-xs font-bold text-muted-foreground hover:bg-muted rounded-lg"
                    >
                      Clear All
                    </Button>
                    <span className="text-muted-foreground/40">•</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleToggleAllCollapse(true)}
                      className="h-8 px-2.5 text-xs font-bold text-black dark:text-white hover:bg-muted rounded-lg"
                    >
                      Expand All
                    </Button>
                  </div>
                </div>

                {/* 2-Column Responsive Matrix */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {visibleModules.map(mod => {
                    const IconComponent = MODULE_ICONS[mod.module_key] || Shield;
                    const perms: ModulePermission[] = mod.permissions || [];
                    const isCollapsed = collapsedModules[mod.module_key];

                    const activeCount = perms.filter(p => selectedPermissions.has(p.permission_key)).length;
                    const allChecked = perms.length > 0 && activeCount === perms.length;
                    const someChecked = activeCount > 0 && !allChecked;

                    return (
                      <div
                        key={mod.module_key}
                        className="rounded-2xl border border-border/60 bg-card overflow-hidden shadow-xs transition-all"
                      >
                        {/* Module Header Bar */}
                        <div className="p-3.5 bg-muted/30 border-b border-border/50 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {/* Module Checkbox */}
                            <button
                              type="button"
                              onClick={() => handleToggleModuleAll(perms)}
                              className="text-[#942392] hover:opacity-80 transition-opacity shrink-0"
                              title={allChecked ? "Deselect all" : "Select all module permissions"}
                            >
                              {allChecked ? (
                                <div className="w-5 h-5 border-2 border-[#942392] bg-[#942392] rounded flex items-center justify-center shadow-xs">
                                  <Check className="w-3.5 h-3.5 text-white stroke-[3.5]" />
                                </div>
                              ) : someChecked ? (
                                <div className="w-5 h-5 border-2 border-[#942392] bg-[#942392]/20 rounded flex items-center justify-center">
                                  <div className="w-2.5 h-1 bg-[#942392] rounded" />
                                </div>
                              ) : (
                                <div className="w-5 h-5 border-2 border-gray-300 dark:border-gray-600 hover:border-[#942392] bg-background rounded transition-colors" />
                              )}
                            </button>

                            <div className="p-1.5 rounded-lg bg-background text-[#942392] shrink-0 border border-border/40">
                              <IconComponent className="w-4 h-4" />
                            </div>

                            <div className="min-w-0">
                              <h4 className="text-xs font-black uppercase tracking-wider text-black dark:text-white truncate">
                                {mod.module_name}
                              </h4>
                              <span className="text-[10px] text-muted-foreground font-medium">
                                {activeCount} of {perms.length} active
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleCollapse(mod.module_key)}
                            className="p-1 hover:bg-background rounded-lg text-black dark:text-white transition-colors shrink-0"
                            title={isCollapsed ? "Expand module" : "Collapse module"}
                          >
                            {isCollapsed ? (
                              <ChevronRight className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                        </div>

                        {/* Checklist items */}
                        {!isCollapsed && (
                          <div className="p-3.5 space-y-2 bg-background/50">
                            {perms.map(p => {
                              const isChecked = selectedPermissions.has(p.permission_key);
                              const currentLevel = selectedPermissionLevels[p.permission_key] || 'edit';

                              return (
                                <div
                                  key={p.id}
                                  onClick={() => handleTogglePermission(p.permission_key)}
                                  className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border transition-all cursor-pointer ${
                                    isChecked
                                      ? 'bg-[#942392]/5 border-[#942392]/25 dark:bg-[#942392]/10'
                                      : 'hover:bg-muted/40 border-border/40'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <div
                                      className={`w-4 h-4 rounded flex items-center justify-center transition-all border shrink-0 ${
                                        isChecked
                                          ? 'bg-[#942392] border-[#942392] text-white shadow-2xs'
                                          : 'border-gray-300 dark:border-gray-600 bg-background hover:border-[#942392]'
                                      }`}
                                    >
                                      {isChecked && <Check className="w-3 h-3 text-white stroke-[3.5]" />}
                                    </div>

                                    <span className={`text-xs font-bold leading-tight truncate ${
                                      isChecked ? 'text-black dark:text-white' : 'text-muted-foreground'
                                    }`}>
                                      {p.display_name}
                                    </span>
                                  </div>

                                  {/* Segmented View | Edit Toggle */}
                                  <div 
                                    className="flex items-center gap-1.5 shrink-0" 
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <div className="inline-flex items-center p-0.5 rounded-full bg-muted/80 dark:bg-neutral-800 border border-border/70 shadow-2xs">
                                      <button
                                        type="button"
                                        onClick={() => handleSetLevel(p.permission_key, 'view')}
                                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider transition-all ${
                                          isChecked && currentLevel === 'view'
                                            ? 'bg-[#942392] text-white shadow-xs'
                                            : isChecked
                                            ? 'text-muted-foreground hover:text-black dark:hover:text-white hover:bg-background/60'
                                            : 'text-muted-foreground/40 hover:text-muted-foreground'
                                        }`}
                                        title="View: Read-only access"
                                      >
                                        View
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleSetLevel(p.permission_key, 'edit')}
                                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider transition-all ${
                                          isChecked && currentLevel === 'edit'
                                            ? 'bg-[#942392] text-white shadow-xs'
                                            : isChecked
                                            ? 'text-muted-foreground hover:text-black dark:hover:text-white hover:bg-background/60'
                                            : 'text-muted-foreground/40 hover:text-muted-foreground'
                                        }`}
                                        title="Edit: Full management privileges"
                                      >
                                        Edit
                                      </button>
                                    </div>
                                    <span className="hidden sm:inline text-[9px] font-mono text-muted-foreground/60">
                                      {p.permission_key}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <DialogFooter className="p-4 sm:p-5 border-t border-border/60 bg-muted/20 shrink-0 flex items-center justify-between gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
                className="border-border/60 text-xs font-bold rounded-full h-10 px-5"
              >
                Cancel
              </Button>

              <Button
                type="submit"
                disabled={saving || !roleName.trim()}
                className="bg-[#942392] hover:bg-[#800A7A] text-white font-bold text-xs uppercase tracking-wider rounded-full h-10 px-6 shadow-md shadow-[#942392]/20"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>{editingRole ? 'Save Changes' : 'Create Role'}</span>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* ASSIGNED USERS MODAL (Matches master/role design) */}
      {/* ========================================================================= */}
      <Dialog open={isUsersModalOpen} onOpenChange={setIsUsersModalOpen}>
        <DialogContent className="max-w-lg p-0 overflow-hidden rounded-2xl [&>button]:text-white [&>button]:hover:text-white/80 border border-border/80 shadow-2xl">
          <DialogHeader className="p-5 border-b border-white/20 bg-[#942392] text-white shrink-0 text-left">
            <div className="min-w-0">
              <DialogTitle className="text-base font-black text-white m-0 truncate">
                Assigned Employees: {selectedRoleForUsers?.name}
              </DialogTitle>
              <DialogDescription className="text-white/80 text-xs font-medium m-0 mt-0.5">
                Staff members currently inheriting permissions from this role
              </DialogDescription>
            </div>
          </DialogHeader>

          <div className="max-h-80 overflow-y-auto p-4 space-y-2">
            {loadingUsers ? (
              <div className="space-y-2 py-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center justify-between p-2.5 rounded-xl border border-border/50">
                    <div className="space-y-1.5">
                      <Skeleton className={`h-3.5 ${i % 2 === 0 ? 'w-36' : 'w-28'} rounded`} />
                      <Skeleton className="h-2.5 w-24 rounded" />
                    </div>
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                ))}
              </div>
            ) : roleUsers.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                No employees are currently assigned to this role.
              </div>
            ) : (
              roleUsers.map((u) => (
                <div
                  key={u.user_id}
                  className="flex items-center justify-between p-2.5 rounded-xl border border-border/50 hover:bg-muted/30 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-gray-900 dark:text-gray-100 truncate">
                      {u.full_name}
                    </p>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {u.email} • {u.branch || "HQ"} {u.department ? `• ${u.department}` : ""}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60 shadow-2xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Active
                  </span>
                </div>
              ))
            )}
          </div>

          <DialogFooter className="p-4 border-t border-border/60 bg-muted/20">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsUsersModalOpen(false)}
              className="rounded-xl text-xs font-bold cursor-pointer"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={!!roleToDelete}
        onOpenChange={(open) => {
          if (!open) {
            setRoleToDelete(null);
            setDeleteRoleError(null);
          }
        }}
        title="Delete Role?"
        description="Are you sure you want to permanently delete this company role?"
        itemLabel={roleToDelete?.name || ''}
        warningMessage="This action is permanent and cannot be undone."
        confirmButtonLabel="Delete Role"
        isDeleting={deletingRole}
        error={deleteRoleError}
        onConfirm={confirmDeleteRole}
      />
    </div>
  );
};

export default Tab9_IAM;
