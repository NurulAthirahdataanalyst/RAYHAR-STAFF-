import React, { useState, useEffect } from 'react';
import { useSearchParams, Navigate, useNavigate } from 'react-router-dom';
import { 
  Settings, 
  Building2, 
  CalendarClock, 
  Clock, 
  FileCheck2, 
  History,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldAlert,
  ArrowLeft,
  Eye,
} from 'lucide-react';
import { Tab1_SystemConfig } from './tabs/Tab1_SystemConfig';
import { Tab6_WorkScheduleMgmt } from './tabs/Tab6_WorkScheduleMgmt';
import { Tab7_AttendanceConfig } from './tabs/Tab7_AttendanceConfig';
import { Tab8_LeaveWorkflowConfig } from './tabs/Tab8_LeaveWorkflowConfig';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '@/components/ui/tooltip';
import { useCompany } from '../../contexts/CompanyContext';
import { multiCompanyApi } from '../../services/multiCompanyApi';
import { AuditLogItem } from '../../types/multiCompany.types';
import PageActions, { PageHeaderMeta } from '@/components/layout/PageActions';
import { useRole } from '@/contexts/RoleContext';

export type SettingsTabId = 
  | 'attendance'
  | 'schedule'
  | 'leave'
  | 'system';

interface TabDefinition {
  id: SettingsTabId;
  label: string;
  badge?: string;
  icon: React.ElementType;
}

const SETTINGS_TABS: TabDefinition[] = [
  { id: 'attendance', label: 'Attendance Config', icon: Clock },
  { id: 'schedule', label: 'Work Schedules', icon: CalendarClock },
  { id: 'leave', label: 'Leave & Approvals', icon: FileCheck2 },
  { id: 'system', label: 'System Activity', icon: History },
];

const LEGACY_TAB_REDIRECTS: Record<string, string> = {
  employee: '/employees',
  personnel: '/employees',
  staff: '/employees',
  company: '/organization/entities',
  branch: '/organization/branches',
  department: '/organization/departments',
  iam: '/organization/roles',
};

export const SettingsLayout: React.FC = () => {
  const navigate = useNavigate();
  const { hasPermission, canEdit, loading: roleLoading } = useRole();
  const canViewSettings = hasPermission('settings.manage');
  const canEditSettings = canEdit('settings.manage');
  const [searchParams, setSearchParams] = useSearchParams();
  const rawParam = (searchParams.get('tab') || '').toLowerCase();
  const initialTab: SettingsTabId = (rawParam && SETTINGS_TABS.some(t => t.id === rawParam)) 
    ? (rawParam as SettingsTabId) 
    : 'attendance';
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const { activeCompany } = useCompany();
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('settings_tabs_collapsed') === 'true';
    }
    return false;
  });

  const toggleCollapsed = () => {
    setIsCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('settings_tabs_collapsed', String(next));
      return next;
    });
  };

  useEffect(() => {
    const tabParam = (searchParams.get('tab') || '').toLowerCase() as SettingsTabId;
    if (tabParam && SETTINGS_TABS.some(t => t.id === tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  if (rawParam && LEGACY_TAB_REDIRECTS[rawParam]) {
    return <Navigate to={LEGACY_TAB_REDIRECTS[rawParam]} replace />;
  }

  if (roleLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#942392]" />
      </div>
    );
  }

  if (!canViewSettings) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-forbidden-title"
          className="w-full max-w-md rounded-2xl bg-card dark:bg-neutral-900 border border-border dark:border-neutral-800 shadow-2xl p-6 sm:p-8 text-center space-y-5 animate-in fade-in zoom-in-95 duration-200"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h2
              id="settings-forbidden-title"
              className="text-lg font-black tracking-tight text-foreground"
            >
              403 | Forbidden
            </h2>
            <p className="text-sm text-muted-foreground">
              You are not authorized to view this page.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/', { replace: true })}
            className="inline-flex items-center justify-center gap-2 w-full px-5 py-2.5 rounded-xl bg-[#942392] hover:bg-[#7d1d7b] text-white text-xs font-black uppercase tracking-wider shadow-md transition-all active:scale-98 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Return to Dashboard</span>
          </button>
        </div>
      </div>
    );
  }

  const handleTabChange = (tabId: SettingsTabId) => {
    setActiveTab(tabId);
    setSearchParams({ tab: tabId });
  };

  const openAuditLogs = async () => {
    setAuditModalOpen(true);
    setLoadingAudit(true);
    try {
      const logs = await multiCompanyApi.getAuditLogs(activeCompany?.id);
      setAuditLogs(logs);
    } catch (err) {
      console.error('Error loading audit logs:', err);
    } finally {
      setLoadingAudit(false);
    }
  };

  return (
    <div className="space-y-6 pb-16 w-full">
      <PageHeaderMeta
        title="Settings & Policies"
        description={`Attendance rules, work schedules, leave approval workflows, and system activity for ${activeCompany?.company_name || 'Rayhar Travels'}`}
      />
      <PageActions>
        <button 
          onClick={() => handleTabChange('system')}
          className="flex items-center gap-2 px-4 py-2 bg-[#942392]/10 text-[#942392] hover:bg-[#942392]/15 border border-[#942392]/20 font-black text-[10px] uppercase tracking-widest rounded-xl transition-all shadow-xs cursor-pointer"
        >
          <History className="w-3.5 h-3.5" />
          <span>View Audit Log</span>
        </button>
      </PageActions>

      {/* VIEW-ONLY ACCESS BANNER */}
      {!canEditSettings && (
        <div
          role="status"
          className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300/70 dark:border-amber-700/40 text-amber-950 dark:text-amber-100 text-xs"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300">
            <Eye className="w-4 h-4" />
          </span>
          <div>
            <span className="font-black uppercase tracking-wider mr-1.5">View-Only Access:</span>
            <span className="font-medium opacity-90">
              Your role has read-only permission for Settings &amp; Policies. Editing and saving changes are disabled.
            </span>
          </div>
        </div>
      )}

      {/* 2-COLUMN ENTERPRISE LAYOUT: ASIDE TABS ON LEFT, ACTIVE CARD ON RIGHT */}
      <div className="flex flex-col lg:flex-row gap-6 items-start w-full">
        {/* ASIDE NAVIGATION TABS (Collapsible, Rayhar Purple Gradient, Yellow Active Accent) */}
        <aside className={`w-full shrink-0 lg:sticky lg:top-[calc(var(--page-header-height,88px)+16px)] lg:self-start z-10 transition-all duration-300 ${
          isCollapsed ? 'lg:w-20' : 'lg:w-64 xl:w-72'
        }`}>
          <div className="bg-gradient-to-b from-[#800A7A] via-[#942392] to-[#3d0052] p-2.5 sm:p-3 rounded-2xl shadow-lg border border-[#942392]/20 flex flex-row lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible scrollbar-none">
            {/* Header row with Title and Collapse/Expand Toggle */}
            <div className={`px-2 pt-1.5 pb-2 flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'} border-b border-white/15 mb-2`}>
              {!isCollapsed && (
                <span className="text-[10px] font-black tracking-widest uppercase text-white/80">
                  Configuration Tabs
                </span>
              )}
              <button
                type="button"
                onClick={toggleCollapsed}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer shadow-xs flex items-center justify-center"
                title={isCollapsed ? "Expand Tabs Bar" : "Collapse Tabs Bar"}
                aria-label={isCollapsed ? "Expand Tabs Bar" : "Collapse Tabs Bar"}
              >
                {isCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4 text-white" />
                ) : (
                  <PanelLeftClose className="w-4 h-4 text-white" />
                )}
              </button>
            </div>

            <TooltipProvider delayDuration={100}>
              {SETTINGS_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                const IconComponent = tab.icon;

                if (isCollapsed) {
                  return (
                    <Tooltip key={tab.id}>
                      <TooltipTrigger asChild>
                        <button
                          onClick={() => handleTabChange(tab.id)}
                          aria-label={tab.label}
                          className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300 mx-auto group cursor-pointer ${
                            isActive 
                              ? "bg-[#ffff00] text-[#942392] shadow-md" 
                              : "text-white/90 hover:text-white hover:bg-white/10"
                          }`}
                        >
                          <IconComponent className={`w-5 h-5 shrink-0 transition-transform group-hover:scale-110 ${
                            isActive ? "text-[#942392]" : "text-white"
                          }`} />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent 
                        side="right" 
                        sideOffset={12}
                        className="bg-sidebar text-white border border-sidebar-border rounded-[12px] px-3.5 py-2 text-[11px] font-bold shadow-[0_8px_25px_rgba(123,0,153,0.08)] dark:shadow-[0_8px_25px_rgba(0,0,0,0.5)] z-50 whitespace-nowrap"
                      >
                        {tab.label}
                      </TooltipContent>
                    </Tooltip>
                  );
                }

                return (
                  <button
                    key={tab.id}
                    onClick={() => handleTabChange(tab.id)}
                    className={`flex items-center py-2.5 lg:py-3 px-3.5 sm:px-4 text-[10px] font-black uppercase tracking-wider rounded-xl transition-all duration-300 text-left shrink-0 lg:shrink lg:w-full whitespace-nowrap lg:whitespace-normal group cursor-pointer ${
                      isActive 
                        ? "bg-[#ffff00] text-[#942392] shadow-md font-black" 
                        : "text-white/90 hover:text-white hover:bg-white/10 font-bold"
                    }`}
                  >
                    <IconComponent className={`w-4 h-4 shrink-0 mr-2.5 transition-transform group-hover:scale-110 ${
                      isActive ? "text-[#942392]" : "text-white"
                    }`} />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </TooltipProvider>
          </div>
        </aside>

        {/* ACTIVE TAB CONTENTS */}
        <div className="flex-1 min-w-0 w-full space-y-4">
          {activeTab === 'attendance' && <Tab7_AttendanceConfig readOnly={!canEditSettings} />}
          {activeTab === 'schedule' && <Tab6_WorkScheduleMgmt readOnly={!canEditSettings} />}
          {activeTab === 'leave' && <Tab8_LeaveWorkflowConfig readOnly={!canEditSettings} />}
          {activeTab === 'system' && <Tab1_SystemConfig />}
        </div>
      </div>

      {/* AUDIT LOG MODAL */}
      <Dialog open={auditModalOpen} onOpenChange={setAuditModalOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-hidden flex flex-col bg-card dark:bg-neutral-900 border border-border dark:border-neutral-800 rounded-2xl shadow-2xl p-6">
          <DialogHeader className="shrink-0 pb-3 border-b border-border/40">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-[#942392]/10 rounded-xl text-[#942392]">
                <History className="w-5 h-5" />
              </div>
              <div>
                <DialogTitle className="text-base font-black text-foreground uppercase tracking-tight">
                  Configuration Audit Trail
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Complete history of administrative operations, company switches, and policy changes
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto py-4 space-y-2.5">
            {loadingAudit ? (
              <div className="py-12 text-center text-xs text-muted-foreground animate-pulse font-bold uppercase tracking-wider">
                Loading audit trail records...
              </div>
            ) : auditLogs.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted-foreground italic">
                No recent audit log entries recorded.
              </div>
            ) : (
              auditLogs.map((log) => (
                <div 
                  key={log.id} 
                  className="p-3 bg-muted/30 dark:bg-neutral-800/40 border border-border/40 dark:border-neutral-800 rounded-xl flex items-start justify-between gap-4 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-black text-[#942392] uppercase text-[10px] tracking-wider px-2 py-0.5 bg-[#942392]/10 rounded-md">
                        {log.action}
                      </span>
                      <span className="font-bold text-foreground text-[11px]">
                        {log.entity_type} {log.entity_id ? `(#${log.entity_id})` : ''}
                      </span>
                    </div>
                    {log.details && (
                      <p className="text-[11px] text-muted-foreground">
                        {typeof log.details === 'string' ? log.details : JSON.stringify(log.details)}
                      </p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-[10px] text-muted-foreground block font-mono">
                      {new Date(log.created_at).toLocaleString()}
                    </span>
                    <span className="text-[9px] font-bold text-foreground/80">
                      User #{log.user_id}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default SettingsLayout;
