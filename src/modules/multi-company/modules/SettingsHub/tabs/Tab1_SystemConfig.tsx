import React, { useState, useEffect, useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCompany } from '../../../contexts/CompanyContext';
import { multiCompanyApi } from '../../../services/multiCompanyApi';
import { AuditLogItem } from '../../../types/multiCompany.types';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

export const SYSTEM_ACTIVITY_FILTERS = [
  { id: 'all', label: 'All Activities' },
  { id: 'company', label: 'Company & Entities' },
  { id: 'leave', label: 'Leave & Workflows' },
  { id: 'branch', label: 'Branches' },
  { id: 'personnel', label: 'Personnel' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'role', label: 'IAM Roles' },
] as const;

export type SystemActivityFilterId = (typeof SYSTEM_ACTIVITY_FILTERS)[number]['id'];

export function matchesCategoryFilter(actionCategory: string | null | undefined, filterId: string): boolean {
  if (filterId === 'all') return true;
  const cat = (actionCategory || '').toUpperCase().trim();
  if (!cat) return false;

  switch (filterId) {
    case 'company':
      return cat.startsWith('COMPANY_');
    case 'leave':
      return cat.startsWith('LEAVE_') || cat.startsWith('ATTENDANCE_SETTINGS_');
    case 'branch':
      return cat.startsWith('BRANCH_');
    case 'personnel':
      return cat.startsWith('PERSONNEL_') || cat.startsWith('EMPLOYEE_') || cat === 'WORKSPACE_ASSIGNMENT';
    case 'approvals':
      return cat.startsWith('APPROVAL_');
    case 'role':
      return cat.startsWith('ROLE_') || cat.startsWith('IAM_') || cat.startsWith('PERMISSION_');
    default:
      return cat.toLowerCase().includes(filterId.toLowerCase());
  }
}

export function getCategoryBadgeClass(category: string): string {
  const cat = (category || '').toUpperCase();
  if (cat.startsWith('APPROVAL_')) {
    if (cat.includes('REJECT') || cat.includes('CANCEL')) {
      return 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400';
    }
    return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  }
  if (cat.startsWith('PERSONNEL_') || cat.startsWith('EMPLOYEE_') || cat === 'WORKSPACE_ASSIGNMENT') {
    if (cat.includes('DELETE')) {
      return 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400';
    }
    return 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300';
  }
  if (cat.includes('COMPANY')) {
    return 'border-[#942392]/30 bg-[#942392]/10 text-[#942392] dark:text-[#f885d5]';
  }
  if (cat.includes('LEAVE') || cat.startsWith('ATTENDANCE_SETTINGS_')) {
    return 'border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300';
  }
  if (cat.includes('BRANCH')) {
    return 'border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400';
  }
  if (cat.includes('ROLE') || cat.includes('IAM') || cat.includes('PERMISSION')) {
    return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
  }
  return 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200';
}

export const Tab1_SystemConfig: React.FC = () => {
  const { companies, activeCompany } = useCompany();
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [expandedLogId, setExpandedLogId] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [entriesPerPage, setEntriesPerPage] = useState<number>(10);

  const fetchLogs = async () => {
    try {
      setLoading(true);
      const cId = selectedCompanyFilter === 'all' ? 'all' : parseInt(selectedCompanyFilter, 10);
      const data = await multiCompanyApi.getAuditLogs(cId, 500, selectedMonth || undefined);
      setLogs(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load system audit logs:', err);
      setLogs([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchLogs();
  }, [selectedCompanyFilter, selectedMonth]);

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      // Category filter
      if (!matchesCategoryFilter(log.action_category, selectedCategoryFilter)) {
        return false;
      }

      // Search query across operator name, description, category, and company
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const opName = (log.operator_name || '').toLowerCase();
        const desc = (log.action_description || '').toLowerCase();
        const cat = (log.action_category || '').toLowerCase();
        const comp = (log.company_name || '').toLowerCase();
        if (!opName.includes(q) && !desc.includes(q) && !cat.includes(q) && !comp.includes(q)) {
          return false;
        }
      }

      return true;
    });
  }, [logs, selectedCategoryFilter, searchQuery]);

  // Reset page when search or filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedCompanyFilter, selectedMonth, selectedCategoryFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / entriesPerPage));
  const indexOfLastItem = currentPage * entriesPerPage;
  const indexOfFirstItem = (currentPage - 1) * entriesPerPage;
  const currentLogs = useMemo(() => {
    return filteredLogs.slice(indexOfFirstItem, indexOfLastItem);
  }, [filteredLogs, indexOfFirstItem, indexOfLastItem]);

  const fromIndex = filteredLogs.length === 0 ? 0 : indexOfFirstItem + 1;
  const toIndex = Math.min(indexOfLastItem, filteredLogs.length);

  const formatTimestamp = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      return d.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    } catch {
      return dateStr;
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Filter & Scope Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-muted/30 dark:bg-neutral-900/40 rounded-xl border border-border dark:border-neutral-800">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[11px] font-black uppercase tracking-wider text-black dark:text-white">
            System Activity Scope:
          </span>
          <Select value={selectedCompanyFilter} onValueChange={setSelectedCompanyFilter}>
            <SelectTrigger className="w-72 min-w-[260px] text-xs h-9 bg-background dark:bg-neutral-900 border-border dark:border-neutral-800 font-bold text-black dark:text-white shadow-xs">
              <SelectValue placeholder="All Companies (Group Level)" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs font-bold">
                All Companies (Holding & Subsidiaries)
              </SelectItem>
              {companies.map((c) => (
                <SelectItem key={c.id} value={c.id.toString()} className="text-xs font-bold">
                  {c.company_name} ({c.company_type === 'main' ? 'Main Company' : 'Subsidiary'})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <input
              type="month"
              aria-label="Filter activity by month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="h-9 px-3 text-xs font-bold rounded-xl border border-border dark:border-neutral-800 bg-background dark:bg-neutral-900 text-black dark:text-white shadow-xs focus:outline-none focus:ring-2 focus:ring-[#942392]/30 cursor-pointer"
            />
            {selectedMonth && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedMonth('')}
                className="text-[11px] font-bold text-[#942392] hover:bg-[#942392]/10 h-9 px-2.5 rounded-xl cursor-pointer"
              >
                All Months
              </Button>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void fetchLogs();
              toast.success('Activity records refreshed');
            }}
            className="text-xs font-bold border-border hover:bg-muted h-9 px-4 rounded-xl cursor-pointer"
          >
            Refresh Logs
          </Button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <Card className="p-4 border border-border dark:border-neutral-800 shadow-xs bg-white/70 dark:bg-card/70 backdrop-blur-md rounded-2xl space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {SYSTEM_ACTIVITY_FILTERS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryFilter(cat.id)}
                className={`px-3 py-1.5 rounded-full text-[10px] tracking-wider font-extrabold uppercase border-[1.5px] transition-all cursor-pointer ${
                  selectedCategoryFilter === cat.id
                    ? 'border-[#942392] bg-[#942392] text-white shadow-2xs'
                    : 'border-border/80 bg-muted/40 text-muted-foreground hover:text-foreground'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="w-full md:w-72">
            <Input
              type="text"
              placeholder="Search by operator or action..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 text-xs rounded-xl border-border/80 bg-background"
            />
          </div>
        </div>
      </Card>

      {/* Activity Timeline List */}
      <Card className="border border-border dark:border-neutral-800 shadow-xs bg-white/70 dark:bg-card/70 backdrop-blur-md rounded-2xl overflow-hidden p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <div>
            <h4 className="text-[11px] font-black uppercase tracking-wider text-black dark:text-white">
              System Operations & Administrative Audit Trail
            </h4>
            <p className="text-[11px] text-muted-foreground">
              Immutable logging of administrative actions made by HR and managers across holding and subsidiary entities.
            </p>
          </div>
          <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-[#942392]/30 bg-[#942392]/10 text-[#942392] dark:text-[#f885d5]">
            {filteredLogs.length} Activities Logged
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-border/50">
                <div className="space-y-2 flex-1">
                  <Skeleton className={`h-4 ${i % 2 === 0 ? 'w-2/3' : 'w-1/2'} rounded`} />
                  <Skeleton className="h-3 w-40 rounded" />
                </div>
                <Skeleton className="h-5 w-20 rounded-full shrink-0" />
              </div>
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-xs text-muted-foreground font-medium">
              No matching activity records found for this scope.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {currentLogs.map((log) => {
              const isExpanded = expandedLogId === log.id;
              const hasPayload = Boolean(log.new_values || log.old_values);

              return (
                <div
                  key={log.id}
                  className="p-4 rounded-xl border border-border/70 dark:border-neutral-800 bg-background/80 dark:bg-neutral-900/80 hover:border-[#942392]/40 transition-all space-y-2 shadow-2xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] ${getCategoryBadgeClass(log.action_category)}`}>
                        {(log.action_category || '').replace(/_/g, ' ')}
                      </span>
                      {log.company_name && (
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 text-[9px] tracking-wider font-extrabold uppercase rounded-full border border-border/60 bg-muted/50 text-foreground">
                          {log.company_name}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono font-medium text-muted-foreground">
                      {formatTimestamp(log.created_at)}
                    </span>
                  </div>

                  <p className="text-xs font-bold text-foreground leading-relaxed">
                    {log.action_description}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40 text-[11px] text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <span>Operator:</span>
                      <strong className="text-foreground">{log.operator_name || 'HR Admin'}</strong>
                      {log.operator_role && (
                        <span className="text-[9px] font-extrabold uppercase tracking-wider text-[#942392] px-1.5 py-0.2 rounded bg-[#942392]/10 border border-[#942392]/20">
                          {log.operator_role.replace(/_/g, ' ')}
                        </span>
                      )}
                      {log.ip_address && (
                        <span className="text-[10px] font-mono text-muted-foreground/80">
                          ({log.ip_address})
                        </span>
                      )}
                    </div>

                    {hasPayload && (
                      <button
                        type="button"
                        onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                        className="text-[10px] font-bold text-[#942392] hover:underline cursor-pointer"
                      >
                        {isExpanded ? 'Hide Payload' : 'View Payload Diff'}
                      </button>
                    )}
                  </div>

                  {isExpanded && hasPayload && (
                    <div className="mt-2 p-3 rounded-lg bg-muted/40 dark:bg-neutral-950 font-mono text-[10.5px] border border-border/60 overflow-x-auto space-y-1">
                      {log.old_values && (
                        <div>
                          <span className="text-rose-500 font-bold block mb-0.5">Previous State:</span>
                          <pre className="whitespace-pre-wrap">{JSON.stringify(log.old_values, null, 2)}</pre>
                        </div>
                      )}
                      {log.new_values && (
                        <div className={log.old_values ? 'pt-2 border-t border-border/40' : ''}>
                          <span className="text-emerald-500 font-bold block mb-0.5">Updated State:</span>
                          <pre className="whitespace-pre-wrap">{JSON.stringify(log.new_values, null, 2)}</pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Footer with Pagination */}
        {filteredLogs.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-border/60 gap-4 bg-slate-50/50 dark:bg-slate-900/50 -mx-4 sm:-mx-6 -mb-4 sm:-mb-6 rounded-b-2xl">
            <div className="flex items-center gap-4 text-[10px] font-bold text-foreground uppercase tracking-widest flex-wrap">
              <span>
                TOTAL SHOWING {fromIndex} TO {toIndex} OF {filteredLogs.length} ENTRIES
              </span>
              <div className="flex items-center gap-2">
                <span>SHOW</span>
                <Select
                  value={entriesPerPage.toString()}
                  onValueChange={(val) => {
                    setEntriesPerPage(Number(val));
                    setCurrentPage(1);
                  }}
                >
                  <SelectTrigger className="h-7 text-[10px] font-bold rounded border-border w-[65px] bg-background">
                    <SelectValue placeholder={entriesPerPage.toString()}>{entriesPerPage}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10" className="text-xs font-bold">10</SelectItem>
                    <SelectItem value="25" className="text-xs font-bold">25</SelectItem>
                    <SelectItem value="50" className="text-xs font-bold">50</SelectItem>
                    <SelectItem value="100" className="text-xs font-bold">100</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-[11px] font-bold rounded-md border-border bg-background hover:bg-muted cursor-pointer"
                onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                disabled={currentPage === 1}
              >
                &lt;
              </Button>
              <span className="text-[10px] font-bold text-foreground px-2">
                {currentPage} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-[11px] font-bold rounded-md border-border bg-background hover:bg-muted cursor-pointer"
                onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
                disabled={currentPage === totalPages || totalPages === 0}
              >
                &gt;
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};
export default Tab1_SystemConfig;
