import { useState, useEffect, useMemo, useRef } from "react";
import { useRole } from "@/contexts/RoleContext";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import { printOutstationAssignmentDetail } from "@/utils/outstationPrintTemplate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Plane, Download, Search, MapPin, ArrowLeft, FileText, Calendar, Users, Clock, CalendarDays, Activity, CheckCircle2, ChevronLeft, ChevronRight } from "lucide-react";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { YearPopover } from "@/components/shared/YearPopover";
import { TableScrollTopButton } from "@/components/shared/TableScrollTopButton";
import PageHeader from "@/components/layout/PageHeader";
import PageActions from "@/components/layout/PageActions";
import { API_BASE_URL } from "../../config/api";

const OUTSTATION_ROLES = ["hr_admin", "managing_director", "operation_manager", "finance_manager", "branch_leader", "head_of_department"];

function fmtDate(d: string) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-MY", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase();
}

function diffDays(s: string, e: string) {
  return Math.max(1, Math.ceil((new Date(e).getTime() - new Date(s).getTime()) / 86400000) + 1);
}

function statusBadge(status: string) {
  const baseClasses = "inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap";
  switch (status) {
    case "Active":    return <span className={`${baseClasses} bg-pink-50 dark:bg-pink-500/10 text-pink-700 dark:text-pink-300 border-pink-200 dark:border-pink-500/30`}>Active</span>;
    case "Upcoming":  return <span className={`${baseClasses} bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30`}>Upcoming</span>;
    case "Completed": return <span className={`${baseClasses} bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30`}>Completed</span>;
    case "Cancelled": return <span className={`${baseClasses} bg-gray-50 dark:bg-gray-500/10 text-foreground dark:text-gray-300 border-gray-200 dark:border-gray-500/30`}>Cancelled</span>;
    default:          return <span className={`${baseClasses} bg-gray-50 text-gray-700 border-gray-200`}>{status}</span>;
  }
}

type Assignment = {
  id: number;
  full_name: string;
  department?: string;
  branch?: string;
  destination: string;
  purpose?: string;
  project?: string;
  start_date: string;
  end_date: string;
  status: string;
  assigned_by_name?: string;
  assigned_at?: string;
};

type EventGroup = {
  eventName: string;
  destination: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  status: string;
  assignments: Assignment[];
};

const formatShortDate = (dString: string) => {
  if (!dString) return "-";
  const d = new Date(dString);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase();
};

const BRANCH_NAMES: Record<string, string> = {
  HQ: "Rayhar HQ",
  KMM: "Kemaman",
  TGG: "Kuala Terengganu",
  CNH: "Cheneh",
  KBG: "Kuala Berang",
  DGN: "Dungun",
  JTH: "Jertih",
  KBR: "Kota Bharu",
  RMP: "Rompin",
  MZM: "Muadzam Shah",
  SHA: "Shah Alam",
  BBB: "Bandar Baru Bangi",
  KUL: "Kuala Lumpur",
  IPH: "Ipoh",
  MJG: "Manjung",
  MLK: "Melaka",
  KKS: "Kuala Kangsar",
  TWU: "Tawau",
  SNS: "Seremban",
  AOR: "Alor Setar",
  BTM: "Bertam",
  BTP: "Batu Pahat",
  JB: "Johor Bharu",
  JHB: "Johor Bharu",
  SEP: "Sepang",
  KUA: "Kuantan",
};

function toProperCase(str: string): string {
  if (!str) return str;
  return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

export default function OutstationReports() {
  const { role, userBranch, userDepartment, userId, userName, scopeType, loading: roleLoading } = useRole();
  const { activeCompany } = useCompany();

  const effectiveScope = useMemo(() => {
    const norm = (role || "").toLowerCase().trim();
    if (norm === 'employee') return 'Own Data Only';
    const s = (scopeType || "").toLowerCase().trim();
    if (s.includes('own') || s.includes('self')) return 'Own Data Only';
    if (s.includes('branch')) return 'Branch Data Only';
    if (s.includes('group') || s.includes('parent')) return 'Parent Group Data';
    if (s.includes('company staff')) return 'Company Staff Data';
    if (norm.includes('hr_admin') || norm.includes('hr admin') || norm.includes('admin') || norm.includes('managing_director') || norm.includes('md')) {
      return 'Parent Group Data';
    }
    if (norm.includes('branch_leader') || norm.includes('branch leader') || norm.includes('branch_officer')) {
      return 'Branch Data Only';
    }
    if (norm.includes('operation_manager') || norm.includes('finance_manager') || norm.includes('head_of_department') || norm.includes('hod') || norm.includes('assure')) {
      return 'Company Staff Data';
    }
    return 'Own Data Only';
  }, [scopeType, role]);

  const isOwnDataOnly = effectiveScope === 'Own Data Only';
  const isBranchOnly = effectiveScope === 'Branch Data Only';
  const hasLoadedRef = useRef(false);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterSearch, setFilterSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("All");
  const [filterBranch, setFilterBranch] = useState("All");
  const [filterDept, setFilterDept] = useState("All");
  const [branchMap, setBranchMap] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch(`${API_BASE_URL}/api/branches`)
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.branches)) {
          const map: Record<string, any> = Object.create(null);
          data.branches.forEach((b: any) => {
            if (b.code && b.name) map[b.code] = b.name;
          });
          setBranchMap(map);
        }
      })
      .catch(() => {});
  }, []);

  const [viewType, setViewType] = useState<"month" | "year">("month");
  const [selectedMonthYear, setSelectedMonthYear] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear().toString());

  const [selectedEventName, setSelectedEventName] = useState<string | null>(null);
  const [viewFormEvent, setViewFormEvent] = useState<EventGroup | null>(null);

  useEffect(() => {
    if (viewType === "year") {
      setEntriesPerPage(100);
      setCurrentPage(1);
    } else {
      setEntriesPerPage(10);
      setCurrentPage(1);
    }
  }, [viewType]);

  useEffect(() => {
    if (roleLoading) return;
    if (!OUTSTATION_ROLES.includes(role)) return;
    const fetchData = async () => {
      if (!hasLoadedRef.current) setLoading(true);
      try {
        const params = new URLSearchParams({ 
          role, 
          branch: (isOwnDataOnly || isBranchOnly) ? (userBranch || "") : (userBranch || ""), 
          department: isOwnDataOnly ? (userDepartment || "") : (userDepartment || ""),
          scope_type: effectiveScope,
          user_id: isOwnDataOnly ? (userId || "") : "",
          requesterId: userId || ""
        });
        const res = await fetch(`${API_BASE_URL}/api/outstation?${params}`);
        const data = await res.json();
        if (data.success) setAssignments(data.assignments || []);
        hasLoadedRef.current = true;
      } catch { /* */ } finally { setLoading(false); }
    };
    void fetchData();
  }, [role, userBranch, userDepartment, roleLoading, effectiveScope, userId]);

  // Group into events
  const eventGroups = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    
    const groups: Record<string, any> = Object.create(null);
    assignments.forEach(a => {
      const eventName = (a.project && a.project !== '-') ? a.project : (a.purpose && a.purpose !== '-') ? a.purpose : 'General';
      if (!groups[eventName]) {
        groups[eventName] = {
          eventName,
          destination: a.destination,
          startDate: a.start_date,
          endDate: a.end_date,
          totalDays: 0,
          status: "Upcoming",
          assignments: []
        };
      }
      
      const g = groups[eventName];
      g.assignments.push(a);
      
      // Expand dates
      if (!g.startDate || a.start_date < g.startDate) g.startDate = a.start_date;
      if (!g.endDate || a.end_date > g.endDate) g.endDate = a.end_date;
      
      // Use destination from the latest assignment or most frequent
      if (a.destination) g.destination = a.destination;
    });

    return Object.values(groups).map(g => {
      const s = g.startDate?.slice(0, 10) || today;
      const e = g.endDate?.slice(0, 10) || today;
      g.totalDays = diffDays(s, e);
      
      if (today > e) g.status = "Completed";
      else if (today >= s && today <= e) g.status = "Active";
      else g.status = "Upcoming";

      return g;
    });
  }, [assignments]);

  const departments = useMemo(() => ["All", ...Array.from(new Set(assignments.map(a => a.department || "").filter(Boolean))).sort()], [assignments]);
  const branches = useMemo(() => ["All", ...Array.from(new Set(assignments.map(a => a.branch || "").filter(Boolean))).sort((a, b) => {
    if (a === "Rayhar HQ" || a === "HQ") return -1;
    if (b === "Rayhar HQ" || b === "HQ") return 1;
    return a.localeCompare(b);
  })], [assignments]);

  const filteredEvents = useMemo(() => {
    return eventGroups.filter(e => {
      if (filterStatus !== "All" && e.status !== filterStatus) return false;
      if (filterSearch) {
        const q = filterSearch.toLowerCase();
        if (!(e.eventName || "").toLowerCase().includes(q) && !(e.destination || "").toLowerCase().includes(q)) return false;
      }
      
      if (e.startDate) {
        const dateObj = new Date(e.startDate);
        if (viewType === "month" && selectedMonthYear) {
          const [y, m] = selectedMonthYear.split('-');
          if (m === 'all') {
            if (dateObj.getFullYear() !== parseInt(y)) return false;
          } else if (dateObj.getFullYear() !== parseInt(y) || (dateObj.getMonth() + 1) !== parseInt(m)) {
            return false;
          }
        } else if (viewType === "year" && selectedYear) {
          if (dateObj.getFullYear() !== parseInt(selectedYear)) {
            return false;
          }
        }
      }

      return true;
    });
  }, [eventGroups, filterStatus, filterSearch, viewType, selectedMonthYear, selectedYear]);

  const selectedEvent = useMemo(() => {
    return eventGroups.find(e => e.eventName === selectedEventName) || null;
  }, [eventGroups, selectedEventName]);

  const filteredAssignments = useMemo(() => {
    if (!selectedEvent) return [];
    return selectedEvent.assignments.filter(a => {
      if (filterBranch !== "All" && a.branch !== filterBranch) return false;
      if (filterDept !== "All" && a.department !== filterDept) return false;
      if (filterSearch) {
        const q = filterSearch.toLowerCase();
        return (a.full_name || "").toLowerCase().includes(q);
      }
      return true;
    });
  }, [selectedEvent, filterBranch, filterDept, filterSearch]);

  const [currentPage, setCurrentPage] = useState(1);
  const [entriesPerPage, setEntriesPerPage] = useState(10);
  const tableRef = useRef<HTMLTableElement>(null);

  useEffect(() => {
    setCurrentPage(1);
  }, [filterSearch, filterStatus, filterBranch, filterDept, selectedMonthYear, selectedYear, viewType, selectedEventName, entriesPerPage]);

  const totalItems = selectedEventName ? filteredAssignments.length : filteredEvents.length;
  const totalPages = Math.ceil(totalItems / entriesPerPage) || 1;
  const indexOfLastItem = currentPage * entriesPerPage;
  const indexOfFirstItem = indexOfLastItem - entriesPerPage;

  const pagedEvents = useMemo(() => {
    return filteredEvents.slice(indexOfFirstItem, indexOfLastItem);
  }, [filteredEvents, indexOfFirstItem, indexOfLastItem]);

  const pagedAssignments = useMemo(() => {
    return filteredAssignments.slice(indexOfFirstItem, indexOfLastItem);
  }, [filteredAssignments, indexOfFirstItem, indexOfLastItem]);

  const getOutstationReportFilename = () => {
    const LOWER_MONTH_NAMES = [
      "january", "february", "march", "april", "may", "june",
      "july", "august", "september", "october", "november", "december"
    ];

    if (viewType === "year") {
      return `outstation_report_${selectedYear}.csv`;
    }

    let monthName = "september";
    let year = selectedYear;
    if (selectedMonthYear) {
      const parts = selectedMonthYear.split("-");
      if (parts.length === 2) {
        year = parts[0];
        const mIdx = parseInt(parts[1], 10) - 1;
        if (mIdx >= 0 && mIdx < 12) {
          monthName = LOWER_MONTH_NAMES[mIdx];
        }
      }
    }
    return `outstation_report_${monthName}_${year}.csv`;
  };

  const exportCSV = () => {
    if (selectedEvent) {
      const headers = ["Employee","Department","Branch","Destination","Purpose","Project","Start Date","End Date","Days","Status","Assigned By"];
      const rows = filteredAssignments.map(a => [
        a.full_name, a.department || "", a.branch || "",
        a.destination, a.purpose || "", a.project || "",
        a.start_date?.slice(0,10), a.end_date?.slice(0,10),
        diffDays(a.start_date, a.end_date),
        a.status, a.assigned_by_name || ""
      ]);
      const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `outstation_report_${selectedEvent.eventName.toLowerCase().replace(/\s+/g, '_')}_${getOutstationReportFilename()}`;
      link.click();
      URL.revokeObjectURL(url);
    } else {
      const headers = ["Event Name","Destination","Start Date","End Date","Days","Status","Total Staff"];
      const rows = filteredEvents.map(e => [
        e.eventName, e.destination || "",
        e.startDate?.slice(0,10), e.endDate?.slice(0,10),
        e.totalDays, e.status, e.assignments.filter(a => a.status !== "Cancelled").length
      ]);
      const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = getOutstationReportFilename();
      link.click();
      URL.revokeObjectURL(url);
    }
  };

  if (roleLoading) return (
    <div className="space-y-6 py-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
      </div>
      <Skeleton className="h-[440px] w-full rounded-[24px]" />
    </div>
  );

  const totalEventsCount = eventGroups.length;
  const totalDaysCount = eventGroups.reduce((acc, e) => acc + e.totalDays, 0);
  const activeEventsCount = eventGroups.filter(e => e.status === "Active").length;
  const upcomingEventsCount = eventGroups.filter(e => e.status === "Upcoming").length;
  const completedEventsCount = eventGroups.filter(e => e.status === "Completed").length;

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-8">


      {/* Dynamic Header */}
      <div className="flex items-center gap-3 mb-2">
        {selectedEventName && (
          <Button variant="outline" size="sm" onClick={() => setSelectedEventName(null)} className="h-8 gap-2">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Events
          </Button>
        )}
      </div>

      {/* Global or Event KPIs */}
      {!loading && (
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {!selectedEventName ? (
            <>
              <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
                <CardContent className="p-6 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-purple-500/10 flex items-center justify-center shrink-0">
                    <FileText className="w-6 h-6 text-purple-600 dark:text-purple-400" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Total Events</p>
                    <h3 className="text-3xl font-bold mt-1 text-foreground dark:text-gray-100">{totalEventsCount}</h3>
                  </div>
                </CardContent>
              </Card>

              <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
                <CardContent className="p-6 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-pink-500/10 flex items-center justify-center shrink-0">
                    <CalendarDays className="w-6 h-6 text-pink-500" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Total Days</p>
                    <h3 className="text-3xl font-bold mt-1 text-pink-600">{totalDaysCount}</h3>
                  </div>
                </CardContent>
              </Card>

              <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
                <CardContent className="p-6 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-rose-500/10 flex items-center justify-center shrink-0">
                    <Activity className="w-6 h-6 text-rose-500" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Active Now</p>
                    <h3 className="text-3xl font-bold mt-1 text-rose-600">{activeEventsCount}</h3>
                  </div>
                </CardContent>
              </Card>

              <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
                <CardContent className="p-6 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-amber-500/10 flex items-center justify-center shrink-0">
                    <Calendar className="w-6 h-6 text-amber-500" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Upcoming Events</p>
                    <h3 className="text-3xl font-bold mt-1 text-amber-500">{upcomingEventsCount}</h3>
                  </div>
                </CardContent>
              </Card>

              <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
                <CardContent className="p-6 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-blue-500/10 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-6 h-6 text-blue-500" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Completed Events</p>
                    <h3 className="text-3xl font-bold mt-1 text-blue-600">{completedEventsCount}</h3>
                  </div>
                </CardContent>
              </Card>
            </>
          ) : (
            <>
              <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
                <CardContent className="p-6 flex flex-col justify-between h-full">
                  <p className="text-sm font-medium text-foreground">Event Name</p>
                  <p className="text-xl font-bold text-foreground dark:text-gray-100 mt-2 break-words leading-tight" title={selectedEvent!.eventName}>{selectedEvent!.eventName}</p>
                </CardContent>
              </Card>
              <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
                <CardContent className="p-6 flex flex-col justify-between h-full">
                  <p className="text-sm font-medium text-foreground">Total Staff</p>
                  <p className="text-3xl font-bold text-foreground dark:text-gray-100 mt-2">{selectedEvent!.assignments.filter(a => a.status !== "Cancelled").length}</p>
                </CardContent>
              </Card>
              <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
                <CardContent className="p-6 flex flex-col justify-between h-full">
                  <p className="text-sm font-medium text-foreground">Total Days</p>
                  <p className="text-3xl font-bold text-pink-600 mt-2">{selectedEvent!.totalDays}</p>
                </CardContent>
              </Card>
              <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
                <CardContent className="p-6 flex flex-col justify-between h-full">
                  <p className="text-sm font-medium text-foreground">Status</p>
                  <div className="mt-2">{statusBadge(selectedEvent!.status)}</div>
                </CardContent>
              </Card>
              <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
                <CardContent className="p-6 flex flex-col justify-between h-full">
                  <p className="text-sm font-medium text-foreground">Destination</p>
                  <p className="text-xl font-bold text-foreground dark:text-gray-300 mt-2 break-words leading-tight" title={selectedEvent!.destination}>{selectedEvent!.destination}</p>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {/* Main Table Content */}
      <Card className="no-card-anim border border-gray-200 dark:border-slate-800 shadow-sm overflow-hidden mt-4 rounded-xl">
        <CardHeader className="pb-0 bg-card space-y-0 pt-4 px-4 sm:px-6">
          {/* Title row — always has Export CSV on the right */}
          <div className="flex items-center justify-between mb-3">
            <CardTitle className="uppercase tracking-wide flex items-center gap-2">
              <Plane className="w-4 h-4 text-[#942392]" />
              {selectedEventName ? `Event Details: ${selectedEventName}` : "Events Overview"}
              <Badge className="bg-[#942392]/10 text-[#942392] border border-[#942392]/20 text-[10px] font-black">
                {selectedEventName ? filteredAssignments.length : filteredEvents.length}
              </Badge>
            </CardTitle>
            <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5 shrink-0" onClick={exportCSV}>
              <Download className="w-3.5 h-3.5" /> Export CSV
            </Button>
          </div>

          {/* Filter row */}
          <div className="flex flex-wrap items-end justify-between w-full gap-2 border-b border-border/60 dark:border-slate-700">

            {/* LEFT: Month/Year tabs — only in Events Overview (not in Event Details) */}
            {!selectedEventName ? (
              <div className="flex items-center gap-6 w-full sm:w-auto shrink-0">
                <button
                  onClick={() => setViewType("month")}
                  className={`text-sm font-bold pb-2.5 translate-y-[1px] relative z-10 transition-colors border-b-2 ${
                    viewType === "month"
                      ? "text-[#942392] border-[#942392]"
                      : "text-foreground/70 hover:text-[#ffff00] border-transparent hover:border-[#ffff00]"
                  }`}
                >
                  Month
                </button>
                <button
                  onClick={() => setViewType("year")}
                  className={`text-sm font-bold pb-2.5 translate-y-[1px] relative z-10 transition-colors border-b-2 ${
                    viewType === "year"
                      ? "text-[#942392] border-[#942392]"
                      : "text-foreground/70 hover:text-[#ffff00] border-transparent hover:border-[#ffff00]"
                  }`}
                >
                  Year
                </button>
              </div>
            ) : (
              <div className="hidden sm:block" /> /* spacer so flex-row layout is consistent */
            )}

            {/* RIGHT: Filters */}
            <div className="flex items-center gap-2 flex-wrap pb-2.5 w-full sm:w-auto sm:ml-auto">

              {/* Events Overview filters: Search → Calendar → Status */}
              {!selectedEventName ? (
                <>
                  <div className="relative w-full sm:w-44 shrink-0">
                    <Search className="w-3.5 h-3.5 text-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input placeholder="Search event..." value={filterSearch} onChange={e => setFilterSearch(e.target.value)} className="pl-8 h-8 text-xs w-full bg-gray-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-foreground dark:text-slate-100" />
                  </div>
                  {viewType === "month" ? (
                    <MonthPicker
                      monthYear={selectedMonthYear}
                      onSelectMonthYear={setSelectedMonthYear}
                      className="w-[calc(50%-0.25rem)] sm:w-auto shrink-0"
                    />
                  ) : (
                    <YearPopover
                      year={selectedYear}
                      onSelectYear={setSelectedYear}
                      className="w-[calc(50%-0.25rem)] sm:w-auto shrink-0"
                    />
                  )}
                  <Select value={filterStatus} onValueChange={setFilterStatus}>
                    <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[130px] shrink-0 h-8 text-xs bg-gray-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-foreground dark:text-slate-100">
                      <SelectValue placeholder="Status">{filterStatus === "All" ? "All Status" : filterStatus}</SelectValue>
                    </SelectTrigger>
                    <SelectContent className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-foreground dark:text-slate-100">
                      {["All","Active","Upcoming","Completed","Cancelled"].map(s => <SelectItem key={s} value={s}>{s === "All" ? "All Status" : s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </>
              ) : (
                /* Event Details filters: Search → Branch → Dept */
                <>
                  <div className="relative w-full sm:w-44 shrink-0">
                    <Search className="w-3.5 h-3.5 text-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input placeholder="Search employee..." value={filterSearch} onChange={e => setFilterSearch(e.target.value)} className="pl-8 h-8 text-xs w-full bg-gray-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-foreground dark:text-slate-100" />
                  </div>
                  {!["head_of_department", "branch_leader"].includes(role) && (
                    <>
                  <Select value={filterBranch} onValueChange={setFilterBranch}>
                    <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[180px] shrink-0 h-8 text-xs bg-gray-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-foreground dark:text-slate-100">
                      <SelectValue placeholder="Branch">
                        {filterBranch === "All"
                          ? "All Branches"
                          : (branchMap[filterBranch] || BRANCH_NAMES[filterBranch])
                          ? `${filterBranch} - ${toProperCase(branchMap[filterBranch] || BRANCH_NAMES[filterBranch])}`
                          : filterBranch}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-foreground dark:text-slate-100">
                      {branches.map(b => (
                        <SelectItem key={b} value={b}>
                          {b === "All"
                            ? "All Branches"
                            : (branchMap[b] || BRANCH_NAMES[b])
                            ? `${b} - ${toProperCase(branchMap[b] || BRANCH_NAMES[b])}`
                            : b}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={filterDept} onValueChange={setFilterDept}>
                    <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[165px] shrink-0 h-8 text-xs bg-gray-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-foreground dark:text-slate-100">
                      <SelectValue placeholder="Department">{filterDept === "All" ? "All Departments" : toProperCase(filterDept)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-foreground dark:text-slate-100">
                      {departments.map(d => (
                        <SelectItem key={d} value={d}>
                          {d === "All" ? "All Departments" : toProperCase(d)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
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
          ) : (!selectedEventName && filteredEvents.length === 0) || (selectedEventName && filteredAssignments.length === 0) ? (
            <div className="h-48 flex flex-col items-center justify-center gap-2 text-muted-foreground">
              <Plane className="w-10 h-10 opacity-30" />
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">No records found</p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[380px] overflow-y-auto custom-scrollbar">
              <table ref={tableRef} className="w-full text-[12px]">
                <thead className="sticky top-0 z-10 bg-card">
                  <tr className="border-b border-gray-100 dark:border-slate-800 bg-card">
                    {selectedEventName ? (
                      ["Employee","Department","Branch","Destination","Start","End","Days","Status","Assigned By"].map(h => (
                        <th key={h} className="px-4 py-3 text-left text-[10px] font-black text-foreground dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">{h}</th>
                      ))
                    ) : (
                      ["Event Name","Destination","Start Date","End Date","Days","Status","Participants","Actions"].map(h => (
                        <th key={h} className="px-4 py-3 text-left text-[10px] font-black text-foreground dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">{h}</th>
                      ))
                    )}
                  </tr>
                </thead>
                <tbody>
                  {!selectedEventName ? (
                    pagedEvents.map((e, i) => (
                      <tr
                        key={e.eventName}
                        onClick={() => setSelectedEventName(e.eventName)}
                        className="border-b border-gray-50 dark:border-slate-800 hover:bg-pink-50/30 dark:hover:bg-slate-800/50 transition-colors cursor-pointer group"
                      >
                        <td className="px-4 py-3 font-semibold text-foreground dark:text-gray-100 max-w-[220px] truncate text-sm">{e.eventName}</td>
                        <td className="px-4 py-3 text-sm">
                          <div className="flex items-center gap-1 font-semibold text-foreground dark:text-gray-100">
                            <MapPin className="w-3 h-3 text-pink-400 shrink-0" />{e.destination}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-foreground dark:text-gray-100 font-medium whitespace-nowrap text-sm">{fmtDate(e.startDate)}</td>
                        <td className="px-4 py-3 text-foreground dark:text-gray-100 font-medium whitespace-nowrap text-sm">{fmtDate(e.endDate)}</td>
                        <td className="px-4 py-3 text-center font-semibold text-pink-600 text-sm">{e.totalDays}</td>
                        <td className="px-4 py-3 text-sm">{statusBadge(e.status)}</td>
                        <td className="px-4 py-3 text-sm">
                          <Badge variant="outline" className="text-foreground dark:text-slate-300 font-semibold">{e.assignments.filter(a => a.status !== "Cancelled").length} Staff</Badge>
                        </td>
                        <td className="px-4 py-3 text-sm" onClick={(ev) => ev.stopPropagation()}>
                          <Button
                            size="sm"
                            variant="outline"
                            className="inline-flex items-center justify-center px-3 py-1 h-6 text-[10px] tracking-wider font-semibold uppercase rounded-full border-[1.5px] whitespace-nowrap gap-1.5 border-[#942392]/30 text-[#942392] hover:bg-[#942392]/5 shadow-none"
                            onClick={() => setViewFormEvent(e)}
                          >
                            <FileText className="w-3 h-3" /> View Form
                          </Button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    pagedAssignments.map((a: any, i: any) => (
                      <tr key={a.id} className="border-b border-gray-50 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                        <td className="px-4 py-3 text-sm">
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-full bg-gradient-to-br from-pink-200 to-pink-400 flex items-center justify-center text-[9px] font-bold text-pink-800 shrink-0">
                              {(a.full_name || "?").split(" ").map((n: string) => n[0]).join("").slice(0,2).toUpperCase()}
                            </div>
                            <span className="font-semibold text-foreground dark:text-gray-100">{a.full_name}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-foreground dark:text-gray-100 font-medium text-sm">{a.department || "—"}</td>
                        <td className="px-4 py-3 text-foreground dark:text-gray-100 font-medium text-sm">{a.branch || "—"}</td>
                        <td className="px-4 py-3 text-foreground dark:text-gray-100 font-medium text-sm">{a.destination}</td>
                        <td className="px-4 py-3 text-foreground dark:text-gray-100 font-medium whitespace-nowrap text-sm">{fmtDate(a.start_date)}</td>
                        <td className="px-4 py-3 text-foreground dark:text-gray-100 font-medium whitespace-nowrap text-sm">{fmtDate(a.end_date)}</td>
                        <td className="px-4 py-3 text-center font-semibold text-pink-600 text-sm">{diffDays(a.start_date, a.end_date)}</td>
                        <td className="px-4 py-3 text-sm">{statusBadge(a.status)}</td>
                        <td className="px-4 py-3 text-foreground dark:text-gray-100 font-medium text-sm">{a.assigned_by_name || "—"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination Controls — only appear when total items > 5 */}
          {!loading && totalItems > 5 && (
            <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-gray-100 dark:border-slate-800 gap-4 bg-slate-50/50 dark:bg-slate-900/50">
              <div className="flex items-center gap-4 text-[10px] font-bold text-foreground uppercase tracking-widest">
                <span>
                  TOTAL SHOWING {indexOfFirstItem + 1} TO {Math.min(indexOfLastItem, totalItems)} OF {totalItems} ENTRIES
                </span>
                <div className="flex items-center gap-2">
                  <span>Show</span>
                  <Select 
                    value={entriesPerPage.toString()} 
                    onValueChange={(val) => { setEntriesPerPage(Number(val)); setCurrentPage(1); }}
                  >
                    <SelectTrigger className="h-7 text-[10px] font-bold rounded border-gray-200 dark:border-slate-700 w-[60px]">
                      <SelectValue placeholder={entriesPerPage.toString()}>{entriesPerPage}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {(viewType === "year" ? [100, 300, 500] : [10, 25, 50, 100]).map(opt => (
                        <SelectItem key={opt} value={String(opt)}>{opt}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              
              <div className="flex items-center gap-1">
                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  disabled={currentPage === 1}
                  className="h-7 px-2 text-[10px] font-bold rounded"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </Button>
                <div className="flex items-center gap-1 overflow-x-auto max-w-[150px] sm:max-w-none scrollbar-hide">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => (
                    <Button
                      key={pageNum}
                      variant={currentPage === pageNum ? "default" : "outline"}
                      size="sm"
                      onClick={() => setCurrentPage(pageNum)}
                      className={`h-7 w-7 p-0 text-[10px] font-bold rounded ${currentPage === pageNum ? 'bg-pink-500 text-white border-pink-500 hover:bg-pink-600' : 'text-foreground'}`}
                    >
                      {pageNum}
                    </Button>
                  ))}
                </div>
                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="h-7 px-2 text-[10px] font-bold rounded"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* View Form Dialog */}
      <Dialog open={!!viewFormEvent} onOpenChange={() => setViewFormEvent(null)}>
        <DialogContent className="max-w-lg w-[95vw] sm:w-full rounded-2xl p-0 overflow-hidden max-h-[90vh] flex flex-col">
          {viewFormEvent && (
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
                      {viewFormEvent.eventName}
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
                      <p className="text-sm font-semibold text-foreground dark:text-gray-100 mt-0.5 break-words">{viewFormEvent.destination}</p>
                    </div>
                    <div className="bg-gray-50 dark:bg-slate-900/50 rounded-xl p-3 border border-gray-100 dark:border-slate-800">
                      <p className="text-[10px] text-black dark:text-white font-bold uppercase">Event Name</p>
                      <p className="text-sm font-semibold text-foreground dark:text-gray-100 mt-0.5">{viewFormEvent.eventName}</p>
                    </div>
                    <div className="bg-gray-50 dark:bg-slate-900/50 rounded-xl p-3 border border-gray-100 dark:border-slate-800">
                      <p className="text-[10px] text-black dark:text-white font-bold uppercase">Status</p>
                      <div className="mt-1">{statusBadge(viewFormEvent.status)}</div>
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
                      <p className="text-sm font-semibold text-foreground dark:text-gray-100 mt-0.5">{fmtDate(viewFormEvent.startDate)}</p>
                    </div>
                    <div className="bg-gray-50 dark:bg-slate-900/50 rounded-xl p-3 border border-gray-100 dark:border-slate-800">
                      <p className="text-[10px] text-black dark:text-white font-bold uppercase">End Date</p>
                      <p className="text-sm font-semibold text-foreground dark:text-gray-100 mt-0.5">{fmtDate(viewFormEvent.endDate)}</p>
                    </div>
                    <div className="bg-[#942392]/5 rounded-xl p-3 border border-[#942392]/20">
                      <p className="text-[10px] text-[#942392] font-bold uppercase">Total Days</p>
                      <p className="text-lg font-semibold text-[#942392] mt-0.5">{viewFormEvent.totalDays} {viewFormEvent.totalDays === 1 ? 'Day' : 'Days'}</p>
                    </div>
                  </div>
                </div>

                {/* Employees Assigned */}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-black dark:text-white mb-3 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" /> Employees Assigned ({viewFormEvent.assignments.length})
                  </p>
                  <div className="space-y-2">
                    {viewFormEvent.assignments.map((a, idx) => (
                      <div key={idx} className="flex items-center gap-3 bg-gray-50 dark:bg-slate-900/50 rounded-xl p-3 border border-gray-100 dark:border-slate-800">
                        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#942392]/20 to-pink-200 flex items-center justify-center text-[10px] font-semibold text-[#942392] shrink-0">
                          {(a.full_name || "?").split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[12px] font-bold text-foreground dark:text-gray-100 truncate">{a.full_name}</p>
                          <p className="text-[10px] text-foreground">{a.department || "—"} · {a.branch || "—"}</p>
                        </div>
                        {statusBadge(a.status)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Footer (Fixed) */}
              <div className="px-6 pb-5 flex justify-end gap-2">
                <Button variant="outline" onClick={() => {
                      if (!viewFormEvent) return;
                      const first = viewFormEvent.assignments[0];
                      printOutstationAssignmentDetail({
                        companyName: activeCompany?.name,
                        eventName: viewFormEvent.eventName,
                        destination: viewFormEvent.destination,
                        status: viewFormEvent.status,
                        startDate: viewFormEvent.startDate,
                        endDate: viewFormEvent.endDate,
                        totalDays: viewFormEvent.totalDays,
                        purpose: first?.purpose,
                        assignedByName: first?.assigned_by_name,
                        staff: viewFormEvent.assignments.map((a) => ({
                          full_name: a.full_name,
                          department: a.department,
                          branch: a.branch,
                          status: a.status,
                        })),
                      });
                    }} className="rounded-xl font-black text-[11px] border-purple-200 text-purple-700 hover:bg-purple-50">
                    Export to PDF
                </Button>
                <Button variant="outline" onClick={() => setViewFormEvent(null)} className="rounded-xl font-black text-[11px]">
                  Close
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <TableScrollTopButton entriesPerPage={entriesPerPage} tableRef={tableRef} />
    </div>
  );
}



