import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useRole } from "@/contexts/RoleContext";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import { printOutstationAssignmentDetail } from "@/utils/outstationPrintTemplate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogHeader } from "@/components/ui/dialog";
import PageHeader from "@/components/layout/PageHeader";
import PageActions from "@/components/layout/PageActions";
import { ExportDropdown } from "@/components/shared/ExportDropdown";
import { exportToCSV } from "@/utils/export";
import { Loader2, Plane, MapPin, Calendar, Clock, CheckCircle2, XCircle, AlertCircle , X} from 'lucide-react';
import { MonthPicker } from "@/components/shared/MonthPicker";
import { YearPopover } from "@/components/shared/YearPopover";
import { Search, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { API_BASE_URL } from "../../config/api";

const PINK = "#f746b9";

function fmtDate(d: string) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-MY", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }).toUpperCase();
}

function diffDays(start: string, end: string) {
  const s = new Date(start), e = new Date(end);
  return Math.max(1, Math.ceil((e.getTime() - s.getTime()) / 86400000) + 1);
}

function daysRemaining(end: string) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const e = new Date(end);
  e.setHours(0, 0, 0, 0);
  return Math.ceil((e.getTime() - now.getTime()) / 86400000);
}

function statusBadge(status: string) {
  switch (status) {
    case "Active":    return <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-bold uppercase rounded-full border-[1.5px] whitespace-nowrap bg-[#fdf4ff] text-[#942392] border-[#942392]/20 dark:bg-[#942392]/20 dark:text-purple-300 dark:border-[#942392]/40">Active</span>;
    case "Upcoming":  return <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-bold uppercase rounded-full border-[1.5px] whitespace-nowrap bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40">Upcoming</span>;
    case "Completed": return <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-bold uppercase rounded-full border-[1.5px] whitespace-nowrap bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/20 dark:text-blue-300 dark:border-blue-500/40">Completed</span>;
    case "Cancelled": return <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-bold uppercase rounded-full border-[1.5px] whitespace-nowrap bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">Cancelled</span>;
    default:          return <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-bold uppercase rounded-full border-[1.5px] whitespace-nowrap bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">{status}</span>;
  }
}

type Assignment = {
  id: number;
  destination: string;
  client_company?: string;
  purpose?: string;
  project?: string;
  start_date: string;
  end_date: string;
  total_days?: number;
  status: string;
  assigned_by_name?: string;
  assigned_at: string;
  meeting_title?: string;
};

const formatShortDate = (dString: string) => {
  if (!dString) return "-";
  const d = new Date(dString);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase();
};

export default function MyOutstation() {
  const { userId, loading: roleLoading } = useRole();
  const { activeCompany } = useCompany();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get("tab");
  const validTabs = ["Upcoming", "Active", "Completed", "Cancelled"];
  const defaultTab = initialTab && validTabs.map(t=>t.toLowerCase()).includes(initialTab.toLowerCase()) ? validTabs.find(t=>t.toLowerCase()===initialTab.toLowerCase()) : "Upcoming";
  const [viewFormAssignment, setViewFormAssignment] = useState<any>(null);
  const [tab, setTab] = useState<"Upcoming"|"Active"|"Completed"|"Cancelled">(defaultTab as any);

  useEffect(() => {
    if (initialTab && validTabs.map(t=>t.toLowerCase()).includes(initialTab.toLowerCase())) {
      setTab(validTabs.find(t=>t.toLowerCase()===initialTab.toLowerCase()) as any);
    }
  }, [initialTab]);

  const [viewMode, setViewMode] = useState<"month"|"year">("month");
  const [selectedMonth, setSelectedMonth] = useState((new Date().getMonth() + 1).toString());
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear().toString());
  const [search, setSearch] = useState("");


  useEffect(() => {
    if (!userId) return;
    let active = true;
    const fetch_ = async () => {
      setLoading(true);
      let attempts = 0;
      while (attempts < 3 && active) {
        try {
          attempts++;
          const res = await fetch(`${API_BASE_URL}/api/outstation?role=employee&user_id=${userId}`);
          const data = await res.json();
          if (active && data.success) {
            setAssignments(data.assignments || []);
            break;
          }
        } catch (err) {
          console.warn(`MyOutstation fetch attempt ${attempts} failed:`, err);
          if (attempts < 3 && active) {
            await new Promise((r) => setTimeout(r, 1200 * attempts));
          }
        }
      }
      if (active) setLoading(false);
    };
    void fetch_();
    return () => { active = false; };
  }, [userId]);

  const baseFiltered = assignments.filter(a => {
    if (search) {
      const q = search.toLowerCase();
      if (!a.destination.toLowerCase().includes(q) && 
          !a.purpose?.toLowerCase().includes(q) && 
          !a.project?.toLowerCase().includes(q) &&
          !a.meeting_title?.toLowerCase().includes(q)) return false;
    }

    const startDate = new Date(a.start_date);
    const endDate = new Date(a.end_date);
    const selY = parseInt(selectedYear);
    const selM = parseInt(selectedMonth);

    if (viewMode === 'year') {
      if (startDate.getFullYear() !== selY && endDate.getFullYear() !== selY) return false;
    } else {
      const start = startDate.getFullYear() * 12 + startDate.getMonth();
      const end = endDate.getFullYear() * 12 + endDate.getMonth();
      const sel = selY * 12 + (selM - 1);
      if (sel < start || sel > end) return false;
    }
    return true;
  });

  const counts = {
    Upcoming: baseFiltered.filter(a => a.status === "Upcoming").length,
    Active: baseFiltered.filter(a => a.status === "Active").length,
    Completed: baseFiltered.filter(a => a.status === "Completed").length,
    Cancelled: baseFiltered.filter(a => a.status === "Cancelled").length,
  };

  const filtered = baseFiltered.filter(a => a.status === tab);
  const active = assignments.find(a => a.status === "Active");
  const nextUpcoming = assignments.filter(a => a.status === "Upcoming").sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime())[0];

  if (roleLoading) return (
    <div className="space-y-6 py-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
      </div>
      <Skeleton className="h-[420px] w-full rounded-[24px]" />
    </div>
  );

  return (
    <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-500">

      {/* Current / Active Trip Banner */}
      {active && (
        <Card className="border-2 border-pink-200 dark:border-pink-500/30 bg-gradient-to-r from-pink-50 to-white dark:from-pink-950/40 dark:to-slate-900 shadow-sm overflow-hidden rounded-2xl">
          <CardContent className="p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-xl shadow-sm" style={{ background: `linear-gradient(135deg, ${PINK}, #f9a8d4)` }}>
                  <Plane className="w-6 h-6 text-white" />
                </div>
                <div>
                   <p className="text-[10px] font-bold uppercase tracking-widest text-pink-400 mb-0.5">Currently On Outstation</p>
                  <h3 className="text-lg font-bold text-foreground dark:text-gray-100 flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-pink-500 shrink-0" />
                    {active.purpose
                      ? <>{active.purpose} <span className="text-pink-400 font-bold">·</span> {active.destination}</>
                      : active.destination
                    }
                  </h3>
                </div>
              </div>
              <div className="text-right shrink-0">
                {statusBadge(active.status)}
                <p className="text-xs text-pink-500 font-semibold mt-1.5">
                  {daysRemaining(active.end_date) >= 0 ? `${daysRemaining(active.end_date)} day(s) remaining` : "Overdue"}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-pink-100 dark:border-pink-900/30">
              <div>
                <p className="text-[9px] font-bold uppercase tracking-widest text-foreground">Start</p>
                <p className="text-[11px] font-bold text-foreground dark:text-gray-200 mt-0.5">{fmtDate(active.start_date)}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-widest text-foreground">End</p>
                <p className="text-[11px] font-bold text-foreground dark:text-gray-200 mt-0.5">{fmtDate(active.end_date)}</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-widest text-foreground">Assigned By</p>
                <p className="text-[11px] font-bold text-foreground dark:text-gray-200 mt-0.5">{active.assigned_by_name || "—"}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Next Upcoming */}
      {!active && nextUpcoming && (
        <Card className="border border-amber-300 dark:border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/30 shadow-sm rounded-2xl overflow-hidden">
          <CardContent className="p-4 flex items-center gap-4">
            <div className="p-2.5 rounded-xl bg-amber-100 dark:bg-amber-500/20 border border-amber-200 dark:border-amber-500/40 shrink-0">
              <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="flex-1">
              <p className="text-[10px] font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400">Upcoming Trip</p>
              <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" /> {nextUpcoming.destination}
              </p>
              <p className="text-[11px] text-amber-700 dark:text-amber-300 font-bold mt-0.5">{fmtDate(nextUpcoming.start_date)} → {fmtDate(nextUpcoming.end_date)}</p>
            </div>
            {statusBadge(nextUpcoming.status)}
          </CardContent>
        </Card>
      )}

      
      
      {/* Main Content Card */}
      <Card className="border-none shadow-[0_20px_50px_rgba(0,0,0,0.04)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.2)] bg-card/80 backdrop-blur-md rounded-[24px] sm:rounded-[32px] overflow-hidden">
        
        {/* Filters Row */}
        <div className="p-4 sm:px-6 sm:pt-6 sm:pb-2 border-b-0 bg-white/50 dark:bg-slate-900/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative w-full sm:flex-1 sm:max-w-xs shrink-0">
              <Search className="w-3.5 h-3.5 text-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                placeholder="Search destination..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 h-9 text-xs border-gray-200 dark:border-slate-700 bg-gray-50/50 dark:bg-slate-900/50 focus-visible:ring-[#942392] uppercase font-bold tracking-wider rounded-xl"
              />
              {search && (
                <button 
                  onClick={() => setSearch('')} 
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto">
              <div className="flex items-center bg-white dark:bg-slate-900 rounded-full p-1 border border-slate-200 dark:border-slate-700 shadow-sm gap-0.5 w-[calc(50%-0.25rem)] sm:w-auto shrink-0">
                <button 
                  className={`flex-1 sm:flex-none h-7 px-3 sm:px-4 text-[10px] font-black tracking-widest rounded-full transition-all ${viewMode === 'month' ? 'bg-[#ffff00] text-[#942392] shadow-sm' : 'text-black dark:text-white hover:text-[#942392] dark:hover:text-[#942392]'}`}
                  onClick={() => setViewMode('month')}
                >
                  MONTH
                </button>
                <button 
                  className={`flex-1 sm:flex-none h-7 px-3 sm:px-4 text-[10px] font-black tracking-widest rounded-full transition-all ${viewMode === 'year' ? 'bg-[#ffff00] text-[#942392] shadow-sm' : 'text-black dark:text-white hover:text-[#942392] dark:hover:text-[#942392]'}`}
                  onClick={() => setViewMode('year')}
                >
                  YEAR
                </button>
              </div>
              
              {viewMode === "month" ? (
                <MonthPicker
                  monthYear={`${selectedYear}-${selectedMonth.padStart(2, '0')}`}
                  onSelectMonthYear={(val) => {
                    const [y, m] = val.split('-');
                    setSelectedYear(y);
                    if (m === 'all') {
                      setSelectedMonth('all');
                    } else {
                      setSelectedMonth(parseInt(m).toString());
                    }
                  }}
                  className="w-[calc(50%-0.25rem)] sm:w-auto sm:min-w-[140px] shrink-0"
                />
              ) : (
                <YearPopover year={selectedYear} onSelectYear={setSelectedYear} className="w-[calc(50%-0.25rem)] sm:w-auto sm:min-w-[140px] shrink-0" />
              )}
            </div>
          </div>
        </div>

        {/* Tabs & Export inside Card Header */}
        <div className="px-4 sm:px-6 pt-3 sm:pt-4 border-b border-gray-200 dark:border-slate-800 bg-white/50 dark:bg-slate-900/50 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-3 sm:gap-4">
          <div className="flex items-stretch gap-2 sm:gap-6 w-full sm:w-auto overflow-x-auto scrollbar-none sm:-mb-px relative z-10">
            {([
              { key: "Upcoming" as const, color: "text-amber-600 dark:text-[#ffff00]", border: "border-amber-500 dark:border-[#ffff00]", hoverText: "hover:text-amber-600 dark:hover:text-[#ffff00]", hoverBorder: "hover:border-amber-500 dark:hover:border-[#ffff00]", bgBadge: "bg-amber-500 dark:bg-[#ffff00]", hoverBadge: "group-hover:bg-amber-500 dark:group-hover:bg-[#ffff00]", activeBadgeText: "text-white dark:text-slate-950" },
              { key: "Active" as const, color: "text-[#e4007c]", border: "border-[#e4007c]", hoverText: "hover:text-[#e4007c]", hoverBorder: "hover:border-[#e4007c]", bgBadge: "bg-[#e4007c]", hoverBadge: "group-hover:bg-[#e4007c]", activeBadgeText: "text-white" },
              { key: "Completed" as const, color: "text-[#228b22]", border: "border-[#228b22]", hoverText: "hover:text-[#228b22]", hoverBorder: "hover:border-[#228b22]", bgBadge: "bg-[#228b22]", hoverBadge: "group-hover:bg-[#228b22]", activeBadgeText: "text-white" },
              { key: "Cancelled" as const, color: "text-[#ff0000]", border: "border-[#ff0000]", hoverText: "hover:text-[#ff0000]", hoverBorder: "hover:border-[#ff0000]", bgBadge: "bg-[#ff0000]", hoverBadge: "group-hover:bg-[#ff0000]", activeBadgeText: "text-white" }
            ]).map((item) => {
              const s = item.key;
              return (
                <button
                  key={s}
                  role="tab"
                  onClick={() => { setTab(s); setSearchParams({ tab: s.toLowerCase() }); }}
                  className={`group inline-flex items-center justify-center w-auto sm:w-[155px] flex-shrink-0 h-10 sm:h-11 pb-2.5 sm:pb-3 px-3 sm:px-2 text-xs sm:text-sm font-black uppercase tracking-widest transition-colors border-b-[3px] whitespace-nowrap ${
                    tab === s 
                      ? `${item.color} ${item.border}`
                      : `text-foreground border-transparent ${item.hoverText} ${item.hoverBorder}`
                  }`}
                >
                  {s}
                  {counts[s] > 0 && (
                    <span className={`ml-1.5 sm:ml-2 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      tab === s 
                        ? `${item.bgBadge} ${item.activeBadgeText}`
                        : `bg-muted-foreground/20 text-foreground transition-colors ${item.hoverBadge} group-hover:text-white`
                    }`}>
                      {counts[s]}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          
          <div className="pb-3 flex gap-2">
            <ExportDropdown onExportCSV={() => exportToCSV(filtered, `My_Outstations_${tab}`)} />
          </div>
        </div>

        <CardContent className="p-0">
          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex items-center justify-between gap-4 py-3 border-b border-border/40 last:border-0">
                  <div className="space-y-1.5">
                    <Skeleton className={`h-4 ${i % 2 === 0 ? 'w-44' : 'w-36'} rounded`} />
                    <Skeleton className="h-3 w-28 rounded" />
                  </div>
                  <Skeleton className="h-4 w-32 rounded hidden sm:block" />
                  <Skeleton className="h-6 w-20 rounded-full" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 gap-4 text-center">
              <div className="flex flex-col items-center gap-3">
                <div className="w-20 h-20 rounded-[32px] bg-muted/30 flex items-center justify-center border-2 border-dashed border-border/50 group hover:border-[#942392]/30 transition-colors">
                  <Plane className="h-10 w-10 text-foreground/30 group-hover:text-[#942392]/30 transition-colors" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
                    No {tab} Outstations
                  </p>
                  <p className="text-[10px] font-medium text-muted-foreground italic">
                    No assignments found for the selected criteria
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-slate-800">
              {filtered.map(a => (
                <div key={a.id} onClick={() => setViewFormAssignment(a)} className="p-4 hover:bg-gray-50 dark:hover:bg-slate-900/50 transition-colors cursor-pointer">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-bold text-foreground dark:text-gray-100 text-[13px] uppercase">
                          {a.project || a.purpose || a.meeting_title ? `${a.project || a.purpose || a.meeting_title} - ` : ""}{a.destination}
                        </span>
                        {a.client_company && <span className="text-[10px] font-bold text-foreground">&bull; {a.client_company}</span>}
                      </div>
                      <div className="flex flex-wrap gap-3 items-center">
                        <span className="text-[11px] text-foreground dark:text-foreground font-bold">{fmtDate(a.start_date)} &mdash; {fmtDate(a.end_date)}</span>
                        <span className="text-[11px] font-semibold text-pink-600 sm:ml-2">{diffDays(a.start_date, a.end_date)} day(s)</span>
                      </div>
                    </div>
                    <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
                      {statusBadge(a.status)}
                      <span className="text-[9px] font-bold uppercase tracking-wider text-foreground">by {a.assigned_by_name || "HR"}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>


      <Dialog open={!!viewFormAssignment} onOpenChange={() => setViewFormAssignment(null)}>
        <DialogContent className="max-w-lg w-[95vw] sm:w-full rounded-2xl p-0 overflow-hidden max-h-[90vh] flex flex-col">
          {viewFormAssignment && (
            <>
              {/* Header (Fixed) */}
              <div className="bg-[#942392] px-6 py-5 text-white shrink-0">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-xl bg-white/20 shrink-0">
                    <Plane className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/70 mb-1">Outstation Assignment</p>
                    <DialogTitle className="text-lg font-bold text-white leading-tight">
                      {viewFormAssignment.project || viewFormAssignment.purpose || "Outstation Trip"}
                    </DialogTitle>
                    <p className="text-[11px] text-white/80 mt-1">The outstation details below.</p>
                  </div>
                </div>
              </div>

              {/* Body (Scrollable) */}
              <div className="px-6 py-5 space-y-5 overflow-y-auto flex-1">
                {/* Trip Information */}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-black dark:text-white mb-3 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" /> Trip Information
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="col-span-2 bg-gray-50 dark:bg-slate-900/50 rounded-xl p-3 border border-gray-100 dark:border-slate-800">
                      <p className="text-[10px] text-black dark:text-white font-bold uppercase">Destination</p>
                      <p className="text-sm font-semibold text-foreground dark:text-gray-100 mt-0.5">{viewFormAssignment.destination}</p>
                    </div>
                    <div className="bg-gray-50 dark:bg-slate-900/50 rounded-xl p-3 border border-gray-100 dark:border-slate-800">
                      <p className="text-[10px] text-black dark:text-white font-bold uppercase">Event Name</p>
                      <p className="text-sm font-semibold text-foreground dark:text-gray-100 mt-0.5">{viewFormAssignment.project || "-"}</p>
                    </div>
                    <div className="bg-gray-50 dark:bg-slate-900/50 rounded-xl p-3 border border-gray-100 dark:border-slate-800">
                      <p className="text-[10px] text-black dark:text-white font-bold uppercase">Status</p>
                      <div className="mt-1">{statusBadge(viewFormAssignment.status)}</div>
                    </div>
                  </div>
                </div>

                {/* Duration */}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-black dark:text-white mb-3 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> Duration
                  </p>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="bg-gray-50 dark:bg-slate-900/50 rounded-xl p-3 border border-gray-100 dark:border-slate-800">
                      <p className="text-[10px] text-black dark:text-white font-bold uppercase">Start Date</p>
                      <p className="text-sm font-semibold text-foreground dark:text-gray-100 mt-0.5">{formatShortDate(viewFormAssignment.start_date)}</p>
                    </div>
                    <div className="bg-gray-50 dark:bg-slate-900/50 rounded-xl p-3 border border-gray-100 dark:border-slate-800">
                      <p className="text-[10px] text-black dark:text-white font-bold uppercase">End Date</p>
                      <p className="text-sm font-semibold text-foreground dark:text-gray-100 mt-0.5">{formatShortDate(viewFormAssignment.end_date)}</p>
                    </div>
                    <div className="bg-[#942392]/5 rounded-xl p-3 border border-[#942392]/20">
                      <p className="text-[10px] text-[#942392] font-bold uppercase">Total Days</p>
                      <p className="text-lg font-semibold text-[#942392] mt-0.5">
                        {viewFormAssignment.total_days || 0} {viewFormAssignment.total_days === 1 ? 'Day' : 'Days'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Employees Assigned */}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-black dark:text-white mb-3 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" /> Employees Assigned (1)
                  </p>
                  <div className="space-y-2">
                    <div className="flex items-center gap-3 bg-gray-50 dark:bg-slate-900/50 rounded-xl p-3 border border-gray-100 dark:border-slate-800">
                      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#942392]/20 to-pink-200 flex items-center justify-center text-[10px] font-semibold text-[#942392] shrink-0">
                        {(viewFormAssignment.full_name || "?").split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[12px] font-bold text-foreground dark:text-gray-100 truncate">{viewFormAssignment.full_name}</p>
                        <p className="text-[10px] text-foreground">{viewFormAssignment.user_id}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer (Fixed) */}
              <div className="px-6 pb-5 flex justify-end">
                <Button variant="outline" onClick={() => {
                      if (!viewFormAssignment) return;
                      printOutstationAssignmentDetail({
                        companyName: activeCompany?.name,
                        eventName:
                          viewFormAssignment.project ||
                          viewFormAssignment.meeting_title ||
                          viewFormAssignment.purpose ||
                          (viewFormAssignment.destination ? `Trip to ${viewFormAssignment.destination}` : "Outstation Trip"),
                        destination: viewFormAssignment.destination || "—",
                        status: viewFormAssignment.status || "Active",
                        startDate: viewFormAssignment.start_date,
                        endDate: viewFormAssignment.end_date,
                        totalDays:
                          viewFormAssignment.total_days ||
                          diffDays(viewFormAssignment.start_date, viewFormAssignment.end_date),
                        purpose: viewFormAssignment.purpose,
                        clientCompany: viewFormAssignment.client_company,
                        assignedByName: viewFormAssignment.assigned_by_name,
                        staff: [
                          {
                            full_name: viewFormAssignment.full_name || "—",
                            department: viewFormAssignment.department,
                            branch: viewFormAssignment.branch,
                            user_id: viewFormAssignment.user_id,
                            status: viewFormAssignment.status,
                          },
                        ],
                      });
                    }} className="rounded-xl font-black text-[11px] border-purple-200 text-purple-700 hover:bg-purple-50">
                    Export to PDF
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}




