import { useState, useEffect } from "react";
import { History, TrendingUp, TrendingDown, ChevronRight, ClipboardEdit, RotateCcw, BadgePlus, MinusCircle, Clock, User, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getHistoryLogs, clearAllEntitlementHistory, EntitlementHistoryLog } from "@/lib/entitlementHistory";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { DeleteConfirmDialog } from "@/components/shared/DeleteConfirmDialog";
import { EntitlementDetailModal } from "./EntitlementDetailModal";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatSignedLeaveDays } from "@/utils/leaveFormat";

// ——— Badge config ———
export const ACTION_BADGE: Record<string, { bg: string; text: string; dot: string; label: string; border: string; accent: string }> = {
  'Initial Allocation':    { bg: 'bg-emerald-50 dark:bg-emerald-950/30', text: 'text-emerald-700 dark:text-emerald-400', dot: 'bg-emerald-500', label: 'Initial Allocation', border: 'border-emerald-200 dark:border-emerald-900/40', accent: 'border-l-emerald-500' },
  'Carry Forward':         { bg: 'bg-blue-50 dark:bg-blue-950/30',       text: 'text-blue-700 dark:text-blue-400',       dot: 'bg-blue-500',    label: 'Carry Forward',      border: 'border-blue-200 dark:border-blue-900/40',       accent: 'border-l-blue-500'    },
  'Manual Adjustment':     { bg: 'bg-purple-50 dark:bg-purple-950/30',   text: 'text-purple-700 dark:text-purple-400',   dot: 'bg-purple-500',  label: 'Manual Adjustment',  border: 'border-purple-200 dark:border-purple-900/40',   accent: 'border-l-purple-500'  },
  'Additional Allocation': { bg: 'bg-orange-50 dark:bg-orange-950/30',   text: 'text-orange-700 dark:text-orange-400',   dot: 'bg-orange-500',  label: 'Additional',         border: 'border-orange-200 dark:border-orange-900/40',   accent: 'border-l-orange-500'  },
  'Deduction':             { bg: 'bg-rose-50 dark:bg-rose-950/30',       text: 'text-rose-700 dark:text-rose-400',       dot: 'bg-rose-500',    label: 'Deduction',          border: 'border-rose-200 dark:border-rose-900/40',       accent: 'border-l-rose-500'    },
  'Rollback':              { bg: 'bg-slate-100 dark:bg-slate-800',       text: 'text-slate-600 dark:text-slate-400',     dot: 'bg-slate-400',   label: 'Rollback',           border: 'border-slate-200 dark:border-slate-700',        accent: 'border-l-slate-400'   },
  'Special Leave':         { bg: 'bg-pink-50 dark:bg-pink-950/30',       text: 'text-pink-700 dark:text-pink-400',       dot: 'bg-pink-500',    label: 'Special Leave',      border: 'border-pink-200 dark:border-pink-900/40',       accent: 'border-l-pink-500'    },
  'Maternity Leave':       { bg: 'bg-fuchsia-50 dark:bg-fuchsia-950/30', text: 'text-fuchsia-700 dark:text-fuchsia-400', dot: 'bg-fuchsia-500', label: 'Maternity',          border: 'border-fuchsia-200 dark:border-fuchsia-900/40', accent: 'border-l-fuchsia-500' },
  'OT Conversion':         { bg: 'bg-teal-50 dark:bg-teal-950/30',       text: 'text-teal-700 dark:text-teal-400',       dot: 'bg-teal-500',    label: 'OT Conversion',      border: 'border-teal-200 dark:border-teal-900/40',       accent: 'border-l-teal-500'    },
  'Policy Update':         { bg: 'bg-indigo-50 dark:bg-indigo-950/30',   text: 'text-indigo-700 dark:text-indigo-400',   dot: 'bg-indigo-500',  label: 'Policy Update',      border: 'border-indigo-200 dark:border-indigo-900/40',   accent: 'border-l-indigo-500'  },
};
const DEFAULT_BADGE = { bg: 'bg-slate-50 dark:bg-slate-800', text: 'text-slate-600 dark:text-slate-400', dot: 'bg-slate-400', label: 'Other', border: 'border-slate-200 dark:border-slate-700', accent: 'border-l-slate-400' };

export function getBadge(actionType: string) {
  return ACTION_BADGE[actionType] || DEFAULT_BADGE;
}

function getInitials(name?: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function formatRelativeDate(dateStr: string, timeStr?: string): string {
  const today = new Date().toISOString().split('T')[0];
  const yest  = new Date(Date.now() - 86400000).toISOString().split('T')[0];
  const suffix = timeStr ? ` • ${timeStr}` : '';
  if (dateStr === today) return `Today${suffix}`;
  if (dateStr === yest)  return `Yesterday${suffix}`;
  const d = new Date(dateStr);
  return `${d.getDate()} ${d.toLocaleString('en-MY', { month: 'short' })}${suffix}`;
}

interface Props {
  onViewHistory: () => void;
}

export default function EntitlementActivityCard({ onViewHistory }: Props) {
  const [logs, setLogs] = useState<EntitlementHistoryLog[]>([]);
  const [selectedMonthStr, setSelectedMonthStr] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [selectedLog, setSelectedLog] = useState<EntitlementHistoryLog | null>(null);
  const [clearHistoryOpen, setClearHistoryOpen] = useState(false);

  const reload = () => setLogs(getHistoryLogs());

  useEffect(() => {
    reload();
    window.addEventListener('entitlementHistoryUpdated', reload);
    return () => window.removeEventListener('entitlementHistoryUpdated', reload);
  }, []);

  // Reset page when month changes
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedMonthStr]);

  const isAllYear = selectedMonthStr.endsWith('-all');
  const [yStr, mStr] = selectedMonthStr.split('-');
  
  let selectedMonthName = selectedMonthStr;
  let thisMonthLogs = [];
  let prevMonthLogs = [];

  if (isAllYear || !mStr) {
    const year = parseInt(yStr);
    selectedMonthName = `${year}`;
    thisMonthLogs = logs.filter(l => l.date.startsWith(`${year}-`));
    prevMonthLogs = logs.filter(l => l.date.startsWith(`${year - 1}-`));
  } else {
    const d = new Date(parseInt(yStr), parseInt(mStr) - 1, 1);
    selectedMonthName = d.toLocaleString('en-MY', { month: 'long', year: 'numeric' });
    thisMonthLogs = logs.filter(l => l.date.startsWith(`${yStr}-${mStr}`));
    
    const prevD = new Date(parseInt(yStr), parseInt(mStr) - 2, 1);
    const prevMonthStr = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, '0')}`;
    prevMonthLogs = logs.filter(l => l.date.startsWith(prevMonthStr));
  }

  const totalThis = thisMonthLogs.length;
  const totalPrev = prevMonthLogs.length;
  const totalTrend = totalPrev > 0 ? Math.round(((totalThis - totalPrev) / totalPrev) * 100) : 0;

  function count(list: EntitlementHistoryLog[], type: string) {
    return list.filter(l => l.action_type === type).length;
  }
  function trend(cur: number, prev: number): number {
    return prev > 0 ? Math.round(((cur - prev) / prev) * 100) : 0;
  }

  const kpis = [
    {
      label: 'Manual Adjustments', icon: ClipboardEdit,
      val:   count(thisMonthLogs, 'Manual Adjustment'),
      trend: trend(count(thisMonthLogs, 'Manual Adjustment'), count(prevMonthLogs, 'Manual Adjustment')),
      color: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-50 dark:bg-purple-950/40', dot: 'bg-purple-500', border: 'border-purple-200 dark:border-purple-800/40',
    },
    {
      label: 'Carry Forward', icon: RotateCcw,
      val:   count(thisMonthLogs, 'Carry Forward'),
      trend: trend(count(thisMonthLogs, 'Carry Forward'), count(prevMonthLogs, 'Carry Forward')),
      color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-50 dark:bg-blue-950/40', dot: 'bg-blue-500', border: 'border-blue-200 dark:border-blue-800/40',
    },
    {
      label: 'Additional Allocation', icon: BadgePlus,
      val:   count(thisMonthLogs, 'Additional Allocation'),
      trend: trend(count(thisMonthLogs, 'Additional Allocation'), count(prevMonthLogs, 'Additional Allocation')),
      color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-50 dark:bg-orange-950/40', dot: 'bg-orange-500', border: 'border-orange-200 dark:border-orange-800/40',
    },
    {
      label: 'Deductions', icon: MinusCircle,
      val:   count(thisMonthLogs, 'Deduction'),
      trend: trend(count(thisMonthLogs, 'Deduction'), count(prevMonthLogs, 'Deduction')),
      color: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-50 dark:bg-rose-950/40', dot: 'bg-rose-500', border: 'border-rose-200 dark:border-rose-800/40',
    },
  ];

  const totalPages = Math.max(1, Math.ceil(thisMonthLogs.length / itemsPerPage));
  const paginatedLogs = thisMonthLogs.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;

  return (
    <>
      <Card className="no-card-anim h-full flex flex-col rounded-2xl border border-border/70 bg-card shadow-sm overflow-hidden">
        <CardHeader className="p-5 pb-4 border-b border-border/50 bg-muted/20 flex-shrink-0 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#942392]/10 dark:bg-[#942392]/20 border border-[#942392]/20 flex items-center justify-center shrink-0">
                <History className="w-5 h-5 text-[#942392]" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <CardTitle className="text-base font-black tracking-tight text-foreground">
                    Leave Entitlement Activity
                  </CardTitle>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black bg-[#942392]/10 text-[#942392] border border-[#942392]/20">
                    {totalThis} {totalThis === 1 ? 'change' : 'changes'}
                  </span>
                  {totalPrev > 0 && (
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      totalTrend >= 0
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-900/40'
                        : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-900/40'
                    }`}>
                      {totalTrend >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                      {Math.abs(totalTrend)}% vs last {isAllYear ? 'year' : 'month'}
                    </span>
                  )}
                </div>
                <CardDescription className="text-xs mt-0.5">
                  Latest entitlement changes made by HR and the system for {selectedMonthName}.
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <MonthPicker
                monthYear={selectedMonthStr}
                onSelectMonthYear={setSelectedMonthStr}
                className="min-w-[140px] dark:hover:border-slate-700"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onViewHistory}
                className="h-9 rounded-xl border-[#942392]/30 text-[#942392] hover:bg-[#942392]/10 hover:text-[#7a1b78] font-bold text-xs gap-1"
              >
                View Full History <ChevronRight className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setClearHistoryOpen(true)}
                className="h-9 rounded-xl text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-bold text-xs gap-1.5"
                title="Clear all activity history records"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {kpis.map((k, i) => {
              const Icon = k.icon;
              return (
                <div
                  key={i}
                  className={`ui-stat-card ${k.bg} ${k.border} border rounded-xl p-3.5 flex items-center justify-between gap-2 transition-all hover:shadow-sm`}
                >
                  <div className="min-w-0">
                    <p className={`text-[10px] font-black uppercase tracking-wider ${k.color} truncate`}>
                      {k.label}
                    </p>
                    <p className={`text-2xl font-black ${k.color} leading-tight mt-1`}>{k.val}</p>
                    <p className={`text-[10px] font-bold mt-0.5 ${k.trend >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400'}`}>
                      {k.trend >= 0 ? '▲' : '▼'} {Math.abs(k.trend)}%
                    </p>
                  </div>
                  <div className={`w-9 h-9 rounded-xl bg-white/70 dark:bg-black/20 border ${k.border} flex items-center justify-center shrink-0`}>
                    <Icon className={`w-4 h-4 ${k.color}`} />
                  </div>
                </div>
              );
            })}
          </div>
        </CardHeader>

        <CardContent className="p-0 flex-1 flex flex-col bg-muted/10">
          {paginatedLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground flex-1">
              <div className="w-12 h-12 rounded-2xl bg-muted/50 flex items-center justify-center mb-3">
                <History className="w-6 h-6 opacity-40" />
              </div>
              <p className="text-sm font-bold text-foreground">No activity for {selectedMonthName}</p>
              <p className="text-xs mt-1 text-center px-4">
                Perform an allocation or adjustment to see entitlement cards here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 p-5 flex-1 content-start">
              {paginatedLogs.map((log, i) => {
                const badge = getBadge(log.action_type);
                const isPositive = log.adjustment >= 0;
                return (
                  <div
                    key={log.history_id || i}
                    onClick={() => setSelectedLog(log)}
                    className={`group relative rounded-xl border border-border/70 border-l-4 ${badge.accent} bg-card p-4 shadow-xs hover:shadow-md hover:border-[#942392]/40 transition-all duration-150 cursor-pointer flex flex-col gap-3`}
                  >
                    {/* Top row: Action badge + signed days pill */}
                    <div className="flex items-center justify-between gap-2">
                      <span className={`inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border ${badge.bg} ${badge.text} ${badge.border}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                        {badge.label}
                      </span>
                      <span className={`inline-flex items-center text-xs font-black px-2.5 py-1 rounded-full border tabular-nums ${
                        isPositive
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-900/40'
                          : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-900/40'
                      }`}>
                        {formatSignedLeaveDays(log.adjustment, "Days")}
                      </span>
                    </div>

                    {/* Employee & leave type */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-9 h-9 rounded-full ${badge.bg} ${badge.text} border ${badge.border} flex items-center justify-center text-xs font-black shrink-0`}>
                        {getInitials(log.employee_name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-extrabold text-foreground group-hover:text-[#942392] transition-colors truncate">
                          {log.employee_name}
                        </p>
                        <p className="text-xs font-medium text-muted-foreground truncate">
                          {log.leave_type}
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-muted-foreground/40 group-hover:text-[#942392] group-hover:translate-x-0.5 transition-all shrink-0" />
                    </div>

                    {/* Reason snippet */}
                    {log.reason && (
                      <p className="text-xs text-muted-foreground bg-muted/40 rounded-lg px-3 py-2 line-clamp-2 border border-border/40">
                        {log.reason}
                      </p>
                    )}

                    {/* Meta footer */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Clock className="w-3.5 h-3.5 opacity-70" />
                        {formatRelativeDate(log.date, log.time)}
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-medium truncate max-w-[60%]">
                        <User className="w-3.5 h-3.5 opacity-70 shrink-0" />
                        <span className="truncate">By {log.performed_by}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {thisMonthLogs.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-border/50 gap-4 bg-card shrink-0">
              <div className="flex items-center gap-4 text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
                <span>TOTAL SHOWING {startIndex + 1} TO {Math.min(startIndex + itemsPerPage, thisMonthLogs.length)} OF {thisMonthLogs.length} ENTRIES</span>
                <div className="flex items-center gap-2">
                  <span>Show</span>
                  <Select value={itemsPerPage.toString()} onValueChange={(val) => { setItemsPerPage(Number(val)); setCurrentPage(1); }}>
                    <SelectTrigger className="h-7 text-[10px] font-bold rounded-lg border-border w-[60px]">
                      <SelectValue placeholder={itemsPerPage.toString()}>{itemsPerPage}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="10">10</SelectItem>
                      <SelectItem value="25">25</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                      <SelectItem value="100">100</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline" size="sm" className="h-8 px-3 text-xs font-bold border border-border rounded-lg bg-background text-foreground disabled:opacity-40 hover:bg-muted"
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                >
                  Prev
                </Button>
                <span className="text-[10px] font-bold text-foreground uppercase tracking-widest px-1">
                  {currentPage} / {totalPages}
                </span>
                <Button
                  variant="outline" size="sm" className="h-8 px-3 text-xs font-bold border border-border rounded-lg bg-background text-foreground disabled:opacity-40 hover:bg-muted"
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {selectedLog && (
        <EntitlementDetailModal log={selectedLog} onClose={() => setSelectedLog(null)} />
      )}

      <DeleteConfirmDialog
        open={clearHistoryOpen}
        onOpenChange={setClearHistoryOpen}
        title="Clear Activity History?"
        description="Are you sure you want to permanently clear all entitlement activity history records?"
        itemLabel="All Entitlement Activity Logs"
        warningMessage="This action is permanent and cannot be undone."
        confirmButtonLabel="Clear History"
        onConfirm={() => {
          clearAllEntitlementHistory();
          setClearHistoryOpen(false);
        }}
      />
    </>
  );
}
