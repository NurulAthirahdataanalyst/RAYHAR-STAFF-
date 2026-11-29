import { useRole } from "@/contexts/RoleContext";
import { useState, useEffect, useRef, useMemo } from "react";
import { API_BASE_URL } from "@/config/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2, Download, Search, FileText, CalendarDays, X, XCircle, RotateCcw, CheckCircle } from 'lucide-react';
import { Button } from "@/components/ui/button";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ExportDropdown } from "@/components/shared/ExportDropdown";
import PageActions, { PageToolbar } from "@/components/layout/PageActions";
import { YearPopover } from "@/components/shared/YearPopover";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { CustomDatePicker, TablePagination } from "@/components/common/TablePagination";
import { formatLeaveBalance, formatLeaveDays, getCompactSessionBadge } from "@/utils/leaveFormat";

const formatDate = (value: string) => (value ? value.slice(0, 10) : "");

export default function LeaveReports() {
  const { role, userBranch, userDepartment, userId, userName, scopeType } = useRole();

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
  const isDepartmentOnly = effectiveScope === 'Department Data Only';
  const [loading, setLoading] = useState(true);
  const [leaveData, setLeaveData] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const tableRef = useRef<HTMLTableElement>(null);
  
  // Filter States
  const [statusFilter, setStatusFilter] = useState("All Status");
  const [leaveTypeFilter, setLeaveTypeFilter] = useState("All Leave Types");

  // View Toggle State
  const [viewType, setViewType] = useState<"day" | "month" | "year">("month");
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [selectedMonth, setSelectedMonth] = useState((new Date().getMonth() + 1).toString());
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear().toString());

  const months = [
    { value: "1", label: "January" }, { value: "2", label: "February" }, { value: "3", label: "March" },
    { value: "4", label: "April" }, { value: "5", label: "May" }, { value: "6", label: "June" },
    { value: "7", label: "July" }, { value: "8", label: "August" }, { value: "9", label: "September" },
    { value: "10", label: "October" }, { value: "11", label: "November" }, { value: "12", label: "December" }
  ];

  const years = Array.from({ length: 5 }, (_, i) => (new Date().getFullYear() - i).toString());

  useEffect(() => {
    if (viewType === "year") {
      setPageSize(100);
      setCurrentPage(1);
    } else {
      setPageSize(15);
      setCurrentPage(1);
    }
  }, [viewType]);

  useEffect(() => {
    fetchData();
  }, [role, userBranch, userDepartment, viewType, date, selectedMonth, selectedYear, effectiveScope, userId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        role: role || "",
        branch: (isOwnDataOnly || isBranchOnly) ? (userBranch || "") : "",
        department: (isOwnDataOnly || isDepartmentOnly) ? (userDepartment || "") : "",
        scope_type: effectiveScope,
        userId: isOwnDataOnly ? (userId || "") : "",
        requesterId: userId || "",
        viewerId: userId || "",
      });

      if (viewType === "day") {
        params.append("date", date);
      } else if (viewType === "month") {
        params.append("month", selectedMonth);
        params.append("year", selectedYear);
      } else if (viewType === "year") {
        params.append("year", selectedYear);
      }

      const res = await fetch(`${API_BASE_URL}/api/leave-requests?${params}`);
      const data = await res.json();
      if (data.success) {
        let filtered = data.leaveRequests || [];
        if (viewType === "month") {
            const m = parseInt(selectedMonth);
            const y = parseInt(selectedYear);
            
            const mStartStr = `${y}-${String(m).padStart(2, '0')}-01`;
            const lastDay = new Date(y, m, 0).getDate();
            const mEndStr = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

            filtered = filtered.filter((r: any) => {
                if (!r.start_date) return true;
                const startDateStr = r.start_date.slice(0, 10);
                const endDateStr = (r.end_date || r.start_date).slice(0, 10);
                return startDateStr <= mEndStr && endDateStr >= mStartStr;
            });

            // Sort descending by start_date
            filtered.sort((a: any, b: any) => {
                const dateA = a.start_date ? a.start_date.slice(0, 10) : "";
                const dateB = b.start_date ? b.start_date.slice(0, 10) : "";
                return dateB.localeCompare(dateA);
            });
        } else if (viewType === "year") {
            const y = parseInt(selectedYear);
            filtered = filtered.filter((r: any) => {
                if (!r.start_date) return true;
                const dateStr = r.start_date.slice(0, 10);
                const [dYear] = dateStr.split('-').map(Number);
                return dYear === y;
            });
            // Sort descending by start_date for year too? Yes, makes sense.
            filtered.sort((a: any, b: any) => {
                const dateA = a.start_date ? a.start_date.slice(0, 10) : "";
                const dateB = b.start_date ? b.start_date.slice(0, 10) : "";
                return dateB.localeCompare(dateA);
            });
        }
        setLeaveData(filtered);
      } else {
        setLeaveData([]);
      }
    } catch (error) {
      console.error("Error fetching leave report:", error);
    } finally {
      setLoading(false);
    }
  };

  const filteredList = leaveData.filter(e => {
    const matchesSearch =
      (e.full_name || e.user_id)?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.user_id?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.branch?.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesStatus = (() => {
      if (statusFilter === "All Status" || statusFilter === "All" || !statusFilter) return true;
      const s = (e.status || "").toLowerCase();
      if (statusFilter === "Pending") return s.includes("pending");
      if (statusFilter === "Approved") return s === "approved";
      if (statusFilter === "Rejected") return s === "rejected";
      return s === statusFilter.toLowerCase();
    })();

    const matchesLeaveType = (() => {
      if (leaveTypeFilter === "All Leave Types" || leaveTypeFilter === "All" || !leaveTypeFilter) return true;
      const lt = (e.leave_type || "").toLowerCase();
      const filter = leaveTypeFilter.toLowerCase();
      if (filter.includes("annual") || filter.includes("emergency")) {
        return lt.includes("annual") || lt.includes("emergency") || lt.includes("tahunan") || lt.includes("kecemasan");
      }
      if (filter.includes("replacement")) {
        return lt.includes("replacement") || lt.includes("ganti");
      }
      if (filter.includes("sick")) {
        return lt.includes("sick") || lt.includes("medical") || lt.includes("mc") || lt.includes("sakit");
      }
      if (filter.includes("unpaid")) {
        return lt.includes("unpaid") || lt.includes("tanpa gaji");
      }
      return lt === filter;
    })();

    return matchesSearch && matchesStatus && matchesLeaveType;
  });

  // Base list for current time period and search to compute KPI statistics
  const baseListForKpi = leaveData.filter(e => {
    const matchesSearch =
      (e.full_name || e.user_id)?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.user_id?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.branch?.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesLeaveType = (() => {
      if (leaveTypeFilter === "All Leave Types" || leaveTypeFilter === "All" || !leaveTypeFilter) return true;
      const lt = (e.leave_type || "").toLowerCase();
      const filter = leaveTypeFilter.toLowerCase();
      if (filter.includes("annual") || filter.includes("emergency")) {
        return lt.includes("annual") || lt.includes("emergency") || lt.includes("tahunan") || lt.includes("kecemasan");
      }
      if (filter.includes("replacement")) {
        return lt.includes("replacement") || lt.includes("ganti");
      }
      if (filter.includes("sick")) {
        return lt.includes("sick") || lt.includes("medical") || lt.includes("mc") || lt.includes("sakit");
      }
      if (filter.includes("unpaid")) {
        return lt.includes("unpaid") || lt.includes("tanpa gaji");
      }
      return lt === filter;
    })();

    return matchesSearch && matchesLeaveType;
  });

  const totalRequestsCount = baseListForKpi.length;
  const approvedCount = baseListForKpi.filter(a => a.status === 'Approved').length;
  const rejectedCount = baseListForKpi.filter(a => a.status === 'Rejected').length;
  const totalLeaveDays = baseListForKpi.filter(a => a.status === 'Approved').reduce((acc, curr) => acc + Number(curr.days || 0), 0);

  const handleResetFilters = () => {
    setStatusFilter("All Status");
    setLeaveTypeFilter("All Leave Types");
    setSearchQuery("");
    setDate(new Date().toISOString().split('T')[0]);
    setSelectedMonth((new Date().getMonth() + 1).toString());
    setSelectedYear(new Date().getFullYear().toString());
    setCurrentPage(1);
  };

  const pageCount = Math.max(1, Math.ceil(filteredList.length / pageSize));
  const pagedList = filteredList.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, leaveTypeFilter, viewType, date, selectedMonth, selectedYear, pageSize]);

  const handleExportCSV = () => {
    const headers = ["Date Submitted", "Employee", "Branch", "Leave Type", "Start Date", "End Date", "Days", "Status"];
    const rows = filteredList.map(a => [
      `"${(formatDate(a.created_at || a.submitted_at) || '-').replace(/"/g, '""')}"`,
      `"${(a.full_name || a.user_id || '').replace(/"/g, '""')}"`,
      `"${(a.branch || 'HQ').replace(/"/g, '""')}"`,
      `"${(a.leave_type || '').replace(/"/g, '""')}"`,
      `"${(formatDate(a.start_date) || '').replace(/"/g, '""')}"`,
      `"${(formatDate(a.end_date) || '').replace(/"/g, '""')}"`,
      formatLeaveDays(a.days),
      `"${(a.status || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = "\ufeff" + [
      headers.join(","),
      ...rows.map(row => row.join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", viewType === "day" ? `leave_report_${date}.csv` : viewType === "month" ? `leave_report_${months.find(m => m.value === selectedMonth)?.label}_${selectedYear}.csv` : `leave_report_${selectedYear}.csv`);
    link.style.visibility = 'hidden';
    link.click();
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="w-full space-y-6 pb-4">

        <PageToolbar>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* LEFT: DAY | MONTH | YEAR View Toggle Bar */}
          <div className="flex items-center gap-4 sm:gap-6 w-full sm:w-auto shrink-0">
            <button
              onClick={() => setViewType("day")}
              className={`text-[11px] font-black uppercase tracking-widest pb-3 -mb-[1px] transition-colors border-b-[3px] ${
                viewType === "day"
                  ? "text-[#942392] border-[#942392]"
                  : "text-foreground hover:text-[#ffff00] border-transparent hover:border-[#ffff00]"
              }`}
            >
              DAY
            </button>
            <button
              onClick={() => setViewType("month")}
              className={`text-[11px] font-black uppercase tracking-widest pb-3 -mb-[1px] transition-colors border-b-[3px] ${
                viewType === "month"
                  ? "text-[#942392] border-[#942392]"
                  : "text-foreground hover:text-[#ffff00] border-transparent hover:border-[#ffff00]"
              }`}
            >
              MONTH
            </button>
            <button
              onClick={() => setViewType("year")}
              className={`text-[11px] font-black uppercase tracking-widest pb-3 -mb-[1px] transition-colors border-b-[3px] ${
                viewType === "year"
                  ? "text-[#942392] border-[#942392]"
                  : "text-foreground hover:text-[#ffff00] border-transparent hover:border-[#ffff00]"
              }`}
            >
              YEAR
            </button>
          </div>

          {/* RIGHT: Active Filter Controls (Date/Month Picker, Leave Type, Status, Reset, Export) */}
          <div className="flex flex-wrap gap-2 items-center w-full sm:w-auto sm:ml-auto sm:justify-end">
            {viewType === "day" ? (
              <CustomDatePicker
                value={date}
                onChange={setDate}
                displayFormat="DD/MM/YYYY"
                className="h-9 w-[calc(50%-0.25rem)] sm:w-auto sm:min-w-[140px] shrink-0 px-3 font-black uppercase text-[11px] tracking-widest bg-card border-slate-300 dark:border-slate-700"
              />
            ) : viewType === "month" ? (
              <MonthPicker
                monthYear={selectedMonth === 'all' ? `${selectedYear}-all` : `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`}
                onSelectMonthYear={(val) => {
                  const [yyyy, mm] = val.split('-');
                  setSelectedYear(yyyy);
                  if (mm === 'all') {
                    setSelectedMonth("all");
                  } else {
                    setSelectedMonth(parseInt(mm).toString());
                  }
                }}
                className="appearance-none flex items-center justify-between px-3 py-2 bg-card border border-slate-300 dark:border-slate-700 text-foreground text-[11px] font-black rounded-md shadow-sm outline-none cursor-pointer uppercase tracking-widest h-9 w-[calc(50%-0.25rem)] sm:w-auto sm:min-w-[140px] shrink-0"
              />
            ) : (
              <YearPopover year={selectedYear} onSelectYear={setSelectedYear} className="flex items-center justify-between h-9 px-3 text-[11px] font-black uppercase tracking-widest text-slate-900 dark:text-slate-100 bg-card border border-slate-300 dark:border-slate-700 rounded-md shadow-sm w-[calc(50%-0.25rem)] sm:w-auto sm:min-w-[140px] shrink-0" />
            )}

            {/* Leave Type Filter Dropdown */}
            <Select value={leaveTypeFilter} onValueChange={setLeaveTypeFilter}>
              <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[170px] shrink-0 h-9 bg-card text-xs font-semibold">
                <SelectValue placeholder="All Leave Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All Leave Types">All Leave Types</SelectItem>
                <SelectItem value="Annual/Emergency Leave">Annual/Emergency Leave</SelectItem>
                <SelectItem value="Replacement Leave">Replacement Leave</SelectItem>
                <SelectItem value="Sick Leave">Sick Leave</SelectItem>
                <SelectItem value="Unpaid Leave">Unpaid Leave</SelectItem>
              </SelectContent>
            </Select>

            {/* Status Filter Dropdown */}
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="flex-1 min-w-[110px] sm:flex-none sm:w-[135px] shrink-0 h-9 bg-card text-xs font-semibold">
                <SelectValue placeholder="All Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All Status">All Status</SelectItem>
                <SelectItem value="Pending">Pending</SelectItem>
                <SelectItem value="Approved">Approved</SelectItem>
                <SelectItem value="Rejected">Rejected</SelectItem>
              </SelectContent>
            </Select>

            {/* Reset Button */}
            <Button
              variant="outline"
              size="sm"
              onClick={handleResetFilters}
              className="h-9 px-3 shrink-0 text-[11px] font-black uppercase tracking-widest text-foreground border-slate-300 dark:border-slate-700 bg-card hover:bg-muted hover:text-[#942392] hover:border-[#942392] transition-all rounded-md flex items-center gap-1.5 shadow-xs cursor-pointer group"
              title="Reset all filters to ALL"
            >
              <RotateCcw className="w-3.5 h-3.5 text-muted-foreground group-hover:text-[#942392] group-hover:-rotate-90 transition-transform duration-200" />
              <span>Reset</span>
            </Button>

            <div className="shrink-0">
              <ExportDropdown onExportCSV={handleExportCSV} />
            </div>
          </div>
        </div>
        </PageToolbar>

        {/* 4 KPI Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-6">
          <Card 
            className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm hover:shadow-md transition-shadow cursor-pointer hover:border-primary/50"
            onClick={() => setStatusFilter("All Status")}
          >
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                <FileText className="w-6 h-6 text-primary" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Total Requests</p>
                <h3 className="text-3xl font-bold mt-1">{totalRequestsCount}</h3>
              </div>
            </CardContent>
          </Card>
          
          <Card 
            className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm hover:shadow-md transition-shadow cursor-pointer hover:border-green-500/50"
            onClick={() => setStatusFilter("Approved")}
          >
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-green-500/10 flex items-center justify-center">
                <CalendarDays className="w-6 h-6 text-green-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Approved</p>
                <h3 className="text-3xl font-bold mt-1 text-green-600 dark:text-green-400">
                  {approvedCount}
                </h3>
              </div>
            </CardContent>
          </Card>

          <Card 
            className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm hover:shadow-md transition-shadow cursor-pointer hover:border-red-500/50"
            onClick={() => setStatusFilter("Rejected")}
          >
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-red-500/10 flex items-center justify-center">
                <XCircle className="w-6 h-6 text-red-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Rejected</p>
                <h3 className="text-3xl font-bold mt-1 text-red-600 dark:text-red-400">
                  {rejectedCount}
                </h3>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-orange-500/10 flex items-center justify-center">
                <CalendarDays className="w-6 h-6 text-orange-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Total Leave Days</p>
                <h3 className="text-3xl font-bold mt-1 text-orange-600 dark:text-orange-400">
                  {formatLeaveBalance(totalLeaveDays)}
                </h3>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
          <CardHeader className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <CardTitle className="text-lg">Leave Utilisation Log</CardTitle>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-foreground" />
              <Input
                placeholder="Search name, ID, or branch..."
                className="pl-8"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
                {searchQuery && (
                  <button 
                    onClick={() => setSearchQuery('')} 
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
            </div>
            </CardHeader>
          <CardContent>
            {loading ? (
              <div className="rounded-md border">
                <Table>
                  <TableBody>
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <TableRow key={idx}>
                        <TableCell><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                        <TableCell><Skeleton className={`h-4 ${idx % 2 === 0 ? "w-36" : "w-28"} rounded`} /></TableCell>
                        <TableCell><Skeleton className="h-3.5 w-14 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-3.5 w-28 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-4 w-8 rounded" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="rounded-md border overflow-hidden">
                <Table ref={tableRef} wrapperClassName="max-h-[380px] custom-scrollbar">
                  <TableHeader className="bg-card sticky top-0 z-10">
                    <TableRow>
                      <TableHead className="w-[120px]">Date Submitted</TableHead>
                      <TableHead>Employee</TableHead>
                      <TableHead>Branch</TableHead>
                      <TableHead>Leave Type</TableHead>
                      <TableHead>Start Date</TableHead>
                      <TableHead>End Date</TableHead>
                      <TableHead>Days</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredList.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-8 text-foreground">
                          No leave records found for this {viewType}.
                        </TableCell>
                      </TableRow>
                    ) : (
                      pagedList.map((req, idx) => (
                        <TableRow key={idx}>
                          <TableCell className="font-medium">
                            {formatDate(req.created_at || req.submitted_at) || "-"}
                          </TableCell>
                          <TableCell className="font-medium whitespace-nowrap" title={req.full_name || req.user_id}>
                            {req.full_name || req.user_id}
                          </TableCell>
                          <TableCell>{req.branch || "HQ"}</TableCell>
                          <TableCell>{req.leave_type}</TableCell>
                          <TableCell>{formatDate(req.start_date)}</TableCell>
                          <TableCell>{formatDate(req.end_date)}</TableCell>
                          <TableCell>
                            <div className="inline-flex flex-col items-start gap-0.5">
                              <span className="font-bold">{formatLeaveBalance(req.days)}</span>
                              {getCompactSessionBadge(req) && (
                                <span className="px-1.5 py-0 rounded bg-[#942392]/10 text-[#942392] text-[8px] font-black uppercase tracking-wider">
                                  {getCompactSessionBadge(req)}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <span className={`inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap ${
                              req.status === 'Approved' ? 'bg-green-50 text-green-600 border-green-200 dark:bg-green-500/10 dark:border-green-500/20' :
                              req.status === 'Rejected' ? 'bg-red-50 text-red-600 border-red-200 dark:bg-red-500/10 dark:border-red-500/20' :
                              'bg-yellow-50 text-yellow-600 border-yellow-200 dark:bg-yellow-500/10 dark:border-yellow-500/20'
                            }`}>
                              {req.status}
                            </span>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>

          {!loading && filteredList.length > 0 && (
            <TablePagination
              currentPage={currentPage}
              totalItems={filteredList.length}
              pageSize={pageSize}
              pageSizeOptions={viewType === "year" ? [100, 300, 500] : [10, 25, 50, 100]}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              tableRef={tableRef}
            />
          )}
        </Card>

      </div>
    </div>
  );
}


