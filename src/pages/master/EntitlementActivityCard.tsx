import { useState, useEffect } from "react";
import { History, TrendingUp, TrendingDown, ChevronRight, ClipboardEdit, RotateCcw, BadgePlus, MinusCircle, ChevronLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getHistoryLogs, clearAllEntitlementHistory, EntitlementHistoryLog } from "@/lib/entitlementHistory";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { EntitlementDetailModal } from "./EntitlementDetailModal";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatSignedLeaveDays } from "@/utils/leaveFormat";

// ——— Badge config ———
export const ACTION_BADGE: Record<string, { bg: string; text: string; dot: string; label: string; border: string }> = {
  'Initial Allocation':    { bg: 'bg-emerald-50 dark:bg-emerald-950/30', text: 'text-emerald-700 dark:text-emerald-400', dot: 'bg-emerald-500', label: 'Initial Allocation', border: 'border-emerald-200 dark:border-emerald-900/40' },
  'Carry Forward':         { bg: 'bg-blue-50 dark:bg-blue-950/30',    text: 'text-blue-700 dark:text-blue-400',    dot: 'bg-blue-500',    label: 'Carry Forward',       border: 'border-blue-200 dark:border-blue-900/40'    },
  'Manual Adjustment':     { bg: 'bg-purple-50 dark:bg-purple-950/30',  text: 'text-purple-700 dark:text-purple-400',  dot: 'bg-purple-500',  label: 'Manual Adjustment',   border: 'border-purple-200 dark:border-purple-900/40'  },
  'Additional Allocation': { bg: 'bg-orange-50 dark:bg-orange-950/30',  text: 'text-orange-700 dark:text-orange-400',  dot: 'bg-orange-500',  label: 'Additional',          border: 'border-orange-200 dark:border-orange-900/40'  },
  'Deduction':             { bg: 'bg-rose-50 dark:bg-rose-950/30',    text: 'text-rose-700 dark:text-rose-400',    dot: 'bg-rose-500',    label: 'Deduction',           border: 'border-rose-200 dark:border-rose-900/40'    },
  'Rollback':              { bg: 'bg-slate-100 dark:bg-slate-800',  text: 'text-slate-600 dark:text-slate-400',   dot: 'bg-slate-400',   label: 'Rollback',            border: 'border-slate-200 dark:border-slate-700'   },
  'Special Leave':         { bg: 'bg-pink-50 dark:bg-pink-950/30',    text: 'text-pink-700 dark:text-pink-400',    dot: 'bg-pink-500',    label: 'Special Leave',       border: 'border-pink-200 dark:border-pink-900/40'    },
  'Maternity Leave':       { bg: 'bg-fuchsia-50 dark:bg-fuchsia-950/30', text: 'text-fuchsia-700 dark:text-fuchsia-400', dot: 'bg-fuchsia-500', label: 'Maternity',           border: 'border-fuchsia-200 dark:border-fuchsia-900/40' },
  'OT Conversion':         { bg: 'bg-teal-50 dark:bg-teal-950/30',    text: 'text-teal-700 dark:text-teal-400',    dot: 'bg-teal-500',    label: 'OT Conversion',       border: 'border-teal-200 dark:border-teal-900/40'    },
  'Policy Update':         { bg: 'bg-indigo-50 dark:bg-indigo-950/30',  text: 'text-indigo-700 dark:text-indigo-400',  dot: 'bg-indigo-500',  label: 'Policy Update',       border: 'border-indigo-200 dark:border-indigo-900/40'  },
};
const DEFAULT_BADGE = { bg: 'bg-slate-50 dark:bg-slate-800', text: 'text-slate-600 dark:text-slate-400', dot: 'bg-slate-400', label: 'Other', border: 'border-slate-200 dark:border-slate-700' };

export function getBadge(actionType: string) {
  return ACTION_BADGE[actionType] || DEFAULT_BADGE;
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
      <Card className="no-card-anim h-full flex flex-col border-border/60 bg-card/77 backdrop-blur-sm">
        <CardHeader className="pb-4 border-b border-border/50 bg-muted/20 flex-shrink-0">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base font-black">
                <History className="w-5 h-5 text-[#942392]" />
                Leave Entitlement Activity
              </CardTitle>
              <CardDescription className="text-[11px] mt-0.5">
                Latest entitlement changes made by HR and the system.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <MonthPicker
                monthYear={selectedMonthStr}
                onSelectMonthYear={setSelectedMonthStr}
                className="appearance-none flex items-center justify-between px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-foreground text-[11px] font-black rounded-lg shadow-sm outline-none cursor-pointer uppercase tracking-widest h-8 min-w-[140px] hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              />
              <button
                onClick={onViewHistory}
                className="text-xs font-bold text-[#942392] hover:text-[#5e0080] flex items-center transition-colors px-2"
              >
                View Full History <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
              </button>
              <button
                onClick={() => {
                  if (window.confirm("Are you sure you want to clear all entitlement activity history?")) {
                    clearAllEntitlementHistory();
                  }
                }}
                className="text-xs font-bold text-rose-500 hover:text-rose-700 flex items-center transition-colors px-2"
                title="Clear all activity history records"
              >
                Clear Records
              </button>
            </div>
          </div>

          <div className="mt-4 flex items-end gap-3">
            <div>
              <p className="text-[10px] font-bold text-foreground uppercase tracking-wider">
                Total Changes ({selectedMonthName})
              </p>
              <p className="text-4xl font-black text-foreground mt-0.5 leading-none">{totalThis}</p>
            </div>
            {totalPrev > 0 && (
              <div className={`flex items-center gap-1 text-xs font-bold mb-1 ${totalTrend >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {totalTrend >= 0
                  ? <TrendingUp className="w-3.5 h-3.5" />
                  : <TrendingDown className="w-3.5 h-3.5" />}
                {Math.abs(totalTrend)}% vs last {isAllYear ? 'year' : 'month'}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3">
            {kpis.map((k, i) => {
              const Icon = k.icon;
              return (
                <div key={i} className={`ui-stat-card ${k.bg} ${k.border} border rounded-xl p-2.5 flex flex-col gap-1`}>
                  <div className="flex items-center gap-1.5">
                    <Icon className={`w-3 h-3 ${k.color}`} />
                    <p className={`text-[9px] font-black uppercase tracking-wider ${k.color} leading-tight`}>
                      {k.label}
                    </p>
                  </div>
                  <p className={`text-2xl font-black ${k.color} leading-none`}>{k.val}</p>
                  <p className={`text-[9px] font-semibold ${k.trend >= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                    {k.trend >= 0 ? '▲' : '▼'} {Math.abs(k.trend)}%
                  </p>
                </div>
              );
            })}
          </div>
        </CardHeader>

        <CardContent className="p-0 flex-1 flex flex-col">
          {paginatedLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-foreground flex-1">
              <History className="w-8 h-8 opacity-20 mb-2" />
              <p className="text-xs font-medium">No activity for {selectedMonthName}.</p>
              <p className="text-[10px] mt-0.5 text-center px-4">
                Perform an allocation or adjustment to see records here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border/40 flex-1">
              {paginatedLogs.map((log, i) => {
                const badge = getBadge(log.action_type);
                const isPositive = log.adjustment >= 0;
                return (
                  <div
                    key={log.history_id || i}
                    onClick={() => setSelectedLog(log)}
                    className="flex items-start gap-3 px-4 py-3 hover:bg-muted/50 transition-colors cursor-pointer"
                  >
                    <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${badge.dot}`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`text-[9px] font-black px-1.5 py-0.5 rounded-md border ${badge.bg} ${badge.text} ${badge.border}`}>
                          {badge.label}
                        </span>
                        <span className="text-xs font-bold text-foreground truncate">{log.employee_name}</span>
                        <span className="text-[10px] text-foreground truncate">{log.leave_type}</span>
                      </div>
                      <div className="flex items-center gap-3 mt-0.5 flex-wrap">
                        <span className={`text-xs font-black ${isPositive ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {formatSignedLeaveDays(log.adjustment, "Days")}
                        </span>
                        <span className="text-[10px] text-foreground">
                          {formatRelativeDate(log.date, log.time)}
                        </span>
                        <span className="text-[10px] text-foreground">By {log.performed_by}</span>
                      </div>
                      {log.reason && (
                        <p className="text-[10px] text-foreground/70 mt-0.5 truncate">{log.reason}</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {thisMonthLogs.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-border/40 gap-4 bg-slate-50/50 dark:bg-slate-900/50 shrink-0">
              <div className="flex items-center gap-4 text-[10px] font-bold text-foreground uppercase tracking-widest">
                <span>TOTAL SHOWING {startIndex + 1} TO {Math.min(startIndex + itemsPerPage, thisMonthLogs.length)} OF {thisMonthLogs.length} ENTRIES</span>
                <div className="flex items-center gap-2">
                  <span>Show</span>
                  <Select value={itemsPerPage.toString()} onValueChange={(val) => { setItemsPerPage(Number(val)); setCurrentPage(1); }}>
                    <SelectTrigger className="h-7 text-[10px] font-bold rounded border-border w-[60px]">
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
                  variant="outline" size="sm" className="h-8 px-3 text-xs font-bold border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-foreground disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                >
                  Prev
                </Button>
                <span className="text-[10px] font-bold text-foreground uppercase tracking-widest">
                  {currentPage} / {totalPages}
                </span>
                <Button
                  variant="outline" size="sm" className="h-8 px-3 text-xs font-bold border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-foreground disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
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
    </>
  );
}
