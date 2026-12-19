import React, { useState, useEffect, useMemo, useRef } from "react";
import { useRole } from "@/contexts/RoleContext";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { API_BASE_URL } from "@/config/api";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { TableScrollTopButton } from "@/components/shared/TableScrollTopButton";
import { formatLeaveDays, formatLeaveBalance } from "@/utils/leaveFormat";
import { 
  ArrowLeft, 
  Search, 
  Users, 
  CalendarCheck, 
  Clock, 
  Scale, 
  FileText, 
  Download, 
  Printer, 
  RotateCcw,
  User,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
  XCircle,
  HelpCircle,
  ArrowUpDown,
  X
} from "lucide-react";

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

// Convert any string to Proper Case (title case), e.g. "SEPANG" -> "Sepang"
function toProperCase(str: string): string {
  if (!str) return str;
  return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

interface EmployeeBalance {
  user_id: string;
  name: string;
  branch: string;
  department: string;
  position: string;
  annual: { entitlement: number; taken: number; pending: number; remaining: number };
  medical: { entitlement: number; taken: number; pending: number; remaining: number };
  unpaid: { entitlement: number; taken: number; pending: number; remaining: number };
  replacement: { entitlement: number; taken: number; pending: number; remaining: number };
  totalEntitlement: number;
  totalTaken: number;
  totalBalance: number;
  status: 'AVAILABLE' | 'LOW BALANCE' | 'FULLY USED' | 'NO ENTITLEMENT';
}

interface SummaryData {
  totalEmployees: number;
  totalEntitlement: number;
  totalTaken: number;
  totalBalance: number;
}

export function WorkforceLeaveBalancePanel({ onCancel }: { onCancel: () => void }) {
  const { role, userBranch, userDepartment } = useRole();
  const [employees, setEmployees] = useState<EmployeeBalance[]>([]);
  const [summary, setSummary] = useState<SummaryData>({
    totalEmployees: 0,
    totalEntitlement: 0,
    totalTaken: 0,
    totalBalance: 0,
  });
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState("");
  const [empSearchOpen, setEmpSearchOpen] = useState(false);
  const [empSearchText, setEmpSearchText] = useState("");
  const [checkedEmployees, setCheckedEmployees] = useState<string[]>([]);

  const [selectedBranch, setSelectedBranch] = useState("All");
  const [selectedDepartment, setSelectedDepartment] = useState("All");
  const [branchMap, setBranchMap] = useState<Record<string, string>>(BRANCH_NAMES);

  useEffect(() => {
    fetch(`${API_BASE_URL}/api/branches`)
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) {
          const map = { ...BRANCH_NAMES };
          data.forEach((b: any) => {
            if (b.code && b.name) {
              map[b.code] = b.name;
            }
          });
          setBranchMap(map);
        }
      })
      .catch((err) => console.error("Error fetching branches:", err));
  }, []);
  
  const currentYearStr = new Date().getFullYear().toString();
  const [selectedMonthYear, setSelectedMonthYear] = useState(`${currentYearStr}-all`);
  
  const [selectedLeaveType, setSelectedLeaveType] = useState("All");
  const [sortBy, setSortBy] = useState<"name_asc" | "balance_asc" | "balance_desc">("name_asc");

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [entriesPerPage, setEntriesPerPage] = useState(10);
  const tableRef = useRef<HTMLTableElement>(null);

  // Modal detail
  const [selectedEmpDetail, setSelectedEmpDetail] = useState<EmployeeBalance | null>(null);

  const rawRole = (role || "").toLowerCase();
  const isAllAccessRole = [
    "hr admin", "hr_admin", "hr", "admin",
    "managing director", "managing_director", "md",
    "operation manager", "operation_manager",
    "finance manager", "finance_manager"
  ].some(r => rawRole.includes(r));

  const fetchLeaveBalances = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const isFilteredBranch = isAllAccessRole ? selectedBranch : (userBranch || selectedBranch);
      const isFilteredDept = isAllAccessRole ? selectedDepartment : (userDepartment || selectedDepartment);

      const params = new URLSearchParams({
        role: role || "",
        branch: isFilteredBranch || "All",
        department: isFilteredDept || "All",
        monthYear: selectedMonthYear,
        search: search
      });

      const res = await fetch(`${API_BASE_URL}/api/reports/workforce-leave-balance?${params.toString()}`);
      const data = await res.json();

      if (data.success) {
        setSummary(data.summary || { totalEmployees: 0, totalEntitlement: 0, totalTaken: 0, totalBalance: 0 });
        setEmployees(data.employees || []);
      }
    } catch (err) {
      console.error("Error fetching workforce leave balance:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaveBalances(employees.length > 0);

    // SSE Real-time Updates (silent refresh so the table never flashes white)
    const es = new EventSource(`${API_BASE_URL}/api/workforce-insights/live-feed`);
    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        if (data && data.type !== 'ping') {
          fetchLeaveBalances(true);
        }
      } catch (err) {}
    };

    const handleBroadcast = () => fetchLeaveBalances(true);
    window.addEventListener("entitlementHistoryUpdated", handleBroadcast);
    window.addEventListener("rayhar_leave_refresh", handleBroadcast);

    return () => {
      es.close();
      window.removeEventListener("entitlementHistoryUpdated", handleBroadcast);
      window.removeEventListener("rayhar_leave_refresh", handleBroadcast);
    };
  }, [role, selectedBranch, selectedDepartment, selectedMonthYear, search]);

  // Reset page to 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, checkedEmployees, selectedBranch, selectedDepartment, selectedMonthYear, selectedLeaveType, sortBy]);

  // Unique options for filters
  const uniqueBranches = useMemo(() => {
    const set = new Set(employees.map(e => e.branch).filter(b => b && b !== '—'));
    return Array.from(set).sort();
  }, [employees]);

  const uniqueDepartments = useMemo(() => {
    const set = new Set(employees.map(e => e.department).filter(d => d && d !== '—'));
    return Array.from(set).sort();
  }, [employees]);

  // Client-side filtering & sorting
  const processedEmployees = useMemo(() => {
    let result = [...employees];

    // Checked Employees or Search Input Filter
    if (checkedEmployees.length > 0) {
      result = result.filter(e => checkedEmployees.includes(e.user_id));
    } else if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(e =>
        e.name.toLowerCase().includes(q) ||
        e.user_id.toLowerCase().includes(q)
      );
    }

    if (selectedLeaveType !== "All") {
      result = result.filter(e => {
        if (selectedLeaveType === "Annual Leave") return e.annual.entitlement > 0;
        if (selectedLeaveType === "Sick Leave") return e.medical.entitlement > 0;
        if (selectedLeaveType === "Unpaid Leave") return e.unpaid.taken > 0;
        if (selectedLeaveType === "Replacement Leave") return e.replacement.entitlement > 0;
        return true;
      });
    }

    if (sortBy === "balance_asc") {
      result.sort((a, b) => a.totalBalance - b.totalBalance);
    } else if (sortBy === "balance_desc") {
      result.sort((a, b) => b.totalBalance - a.totalBalance);
    } else {
      result.sort((a, b) => a.name.localeCompare(b.name));
    }

    return result;
  }, [employees, checkedEmployees, search, selectedLeaveType, sortBy]);

  // Pagination Calculations
  const totalPages = Math.max(1, Math.ceil(processedEmployees.length / entriesPerPage));
  const indexOfFirstItem = (currentPage - 1) * entriesPerPage;
  const indexOfLastItem = currentPage * entriesPerPage;
  const paginatedEmployees = useMemo(() => {
    return processedEmployees.slice(indexOfFirstItem, indexOfLastItem);
  }, [processedEmployees, indexOfFirstItem, indexOfLastItem]);

  const resetFilters = () => {
    setSearch("");
    setEmpSearchText("");
    setCheckedEmployees([]);
    setSelectedBranch("All");
    setSelectedDepartment("All");
    setSelectedMonthYear(`${currentYearStr}-all`);
    setSelectedLeaveType("All");
    setSortBy("name_asc");
    setCurrentPage(1);
    setEntriesPerPage(10);
  };

  // Export CSV Handler (with UTF-8 BOM to prevent character corruption in Excel)
  const exportCSV = (filename: string) => {
    const headers = [
      "Employee ID", 
      "Employee Name", 
      "Branch", 
      "Department", 
      "Position", 
      "Annual Remaining", 
      "Annual Entitlement", 
      "Sick Leave Remaining", 
      "Sick Leave Entitlement", 
      "Unpaid Days Taken", 
      "Replacement Remaining", 
      "Replacement Earned", 
      "Total Remaining Balance", 
      "Status"
    ];
    
    const rows = processedEmployees.map(e => [
      `"${e.user_id}"`,
      `"${e.name.replace(/"/g, '""')}"`,
      `"${(e.branch || '—').replace(/"/g, '""')}"`,
      `"${(e.department || '—').replace(/"/g, '""')}"`,
      `"${(e.position || '—').replace(/"/g, '""')}"`,
      formatLeaveDays(e.annual.remaining),
      formatLeaveDays(e.annual.entitlement),
      formatLeaveDays(e.medical.remaining),
      formatLeaveDays(e.medical.entitlement),
      formatLeaveDays(e.unpaid.taken),
      formatLeaveDays(e.replacement.remaining),
      formatLeaveDays(e.replacement.entitlement),
      formatLeaveDays(e.totalBalance),
      `"${e.status}"`
    ]);

    const csvContent = [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    link.click();
    URL.revokeObjectURL(url);
  };

  // Export Excel Handler (Formatted HTML Table with gridlines and purple header styling)
  const exportExcel = (filename: string) => {
    const htmlTable = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
        <head>
          <meta http-equiv="content-type" content="text/html; charset=UTF-8"/>
          <!--[if gte mso 9]>
          <xml>
            <x:ExcelWorkbook>
              <x:ExcelWorksheets>
                <x:ExcelWorksheet>
                  <x:Name>Workforce Leave Balance</x:Name>
                  <x:WorksheetOptions>
                    <x:DisplayGridlines/>
                  </x:WorksheetOptions>
                </x:ExcelWorksheet>
              </x:ExcelWorksheets>
            </x:ExcelWorkbook>
          </xml>
          <![endif]-->
          <style>
            table { border-collapse: collapse; width: 100%; font-family: Arial, sans-serif; font-size: 11px; }
            th { background-color: #942392; color: #FFFFFF; font-weight: bold; text-transform: uppercase; padding: 8px; border: 1px solid #7E1B7C; text-align: center; }
            td { padding: 6px 8px; border: 1px solid #E2E8F0; text-align: left; vertical-align: middle; }
            .text-center { text-align: center; }
            .font-bold { font-weight: bold; }
            .status-available { background-color: #D1FAE5; color: #065F46; font-weight: bold; text-align: center; }
            .status-low { background-color: #FEF3C7; color: #92400E; font-weight: bold; text-align: center; }
            .status-used { background-color: #FEE2E2; color: #991B1B; font-weight: bold; text-align: center; }
            .status-none { background-color: #F1F5F9; color: #475569; font-weight: bold; text-align: center; }
          </style>
        </head>
        <body>
          <h2 style="font-family: Arial, sans-serif; color: #942392;">Workforce Leave Balance Report (${selectedMonthYear})</h2>
          <table>
            <thead>
              <tr>
                <th>Employee ID</th>
                <th>Employee Name</th>
                <th>Branch</th>
                <th>Department</th>
                <th>Position</th>
                <th>Annual Leave</th>
                <th>Sick Leave</th>
                <th>Unpaid Leave</th>
                <th>Replacement Leave</th>
                <th>Total Balance</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${processedEmployees.map(e => {
                let statusClass = "status-available";
                if (e.status === "LOW BALANCE") statusClass = "status-low";
                else if (e.status === "FULLY USED") statusClass = "status-used";
                else if (e.status === "NO ENTITLEMENT") statusClass = "status-none";

                return `
                  <tr>
                    <td class="font-bold">${e.user_id}</td>
                    <td class="font-bold">${e.name}</td>
                    <td>${e.branch}</td>
                    <td>${e.department}</td>
                    <td>${e.position}</td>
                    <td class="text-center">${formatLeaveDays(e.annual.remaining)} / ${formatLeaveDays(e.annual.entitlement)}d</td>
                    <td class="text-center">${formatLeaveDays(e.medical.remaining)} / ${formatLeaveDays(e.medical.entitlement)}d</td>
                    <td class="text-center">${formatLeaveDays(e.unpaid.taken)} Days taken</td>
                    <td class="text-center">${formatLeaveDays(e.replacement.remaining)} / ${formatLeaveDays(e.replacement.entitlement)}d</td>
                    <td class="text-center font-bold" style="color: #942392;">${formatLeaveBalance(e.totalBalance)}</td>
                    <td class="${statusClass}">${e.status}</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </body>
      </html>
    `;

    const blob = new Blob(["\uFEFF" + htmlTable], { type: "application/vnd.ms-excel;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    link.click();
    URL.revokeObjectURL(url);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'AVAILABLE':
        return <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[10px] font-black tracking-wider uppercase hover:bg-emerald-600 hover:text-white transition-colors"><ShieldCheck className="w-3 h-3 mr-1" />AVAILABLE</Badge>;
      case 'LOW BALANCE':
        return <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 text-[10px] font-black tracking-wider uppercase hover:bg-amber-600 hover:text-white transition-colors"><AlertTriangle className="w-3 h-3 mr-1" />LOW BALANCE</Badge>;
      case 'FULLY USED':
        return <Badge className="bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 text-[10px] font-black tracking-wider uppercase hover:bg-rose-600 hover:text-white transition-colors"><XCircle className="w-3 h-3 mr-1" />FULLY USED</Badge>;
      default:
        return <Badge className="bg-slate-500/15 text-slate-600 dark:text-slate-400 border border-slate-500/30 text-[10px] font-black tracking-wider uppercase hover:bg-slate-600 hover:text-white transition-colors"><HelpCircle className="w-3 h-3 mr-1" />NO ENTITLEMENT</Badge>;
    }
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Header Card */}
      <Card className="no-card-anim border-border/60 shadow-lg overflow-hidden bg-card shrink-0">
        <CardHeader className="py-4 px-5 border-b border-white/10 bg-gradient-to-r from-[#7b0d75] via-[#942392] to-[#4c065e] text-white">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <Button variant="ghost" size="icon" onClick={onCancel} className="h-8 w-8 rounded-full bg-white/10 text-white hover:bg-white/20 hover:text-white border border-white/15 transition-all shrink-0">
                <ArrowLeft className="w-4 h-4" />
              </Button>
              <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shadow-inner shrink-0">
                <Scale className="w-5 h-5 text-white" />
              </div>
              <div>
                <CardTitle className="tracking-tight text-white">
                  Workforce Leave Balance
                </CardTitle>
                <CardDescription className="text-xs text-white/80 font-medium mt-0.5">
                  Centralized view of every staff member's current leave entitlement and remaining balance.
                </CardDescription>
              </div>
            </div>

            {/* Export buttons */}
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5 font-bold bg-white/10 hover:bg-white/20 text-white hover:text-white border-white/25" onClick={() => exportCSV(`Workforce_Leave_Balance_${selectedMonthYear}.csv`)}>
                <FileText className="w-3.5 h-3.5" /> CSV
              </Button>
              <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5 font-bold bg-white/10 hover:bg-white/20 text-white hover:text-white border-white/25" onClick={() => exportExcel(`Workforce_Leave_Balance_${selectedMonthYear}.xls`)}>
                <Download className="w-3.5 h-3.5" /> Excel
              </Button>
              <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5 font-bold bg-white/10 hover:bg-white/20 text-white hover:text-white border-white/25" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" /> PDF
              </Button>
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <Card className="no-card-anim border-border/60 bg-card p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-500/10 text-[#942392] flex items-center justify-center font-bold shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Total Employees</p>
            <p className="text-2xl font-black text-foreground mt-0.5">{summary.totalEmployees.toLocaleString()}</p>
          </div>
        </Card>

        <Card className="no-card-anim border-border/60 bg-card p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center font-bold shrink-0">
            <CalendarCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Total Entitlement</p>
            <p className="text-2xl font-black text-foreground mt-0.5">{formatLeaveBalance(summary.totalEntitlement)}</p>
          </div>
        </Card>

        <Card className="no-card-anim border-border/60 bg-card p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-500/10 text-orange-600 flex items-center justify-center font-bold shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Total Leave Taken</p>
            <p className="text-2xl font-black text-foreground mt-0.5">{formatLeaveBalance(summary.totalTaken)}</p>
          </div>
        </Card>

        <Card className="no-card-anim border-border/60 bg-card p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center font-bold shrink-0">
            <Scale className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Total Leave Balance</p>
            <p className="text-2xl font-black text-foreground mt-0.5">{formatLeaveBalance(summary.totalBalance)}</p>
          </div>
        </Card>
      </div>

      {/* Main Table Card */}
      <Card className="no-card-anim border-border/60 shadow-lg overflow-hidden bg-card">
        {/* Filters Bar */}
        <div className="p-3 sm:p-4 border-b border-border/40 bg-muted/10 flex flex-wrap items-center gap-2 shrink-0">
          {/* Employee Popover Search (Matching Employee Directory) */}
          <Popover open={empSearchOpen} onOpenChange={setEmpSearchOpen}>
            <PopoverTrigger asChild>
              <div className="relative w-full sm:w-[175px] lg:w-[200px] shrink-0 cursor-pointer">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground z-10 pointer-events-none" />
                
                <Input
                  placeholder={checkedEmployees.length > 0 ? `${checkedEmployees.length} employee${checkedEmployees.length > 1 ? 's' : ''} selected` : "Search employees..."}
                  value={empSearchText}
                  onChange={(e) => {
                    setEmpSearchText(e.target.value);
                    setSearch(e.target.value);
                    if (!empSearchOpen) setEmpSearchOpen(true);
                  }}
                  className={`pl-9 pr-8 h-9 border bg-background/50 rounded-xl font-semibold text-xs focus-visible:ring-1 focus-visible:ring-[#942392]/50 w-full transition-all ${
                    checkedEmployees.length > 0 ? 'border-[#942392]/50 text-[#942392] placeholder:text-[#942392]/80 placeholder:font-bold' : 'border-border/60 placeholder:text-muted-foreground dark:placeholder:text-slate-400 font-medium'
                  }`}
                />
                {(search || checkedEmployees.length > 0) && (
                  <button 
                    onClick={(e) => { 
                      e.stopPropagation(); 
                      setSearch(''); 
                      setCheckedEmployees([]); 
                      setEmpSearchText(''); 
                    }} 
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground z-10 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </PopoverTrigger>
            <PopoverContent className="w-[340px] p-0 shadow-xl" align="start" onOpenAutoFocus={(e) => e.preventDefault()}>
              {checkedEmployees.length > 0 && (
                <div className="p-3 border-b border-border/50 bg-muted/20">
                  <div className="flex flex-wrap gap-1.5">
                    {checkedEmployees.map(id => {
                      const emp = employees.find(e => e.user_id === id);
                      return emp ? (
                        <span key={id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#942392]/10 text-[#942392] text-[10px] font-bold">
                          {emp.name}
                          <button onClick={() => setCheckedEmployees(prev => prev.filter(x => x !== id))} className="hover:text-red-500">
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ) : null;
                    })}
                  </div>
                </div>
              )}
              <div className="max-h-[260px] overflow-y-auto p-1 custom-scrollbar">
                {(() => {
                  const empList = employees
                    .filter(e => {
                      const tMatch = !empSearchText || e.name.toLowerCase().includes(empSearchText.toLowerCase()) || e.user_id.toLowerCase().includes(empSearchText.toLowerCase());
                      return tMatch;
                    })
                    .sort((a, b) => {
                      const aChecked = checkedEmployees.includes(a.user_id) ? 0 : 1;
                      const bChecked = checkedEmployees.includes(b.user_id) ? 0 : 1;
                      if (aChecked !== bChecked) return aChecked - bChecked;
                      return a.name.localeCompare(b.name);
                    });

                  if (empList.length === 0) {
                    return (
                      <div className="p-4 text-center text-xs text-muted-foreground italic">
                        No employees found.
                      </div>
                    );
                  }

                  return empList.map(emp => {
                    const empId = emp.user_id;
                    const isChecked = checkedEmployees.includes(empId);
                    return (
                      <div
                        key={empId}
                        onClick={() => {
                          setCheckedEmployees(prev =>
                            prev.includes(empId) ? prev.filter(x => x !== empId) : [...prev, empId]
                          );
                        }}
                        className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors ${isChecked ? 'bg-[#942392]/5' : 'hover:bg-muted/50'}`}
                      >
                        <label className="relative cursor-pointer" style={{ width: 18, height: 18 }} onClick={(e) => e.preventDefault()}>
                          <input type="checkbox" checked={isChecked} readOnly className="sr-only peer" />
                          <svg viewBox="0 0 18 18" width="18" height="18" className="relative z-10" style={{ fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round', stroke: isChecked ? '#942392' : '#c8ccd4', strokeWidth: 1.5, transition: 'all 0.2s ease' }}>
                            <path d="M1,9 L1,3.5 C1,2 2,1 3.5,1 L14.5,1 C16,1 17,2 17,3.5 L17,14.5 C17,16 16,17 14.5,17 L3.5,17 C2,17 1,16 1,14.5 L1,9 Z"
                              style={{ strokeDasharray: 60, strokeDashoffset: isChecked ? 60 : 0, transition: 'all 0.3s linear' }} />
                            <polyline points="1 9 7 14 15 4"
                              style={{ strokeDasharray: 22, strokeDashoffset: isChecked ? 42 : 66, transition: isChecked ? 'all 0.2s linear 0.15s' : 'all 0.2s linear' }} />
                          </svg>
                        </label>
                        <div className="flex-1 min-w-0">
                          <p className={`text-xs font-bold truncate ${isChecked ? 'text-[#942392]' : 'text-foreground'}`}>{emp.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">{emp.user_id} · {emp.branch}</p>
                        </div>
                        {isChecked && <span className="text-[10px] font-bold text-[#942392] bg-[#942392]/10 px-2 py-0.5 rounded-full">Selected</span>}
                      </div>
                    );
                  });
                })()}
              </div>
            </PopoverContent>
          </Popover>

          {/* Branch filter */}
          {(isAllAccessRole || uniqueBranches.length > 1) && (
            <Select value={selectedBranch} onValueChange={setSelectedBranch}>
              <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[155px] shrink-0 h-9 text-xs font-bold bg-background/50 border-border/60">
                <SelectValue placeholder="Branch: All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All" className="text-xs font-bold">All Branches</SelectItem>
                {uniqueBranches.map(b => (
                  <SelectItem key={b} value={b} className="text-xs font-bold">
                    {b === "All" ? "All Branches" : (branchMap[b] || BRANCH_NAMES[b]) ? `${b} - ${toProperCase(branchMap[b] || BRANCH_NAMES[b])}` : b}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* Department filter */}
          {(isAllAccessRole || uniqueDepartments.length > 1) && (
            <Select value={selectedDepartment} onValueChange={setSelectedDepartment}>
              <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[145px] shrink-0 h-9 text-xs font-bold bg-background/50 border-border/60">
                <SelectValue placeholder="Department: All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All" className="text-xs font-bold">All Departments</SelectItem>
                {uniqueDepartments.map(d => (
                  <SelectItem key={d} value={d} className="text-xs font-bold">{d}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* Month / Year Picker */}
          <MonthPicker
            monthYear={selectedMonthYear}
            onSelectMonthYear={setSelectedMonthYear}
            className="w-[calc(50%-0.25rem)] sm:w-auto sm:min-w-[135px] shrink-0"
          />

          {/* Leave Type filter */}
          <Select value={selectedLeaveType} onValueChange={setSelectedLeaveType}>
            <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[145px] shrink-0 h-9 text-xs font-bold bg-background/50 border-border/60">
              <SelectValue placeholder="Leave Type: All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All" className="text-xs font-bold">All Leave Types</SelectItem>
              <SelectItem value="Annual Leave" className="text-xs font-bold">Annual Leave</SelectItem>
              <SelectItem value="Sick Leave" className="text-xs font-bold">Sick Leave</SelectItem>
              <SelectItem value="Unpaid Leave" className="text-xs font-bold">Unpaid Leave</SelectItem>
              <SelectItem value="Replacement Leave" className="text-xs font-bold">Replacement Leave</SelectItem>
            </SelectContent>
          </Select>

          {/* Sort By */}
          <Select value={sortBy} onValueChange={(val: any) => setSortBy(val)}>
            <SelectTrigger className="flex-1 min-w-[120px] sm:flex-none sm:w-[150px] shrink-0 h-9 text-xs font-bold bg-background/50 border-border/60">
              <ArrowUpDown className="w-3.5 h-3.5 mr-1 shrink-0" />
              <SelectValue placeholder="Sort By" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="name_asc" className="text-xs font-bold">Name (A-Z)</SelectItem>
              <SelectItem value="balance_asc" className="text-xs font-bold">Lowest Balance</SelectItem>
              <SelectItem value="balance_desc" className="text-xs font-bold">Highest Balance</SelectItem>
            </SelectContent>
          </Select>

          {/* Reset Filters */}
          <Button variant="ghost" size="sm" onClick={resetFilters} className="h-9 px-2.5 shrink-0 text-xs font-bold text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30">
            <RotateCcw className="w-3.5 h-3.5 mr-1" />
            Reset
          </Button>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto custom-scrollbar relative">
          {loading ? (
            <div className="p-4 space-y-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="flex items-center justify-between py-2.5 border-b border-border/50">
                  <div className="space-y-1.5 w-48 sm:w-56 shrink-0">
                    <Skeleton className={`h-4 ${idx % 2 === 0 ? "w-40" : "w-32"} rounded`} />
                    <Skeleton className="h-2.5 w-24 rounded" />
                  </div>
                  <Skeleton className="h-3.5 w-16 rounded" />
                  <Skeleton className="h-3.5 w-24 rounded" />
                  <Skeleton className="h-5 w-14 rounded-full" />
                  <Skeleton className="h-5 w-14 rounded-full" />
                  <Skeleton className="h-5 w-14 rounded-full" />
                </div>
              ))}
            </div>
          ) : processedEmployees.length === 0 ? (
            <div className="p-12 text-center text-muted-foreground italic text-xs font-medium">
              No employee leave records found matching your filters.
            </div>
          ) : (
            <table ref={tableRef} className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-20 shadow-sm">
                <tr className="border-b border-border/60">
                  <th className="p-3 pl-4 bg-slate-100 dark:bg-slate-900 text-[10px] uppercase font-black tracking-wider text-black dark:text-white">Employee</th>
                  <th className="p-3 bg-slate-100 dark:bg-slate-900 text-[10px] uppercase font-black tracking-wider text-black dark:text-white">Branch</th>
                  <th className="p-3 bg-slate-100 dark:bg-slate-900 text-[10px] uppercase font-black tracking-wider text-black dark:text-white">Department</th>
                  <th className="p-3 text-center bg-slate-100 dark:bg-slate-900 text-[10px] uppercase font-black tracking-wider text-black dark:text-white">Annual Leave</th>
                  <th className="p-3 text-center bg-slate-100 dark:bg-slate-900 text-[10px] uppercase font-black tracking-wider text-black dark:text-white">Sick Leave</th>
                  <th className="p-3 text-center bg-slate-100 dark:bg-slate-900 text-[10px] uppercase font-black tracking-wider text-black dark:text-white">Unpaid Leave</th>
                  <th className="p-3 text-center bg-slate-100 dark:bg-slate-900 text-[10px] uppercase font-black tracking-wider text-black dark:text-white">Replacement Leave</th>
                  <th className="p-3 text-center font-black bg-slate-100 dark:bg-slate-900 text-[10px] uppercase tracking-wider text-black dark:text-white">Total Balance</th>
                  <th className="p-3 text-center pr-4 bg-slate-100 dark:bg-slate-900 text-[10px] uppercase font-black tracking-wider text-black dark:text-white">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {paginatedEmployees.map(emp => (
                  <tr key={emp.user_id} className="hover:bg-muted/30 transition-colors">
                    <td className="p-3 pl-4 text-sm">
                      <button
                        onClick={() => setSelectedEmpDetail(emp)}
                        className="group text-left font-bold text-[#942392] hover:text-[#6c166a] flex items-center gap-1.5 transition-colors"
                      >
                        <span className="font-semibold text-[#942392] hover:text-[#6c166a]">{emp.name}</span>
                        <ChevronRight className="w-3.5 h-3.5 opacity-40 group-hover:opacity-100 transition-opacity shrink-0" />
                      </button>
                      <p className="text-xs text-muted-foreground font-mono mt-0.5">{emp.user_id}</p>
                    </td>

                    <td className="p-3 font-semibold text-sm">
                      <Badge variant="outline" className="text-[10px] font-bold border-border/60 bg-muted/30">{emp.branch}</Badge>
                    </td>

                    <td className="p-3 font-medium text-foreground text-sm">{emp.department}</td>

                    <td className="p-3 text-center text-sm">
                      <span className="font-semibold text-foreground">{formatLeaveDays(emp.annual.remaining)}</span>
                      <span className="text-xs text-muted-foreground"> / {formatLeaveDays(emp.annual.entitlement)} Days</span>
                    </td>

                    <td className="p-3 text-center text-sm">
                      <span className="font-semibold text-foreground">{formatLeaveDays(emp.medical.remaining)}</span>
                      <span className="text-xs text-muted-foreground"> / {formatLeaveDays(emp.medical.entitlement)} Days</span>
                    </td>

                    <td className="p-3 text-center text-sm">
                      <span className="font-semibold text-foreground">{formatLeaveDays(emp.unpaid.taken)}</span>
                      <span className="text-xs text-muted-foreground"> Days taken</span>
                    </td>

                    <td className="p-3 text-center text-sm">
                      <span className="font-semibold text-foreground">{formatLeaveDays(emp.replacement.remaining)}</span>
                      <span className="text-xs text-muted-foreground"> / {formatLeaveDays(emp.replacement.entitlement)} Days</span>
                    </td>

                    <td className="p-3 text-center font-semibold text-sm">
                      <span className="px-2.5 py-1 rounded-full bg-[#942392]/10 text-[#942392] text-xs font-bold">
                        {formatLeaveBalance(emp.totalBalance)}
                      </span>
                    </td>

                    <td className="p-3 text-center pr-4 text-sm">
                      {getStatusBadge(emp.status)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination Controls */}
        {!loading && processedEmployees.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-border/40 bg-muted/10 gap-4 shrink-0">
            <div className="flex flex-wrap items-center gap-4 text-[10px] font-bold text-foreground uppercase tracking-widest">
              <span>
                TOTAL SHOWING {indexOfFirstItem + 1} TO {Math.min(indexOfLastItem, processedEmployees.length)} OF {processedEmployees.length} ENTRIES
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
                  <SelectTrigger className="h-7 text-[10px] font-bold rounded border-border/60 w-[65px] bg-background/50">
                    <SelectValue placeholder={entriesPerPage.toString()}>{entriesPerPage}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="5">5</SelectItem>
                    <SelectItem value="10">10</SelectItem>
                    <SelectItem value="25">25</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                    <SelectItem value="100">100</SelectItem>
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
                className="h-7 px-2 text-[10px] font-bold rounded bg-background/50 border-border/60"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </Button>

              <div className="flex items-center gap-1 overflow-x-auto max-w-[180px] sm:max-w-none scrollbar-hide">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => (
                  <Button
                    key={pageNum}
                    variant={currentPage === pageNum ? "default" : "outline"}
                    size="sm"
                    onClick={() => setCurrentPage(pageNum)}
                    className={`h-7 w-7 p-0 text-[10px] font-bold rounded ${
                      currentPage === pageNum 
                        ? 'bg-[#942392] text-white border-[#942392] hover:bg-[#6c166a]' 
                        : 'text-foreground bg-background/50 border-border/60'
                    }`}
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
                className="h-7 px-2 text-[10px] font-bold rounded bg-background/50 border-border/60"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Staff Leave Balance Detail Modal */}
      <Dialog open={!!selectedEmpDetail} onOpenChange={(open) => !open && setSelectedEmpDetail(null)}>
        <DialogContent className="sm:max-w-[550px] p-0 overflow-hidden rounded-2xl border-border/60 shadow-2xl">
          <DialogHeader className="p-5 bg-[#942392] text-white">
            <DialogTitle className="text-lg font-bold text-white flex items-center gap-2">
              <User className="w-5 h-5" />
              {selectedEmpDetail?.name}
            </DialogTitle>
            <DialogDescription className="text-xs text-white/80 mt-1">
              Branch: <strong>{selectedEmpDetail?.branch}</strong> • Department: <strong>{selectedEmpDetail?.department}</strong> • Position: <strong>{selectedEmpDetail?.position}</strong>
            </DialogDescription>
          </DialogHeader>

          <div className="p-5 space-y-4">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Detailed Leave Entitlement Breakdown ({selectedMonthYear})</p>

            <table className="w-full text-left text-xs border-collapse">
              <thead className="border-b border-border/60 text-[10px] uppercase font-black tracking-wider text-black dark:text-white">
                <tr>
                  <th className="p-2.5 pl-3 bg-slate-100 dark:bg-slate-900">Leave Type</th>
                  <th className="p-2.5 text-center bg-slate-100 dark:bg-slate-900">Entitlement</th>
                  <th className="p-2.5 text-center bg-slate-100 dark:bg-slate-900">Taken</th>
                  <th className="p-2.5 text-center bg-slate-100 dark:bg-slate-900">Pending</th>
                  <th className="p-2.5 text-center font-black pr-3 bg-slate-100 dark:bg-slate-900">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                <tr>
                  <td className="p-2.5 pl-3 font-semibold text-sm">Annual &amp; Emergency Leave</td>
                  <td className="p-2.5 text-center font-semibold text-sm">{formatLeaveDays(selectedEmpDetail?.annual.entitlement)}</td>
                  <td className="p-2.5 text-center text-rose-600 font-semibold text-sm">{formatLeaveDays(selectedEmpDetail?.annual.taken)}</td>
                  <td className="p-2.5 text-center text-amber-600 font-semibold text-sm">{formatLeaveDays(selectedEmpDetail?.annual.pending)}</td>
                  <td className="p-2.5 text-center font-semibold text-emerald-600 pr-3 text-sm">{formatLeaveBalance(selectedEmpDetail?.annual.remaining)}</td>
                </tr>

                <tr>
                  <td className="p-2.5 pl-3 font-semibold text-sm">Sick Leave</td>
                  <td className="p-2.5 text-center font-semibold text-sm">{formatLeaveDays(selectedEmpDetail?.medical.entitlement)}</td>
                  <td className="p-2.5 text-center text-rose-600 font-semibold text-sm">{formatLeaveDays(selectedEmpDetail?.medical.taken)}</td>
                  <td className="p-2.5 text-center text-amber-600 font-semibold text-sm">{formatLeaveDays(selectedEmpDetail?.medical.pending)}</td>
                  <td className="p-2.5 text-center font-semibold text-emerald-600 pr-3 text-sm">{formatLeaveBalance(selectedEmpDetail?.medical.remaining)}</td>
                </tr>

                <tr>
                  <td className="p-2.5 pl-3 font-semibold text-sm">Unpaid Leave (Cuti Tanpa Gaji)</td>
                  <td className="p-2.5 text-center font-semibold text-sm">—</td>
                  <td className="p-2.5 text-center text-rose-600 font-semibold text-sm">{formatLeaveDays(selectedEmpDetail?.unpaid.taken)}</td>
                  <td className="p-2.5 text-center text-amber-600 font-semibold text-sm">{formatLeaveDays(selectedEmpDetail?.unpaid.pending)}</td>
                  <td className="p-2.5 text-center font-semibold text-muted-foreground pr-3 text-sm">—</td>
                </tr>

                <tr>
                  <td className="p-2.5 pl-3 font-semibold flex items-center gap-1 text-sm">
                    Replacement Leave
                    <span className="text-xs text-muted-foreground font-normal">(Earned)</span>
                  </td>
                  <td className="p-2.5 text-center font-semibold text-sm">{formatLeaveDays(selectedEmpDetail?.replacement.entitlement)}</td>
                  <td className="p-2.5 text-center text-rose-600 font-semibold text-sm">{formatLeaveDays(selectedEmpDetail?.replacement.taken)}</td>
                  <td className="p-2.5 text-center text-amber-600 font-semibold text-sm">{formatLeaveDays(selectedEmpDetail?.replacement.pending)}</td>
                  <td className="p-2.5 text-center font-semibold text-emerald-600 pr-3 text-sm">{formatLeaveBalance(selectedEmpDetail?.replacement.remaining)}</td>
                </tr>
              </tbody>
              <tfoot className="border-t-2 border-border/60 bg-muted/20 font-black">
                <tr>
                  <td className="p-2.5 pl-3 text-sm">Total Balance</td>
                  <td className="p-2.5 text-center text-sm">{formatLeaveDays(selectedEmpDetail?.totalEntitlement)}</td>
                  <td className="p-2.5 text-center text-rose-600 text-sm">{formatLeaveDays(selectedEmpDetail?.totalTaken)}</td>
                  <td className="p-2.5 text-center text-amber-600 text-sm">
                    {formatLeaveDays((selectedEmpDetail?.annual.pending || 0) + (selectedEmpDetail?.medical.pending || 0) + (selectedEmpDetail?.unpaid.pending || 0) + (selectedEmpDetail?.replacement.pending || 0))}
                  </td>
                  <td className="p-2.5 text-center text-[#942392] text-sm pr-3">{formatLeaveBalance(selectedEmpDetail?.totalBalance)}</td>
                </tr>
              </tfoot>
            </table>

            <div className="bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900/30 rounded-xl p-3 text-[11px] text-purple-700 dark:text-purple-300">
              💡 <strong>Note:</strong> Replacement Leave comes strictly from earned RL credits and does NOT reduce Annual Leave entitlement.
            </div>
          </div>

          <DialogFooter className="p-4 bg-muted/10 border-t border-border/40">
            <Button variant="outline" onClick={() => setSelectedEmpDetail(null)} className="font-bold text-xs">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Floating Scroll-to-Top Button for 50+ entries */}
      <TableScrollTopButton entriesPerPage={entriesPerPage} tableRef={tableRef} />
    </div>
  );
}
