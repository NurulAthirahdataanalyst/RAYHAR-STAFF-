import React, { useEffect, useState } from "react";
import { format } from "date-fns";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MapPin, Calendar, CheckCircle2, XCircle, Search, Loader2, Plus, Edit, Trash2, Clock, X, ChevronLeft, ChevronRight, Briefcase } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { useRole } from "@/contexts/RoleContext";
import PageActions from "@/components/layout/PageActions";
import { DatePickerInput } from "@/components/shared/DatePickerInput";
import { DeleteConfirmDialog } from "@/components/shared/DeleteConfirmDialog";

interface TemporaryAssignment {
  id: number;
  user_id: number;
  name: string;
  department: string;
  assigned_department?: string;
  role: string;
  temp_branch: string;
  primary_branch?: string;
  start_date: string;
  end_date: string | null;
  status: string;
  employee?: string;
  computedStatus?: string;
  purpose?: string;
  remarks?: string;
  assigned_by?: string;
}

const API_BASE_URL = import.meta.env.VITE_API_URL || "https://attendance-system-gamma-jade.vercel.app";

// Convert any string to Proper Case (title case), e.g. "SEPANG" -> "Sepang"
function toProperCase(str: string): string {
  if (!str) return str;
  return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}


function statusBadge(status: string) {
  const baseClasses = "inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap";
  switch (status) {
    case "Active":    return <span className={`${baseClasses} bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/20`}>Active</span>;
    case "Upcoming":  return <span className={`${baseClasses} bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/20`}>Upcoming</span>;
    case "Completed": return <span className={`${baseClasses} bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-500/10 dark:border-slate-500/20`}>Completed</span>;
    case "Cancelled": return <span className={`${baseClasses} bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-500/10 dark:border-rose-500/20`}>Cancelled</span>;
    default:          return <span className={`${baseClasses} bg-slate-50 text-slate-400 border-slate-200 dark:bg-slate-500/10 dark:border-slate-500/20`}>{status}</span>;
  }
}

const TemporaryAssignments = () => {
  const { role, userName, userBranch, userDepartment } = useRole();
  const isHRAdmin = role === "hr_admin";

  const [assignments, setAssignments] = useState<TemporaryAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [entriesPerPage, setEntriesPerPage] = useState(10);

  const [selectedAssignment, setSelectedAssignment] = useState<TemporaryAssignment | null>(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);

  // Modal State
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignForm, setAssignForm] = useState({ user_id: "", location: "", department: "", start_date: "", end_date: "", status: "Active", purpose: "", remarks: "", assigned_by: "" });
  const [submittingAssign, setSubmittingAssign] = useState(false);
  const [employees, setEmployees] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [employeeSearch, setEmployeeSearch] = useState("");
  

  const [editId, setEditId] = useState<number | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingAssignment, setDeletingAssignment] = useState<TemporaryAssignment | null>(null);
  const [isDeletingAssignment, setIsDeletingAssignment] = useState(false);
  const [deleteAssignmentError, setDeleteAssignmentError] = useState<string | null>(null);

  useEffect(() => {
    fetchAssignments();
    fetchDependencies();
    const handleRefresh = () => {
      fetchAssignments();
      fetchDependencies();
    };
    window.addEventListener('app:refresh', handleRefresh);
    window.addEventListener('rayhar_branches_updated', handleRefresh);
    return () => {
      window.removeEventListener('app:refresh', handleRefresh);
      window.removeEventListener('rayhar_branches_updated', handleRefresh);
    };
  }, []);

  const fetchAssignments = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/work-assignments-all`);
      const data = await res.json();
      if (data.success) {
        const todayStr = new Date().toISOString().split('T')[0];
        const mapped = data.assignments.map((a: any) => {
          let computed = a.status;
          if (computed === 'Active') {
            const start = a.start_date.split('T')[0];
            const end = a.end_date ? a.end_date.split('T')[0] : '2099-12-31';
            if (todayStr < start) computed = 'Upcoming';
            else if (todayStr > end) computed = 'Completed';
            else computed = 'Active';
          }
          return { ...a, computedStatus: computed };
        });
        setAssignments(mapped);
      }
    } catch (e) {
      console.error("Failed to fetch assignments", e);
    } finally {
      setLoading(false);
    }
  };

  const fetchDependencies = async () => {
    try {
      const [branchRes, empRes, deptRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/branches`),
        fetch(`${API_BASE_URL}/api/employees?role=hr_admin&branch=&status=Active`),
        fetch(`${API_BASE_URL}/api/departments`)
      ]);
      const branchData = await branchRes.json();
      const empData = await empRes.json();
      const deptData = await deptRes.json();
      if (branchData.success) setBranches(branchData.branches);
      if (empData.success) setEmployees(empData.employees);
      if (deptData.success) setDepartments(deptData.departments || []);
    } catch (e) {
      console.error("Failed to fetch dependencies", e);
    }
  };



  const handleAssignSubmit = async () => {
    if (!assignForm.user_id || !assignForm.location) {
      toast.error("Please select an employee and target branch.");
      return;
    }
    if (assignForm.start_date && assignForm.end_date && assignForm.end_date < assignForm.start_date) {
      toast.error("End Date must be equal to or later than Start Date");
      return;
    }
    setSubmittingAssign(true);
    try {
      const url = editId 
        ? `${API_BASE_URL}/api/work-assignments/${editId}`
        : `${API_BASE_URL}/api/work-assignments`;
      const method = editId ? "PUT" : "POST";

      const payload = {
        ...assignForm,
        assigned_by: assignForm.assigned_by || userName || "HR Admin"
      };

      const res = await fetch(url, {
        method: method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        toast.success(editId ? "Assignment updated successfully" : "Assignment created successfully");
        setShowAssignModal(false);
        fetchAssignments();
        setAssignForm({ user_id: "", location: "", department: "", start_date: "", end_date: "", status: "Active", purpose: "", remarks: "", assigned_by: "" });
        setEditId(null);
      } else {
        toast.error("Failed to save assignment");
      }
    } catch (error) {
      toast.error("Network error");
    } finally {
      setSubmittingAssign(false);
    }
  };

  const handleEditClick = (e: React.MouseEvent, assignment: TemporaryAssignment) => {
    e.stopPropagation();
    setAssignForm({
      user_id: assignment.user_id.toString(),
      location: assignment.temp_branch || "",
      department: (assignment as any).assigned_department || (assignment as any).department || "",
      start_date: assignment.start_date.split('T')[0],
      end_date: assignment.end_date ? assignment.end_date.split('T')[0] : "",
      status: assignment.status,
      purpose: (assignment as any).purpose || "",
      remarks: (assignment as any).remarks || "",
      assigned_by: assignment.assigned_by || userName || ""
    });
    setEditId(assignment.id);
    setShowAssignModal(true);
  };

  const handleDeleteClick = (e: React.MouseEvent, assignment: TemporaryAssignment) => {
    e.stopPropagation();
    setDeletingAssignment(assignment);
    setDeleteAssignmentError(null);
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    if (!deletingAssignment) return;
    setIsDeletingAssignment(true);
    setDeleteAssignmentError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/work-assignments/${deletingAssignment.id}`, {
        method: "DELETE"
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Temporary assignment for ${deletingAssignment.name} has been deleted successfully.`);
        setShowDeleteModal(false);
        setDeletingAssignment(null);
        fetchAssignments();
      } else {
        const msg = data.error || "Failed to delete assignment.";
        setDeleteAssignmentError(msg);
        toast.error(msg);
      }
    } catch (e) {
      setDeleteAssignmentError("Network error while deleting assignment.");
      toast.error("Network error.");
    } finally {
      setIsDeletingAssignment(false);
    }
  };

  const filteredAssignments = assignments.filter((a) => {
    const matchesSearch = a.name.toLowerCase().includes(search.toLowerCase()) || 
                          a.temp_branch.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === "all" || a.computedStatus === statusFilter;
    
    let matchesRole = true;
    if (role === "branch_leader") {
      matchesRole = a.primary_branch === userBranch;
    } else if (role === "head_of_department") {
      matchesRole = a.department === userDepartment;
    }
    
    return matchesSearch && matchesStatus && matchesRole;
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter]);

  const indexOfLastItem = currentPage * entriesPerPage;
  const indexOfFirstItem = indexOfLastItem - entriesPerPage;
  const currentAssignments = filteredAssignments.slice(indexOfFirstItem, indexOfLastItem);
  const totalPages = Math.ceil(filteredAssignments.length / entriesPerPage);

  const activeCount = filteredAssignments.filter(a => a.computedStatus === 'Active').length;
  const upcomingCount = filteredAssignments.filter(a => a.computedStatus === 'Upcoming').length;
  const completedCount = filteredAssignments.filter(a => a.computedStatus === 'Completed').length;

  return (

    <div className="space-y-6 w-full">
      {isHRAdmin && (
        <PageActions>
          <Button 
            onClick={() => {
              setEditId(null);
              setAssignForm({ user_id: "", location: "", department: "", start_date: "", end_date: "", status: "Active", purpose: "", remarks: "", assigned_by: userName || "" });
              setShowAssignModal(true);
            }}
            className="bg-[#a01497] hover:bg-[#850f7c] text-white font-bold whitespace-nowrap"
          >
            <Plus className="w-4 h-4 mr-2" />
            Assign Temporary Branch
          </Button>
        </PageActions>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        {/* KPI Card 1: Active Assignments */}
        <div className="ui-stat-card relative overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 sm:p-6 flex items-center">
          {/* Left vertical colored accent bar */}
          <div className="absolute left-0 top-0 bottom-0 w-2 bg-[#942392] rounded-l-2xl" />

          {/* Icon on left */}
          <div className="pl-3 pr-4 sm:pr-6 flex items-center justify-center shrink-0">
            <Briefcase className="w-10 h-10 sm:w-11 sm:h-11 text-[#942392]" strokeWidth={2.2} />
          </div>

          {/* Vertical divider */}
          <div className="h-11 sm:h-12 w-[1px] bg-slate-200 dark:bg-slate-700 mr-5 sm:mr-6 shrink-0" />

          {/* Right: Label & Number */}
          <div className="flex flex-col min-w-0">
            <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
              Active Assignments
            </span>
            <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight mt-0.5">
              {activeCount}
            </span>
          </div>
        </div>

        {/* KPI Card 2: Upcoming Assignments */}
        <div className="ui-stat-card relative overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 sm:p-6 flex items-center">
          {/* Left vertical colored accent bar */}
          <div className="absolute left-0 top-0 bottom-0 w-2 bg-amber-500 rounded-l-2xl" />

          {/* Icon on left */}
          <div className="pl-3 pr-4 sm:pr-6 flex items-center justify-center shrink-0">
            <Clock className="w-10 h-10 sm:w-11 sm:h-11 text-amber-500" strokeWidth={2.2} />
          </div>

          {/* Vertical divider */}
          <div className="h-11 sm:h-12 w-[1px] bg-slate-200 dark:bg-slate-700 mr-5 sm:mr-6 shrink-0" />

          {/* Right: Label & Number */}
          <div className="flex flex-col min-w-0">
            <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
              Upcoming Assignments
            </span>
            <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight mt-0.5">
              {upcomingCount}
            </span>
          </div>
        </div>

        {/* KPI Card 3: Completed Assignments */}
        <div className="ui-stat-card relative overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 sm:p-6 flex items-center">
          {/* Left vertical colored accent bar */}
          <div className="absolute left-0 top-0 bottom-0 w-2 bg-emerald-500 rounded-l-2xl" />

          {/* Icon on left */}
          <div className="pl-3 pr-4 sm:pr-6 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-10 h-10 sm:w-11 sm:h-11 text-emerald-500" strokeWidth={2.2} />
          </div>

          {/* Vertical divider */}
          <div className="h-11 sm:h-12 w-[1px] bg-slate-200 dark:bg-slate-700 mr-5 sm:mr-6 shrink-0" />

          {/* Right: Label & Number */}
          <div className="flex flex-col min-w-0">
            <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
              Completed Assignments
            </span>
            <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight mt-0.5">
              {completedCount}
            </span>
          </div>
        </div>
      </div>

      <Card className="no-card-anim border-none shadow-xl shadow-slate-200/40 dark:bg-slate-900/50 backdrop-blur-xl">
        <CardHeader className="space-y-0 flex flex-col items-start gap-4 border-b border-slate-100 dark:border-slate-800 pb-6">
          <div className="space-y-1 shrink-0">
            <CardTitle>Temporary Assignment History</CardTitle>
            <CardDescription>A complete log of employee branch reassignments.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto">
            <div className="relative flex-1 min-w-[160px] sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-foreground pointer-events-none" />
              <Input
                placeholder="Search employee or branch..."
                className="pl-9 pr-8 h-9 text-xs"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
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
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[130px] sm:w-[140px] shrink-0 h-9 text-xs">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="Active">Active</SelectItem>
                <SelectItem value="Completed">Completed</SelectItem>
                <SelectItem value="Cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader className="bg-slate-100 dark:bg-slate-800">
              <TableRow>
                <TableHead className="pl-6 w-[28%]">Employee</TableHead>
                <TableHead className="w-[22%]">Temporary Branch</TableHead>
                <TableHead className="w-[24%]">Duration</TableHead>
                <TableHead className="w-[13%] text-center">Status</TableHead>
                {isHRAdmin && <TableHead className="pr-6 w-[13%] text-center">Action</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <TableRow key={idx}>
                    <TableCell className="pl-6">
                      <div className="space-y-1.5 py-1">
                        <Skeleton className={`h-4 ${idx % 2 === 0 ? "w-40" : "w-32"} rounded`} />
                        <Skeleton className="h-3 w-24 rounded" />
                      </div>
                    </TableCell>
                    <TableCell>
                      <Skeleton className={`h-4 ${idx % 2 === 0 ? "w-28" : "w-24"} rounded`} />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-3.5 w-36 rounded" />
                    </TableCell>
                    <TableCell className="text-center">
                      <Skeleton className="h-6 w-20 rounded-full mx-auto" />
                    </TableCell>
                    {isHRAdmin && (
                      <TableCell className="pr-6 text-center">
                        <Skeleton className="h-7 w-16 rounded-lg mx-auto" />
                      </TableCell>
                    )}
                  </TableRow>
                ))
              ) : filteredAssignments.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={isHRAdmin ? 5 : 4} className="text-center py-10 text-foreground">
                    No assignments found.
                  </TableCell>
                </TableRow>
              ) : (
                currentAssignments.map((assignment) => (
                  <TableRow 
                    key={assignment.id} 
                    className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 cursor-pointer"
                    onClick={() => {
                      setSelectedAssignment(assignment);
                      setShowDetailsModal(true);
                    }}
                  >
                    <TableCell className="pl-6">
                      <div className="font-semibold">{assignment.name}</div>
                      <div className="text-xs text-foreground">
                        {assignment.primary_branch === 'HQ' 
                          ? `HQ • ${assignment.department}` 
                          : `${(assignment.role === "finance_manager" || assignment.role === "Finance Manager" || assignment.role === "operation_manager" ? "Operation Manager" : assignment.role === "hr_admin" ? "HR Admin" : assignment.role.replace(/_/g, ' ')).toUpperCase()} • ${assignment.primary_branch}`}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-purple-500" />
                        <span className="font-semibold">
                          {(() => {
                            const branchName = branches.find((b: any) => b.code === assignment.temp_branch)?.name;
                            return branchName ? `${assignment.temp_branch} - ${branchName}` : assignment.temp_branch;
                          })()}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2 text-sm">
                        <Calendar className="w-4 h-4 text-foreground" />
                        <span>
                          {format(new Date(assignment.start_date), "MMM d, yyyy")} -{" "}
                          {assignment.end_date ? format(new Date(assignment.end_date), "MMM d, yyyy") : "Ongoing"}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-center">
                      {statusBadge(assignment.computedStatus || assignment.status)}
                    </TableCell>
                    {isHRAdmin && (
                      <TableCell className="pr-6 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {assignment.computedStatus !== 'Completed' && assignment.computedStatus !== 'Cancelled' ? (
                            <>
                              <Button variant="ghost" size="icon" onClick={(e) => handleEditClick(e, assignment)} className="h-8 w-8 text-foreground hover:text-[#a01497]">
                                <Edit className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={(e) => handleDeleteClick(e, assignment)} className="h-8 w-8 text-foreground hover:text-red-600">
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </>
                          ) : (
                            <span className="text-xs text-muted-foreground select-none">—</span>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>

          {filteredAssignments.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-gray-100 dark:border-slate-800 gap-4 bg-slate-50/50 dark:bg-slate-900/50">
              <div className="flex items-center gap-4 text-[10px] font-bold text-foreground uppercase tracking-widest">
                <span>
                  TOTAL SHOWING {indexOfFirstItem + 1} TO {Math.min(indexOfLastItem, filteredAssignments.length)} OF {filteredAssignments.length} ENTRIES
                </span>
                <div className="flex items-center gap-2">
                  <span>Show</span>
                  <Select 
                    value={entriesPerPage.toString()} 
                    onValueChange={(val) => { setEntriesPerPage(Number(val)); setCurrentPage(1); }}
                  >
                    <SelectTrigger className="h-7 text-[10px] font-bold rounded border-border w-[60px]">
                      <SelectValue placeholder={entriesPerPage.toString()}>{entriesPerPage}</SelectValue>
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
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-[10px] font-bold rounded"
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  disabled={currentPage === 1}
                >
                  {"<"}
                </Button>
                <div className="flex items-center gap-1">
                  <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                    {currentPage} / {totalPages}
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-[10px] font-bold rounded"
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  disabled={currentPage === totalPages || totalPages === 0}
                >
                  {">"}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
    </Card>

      {/* ASSIGNMENT DIALOG */}
      <Dialog open={showAssignModal} onOpenChange={setShowAssignModal}>
        <DialogContent className="max-w-md p-0 overflow-hidden border-0 shadow-2xl rounded-2xl">
          <DialogHeader className="px-6 py-4 border-b border-[#851b83] bg-[#942392] shrink-0">
            <DialogTitle className="text-xl font-bold text-white">{editId ? "Edit Temporary Assignment" : "Temporary Branch Assignment"}</DialogTitle>
            <DialogDescription className="text-purple-200 text-sm">{editId ? "Update the employee's temporary branch assignment." : "Assign an employee to work at a different branch temporarily."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 p-6">
            <div>
              <Label className="text-xs font-semibold uppercase tracking-widest text-foreground">Employee</Label>
              <Select disabled={Boolean(editId)} value={assignForm.user_id} onValueChange={(val) => { if (!editId) { setAssignForm({...assignForm, user_id: val}); setEmployeeSearch(""); } }}>
                <SelectTrigger>
                  <SelectValue placeholder="Select Employee" />
                </SelectTrigger>
                <SelectContent className="max-h-[280px]">
                  {/* Search input inside dropdown */}
                  <div className="flex items-center border-b px-2 py-1.5 gap-1.5 sticky top-0 bg-white dark:bg-slate-950 z-10">
                    <Search className="w-3.5 h-3.5 text-foreground flex-shrink-0" />
                    <input
                      className="flex-1 text-sm bg-transparent outline-none placeholder:text-foreground"
                      placeholder="Search name..."
                      value={employeeSearch}
                      onChange={(e) => setEmployeeSearch(e.target.value)}
                      onKeyDown={(e) => e.stopPropagation()}
                    />
                    {employeeSearch && (
                      <button onClick={() => setEmployeeSearch("")} className="text-foreground hover:text-foreground">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {/* Filtered employee list */}
                  {(() => {
                    const filtered = employees.filter(e =>
                      e.user_id != null && String(e.user_id) !== "" &&
                      (!employeeSearch || e.full_name.toLowerCase().includes(employeeSearch.toLowerCase()))
                    );
                    if (filtered.length === 0) {
                      return <div className="px-3 py-4 text-sm text-foreground text-center">No employees found</div>;
                    }
                    return filtered.map(e => {
                      const uid = String(e.user_id);
                      const isActiveOutstation = assignments.some(a =>
                        String(a.user_id) === uid &&
                        a.computedStatus === 'Active'
                      );
                      return (
                        <SelectItem key={uid} value={uid}>
                          <span className="flex items-center gap-2 flex-wrap">
                            <span>{e.full_name} ({e.branch})</span>
                            {isActiveOutstation && (
                              <span className="[button_&]:hidden inline-flex items-center text-[10px] font-bold bg-amber-100 text-amber-700 border border-amber-300 px-1.5 py-0.5 rounded-full leading-none">
                                ⚡ Active Outstation
                              </span>
                            )}
                          </span>
                        </SelectItem>
                      );
                    });
                  })()}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs font-semibold uppercase tracking-widest text-foreground">Target Branch</Label>
              <Select disabled={Boolean(editId)} value={assignForm.location} onValueChange={(val) => { if (!editId) setAssignForm({...assignForm, location: val, department: ""}); }}>
                <SelectTrigger>
                  <SelectValue placeholder="Select Branch" />
                </SelectTrigger>
                <SelectContent className="max-h-[200px]">
                  {branches.filter(b => b.code != null && String(b.code) !== "").map(b => (
                    <SelectItem key={String(b.code)} value={String(b.code)}>{b.code} - {toProperCase(b.name)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {/* Department filter — shown only when HQ branch is selected */}
            {assignForm.location === "HQ" && (
              <div>
                <Label className="text-xs font-semibold uppercase tracking-widest text-foreground">Department</Label>
                <Select disabled={Boolean(editId)} value={assignForm.department || "all"} onValueChange={(val) => { if (!editId) setAssignForm({...assignForm, department: val === "all" ? "" : val}); }}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select Department (optional)" />
                  </SelectTrigger>
                  <SelectContent className="max-h-[200px]">
                    <SelectItem value="all">All Departments</SelectItem>
                    {departments.map((d: any) => (
                      <SelectItem key={d.id || d.name} value={d.name}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-semibold uppercase tracking-widest text-foreground mb-2 block">Start Date</Label>
                <DatePickerInput value={assignForm.start_date} onChange={(val) => setAssignForm({...assignForm, start_date: val, end_date: assignForm.end_date && val && assignForm.end_date < val ? "" : assignForm.end_date})} />
              </div>
              <div>
                <Label className="text-xs font-semibold uppercase tracking-widest text-foreground mb-2 block">End Date</Label>
                <DatePickerInput value={assignForm.end_date} minDate={assignForm.start_date || undefined} onChange={(val) => setAssignForm({...assignForm, end_date: val})} />
              </div>
            </div>
            <div>
              <Label className="text-xs font-semibold uppercase tracking-widest text-foreground mb-2 block">Assigned By (HR Admin)</Label>
              <Input 
                value={assignForm.assigned_by || userName || ""} 
                readOnly disabled className="bg-muted/50 cursor-not-allowed opacity-80"
                placeholder="HR Admin Full Name"
              />
            </div>
            <div className="flex gap-2 pt-2">
              <Button 
                variant="outline" 
                className="w-1/3 text-rose-500 border-rose-200 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                onClick={() => setAssignForm(prev => editId ? { ...prev, start_date: "", end_date: "", status: "Active", purpose: "", remarks: "" } : { user_id: "", location: "", department: "", start_date: "", end_date: "", status: "Active", purpose: "", remarks: "", assigned_by: userName || "" })}
              >
                Reset
              </Button>
              <Button className="w-full bg-[#942392] hover:bg-[#7a1b7a] text-white" disabled={submittingAssign} onClick={handleAssignSubmit}>
                {submittingAssign ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                {editId ? "Save Changes" : "Confirm Assignment"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Details Modal */}
      <Dialog open={showDetailsModal} onOpenChange={setShowDetailsModal}>
        <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-0 overflow-hidden border-0 shadow-2xl rounded-2xl">
          <DialogHeader className="px-6 py-4 border-b border-[#851b83] bg-[#942392] sticky top-0 z-10 shrink-0">
            <DialogTitle className="text-xl font-bold text-white">Temporary Assignment Details</DialogTitle>
          </DialogHeader>

          {selectedAssignment && (
            <div className="space-y-6 px-6 pb-6 pt-2 overflow-y-auto flex-1">
              {/* Employee Information */}
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2 mb-3">Employee Information</h3>
                <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                  <div>
                    <p className="text-xs text-foreground font-medium">Employee Name</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{selectedAssignment.name}</p>
                  </div>
                  <div>
                    <p className="text-xs text-foreground font-medium">Employee ID</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{selectedAssignment.user_id}</p>
                  </div>
                  <div>
                    <p className="text-xs text-foreground font-medium">Branch</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{(selectedAssignment as any).primary_branch || 'HQ'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-foreground font-medium">Department</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{selectedAssignment.department}</p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs text-foreground font-medium">Position</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{(selectedAssignment.role === "finance_manager" || selectedAssignment.role === "Finance Manager" || selectedAssignment.role === "operation_manager" ? "Operation Manager" : selectedAssignment.role === "hr_admin" ? "HR Admin" : selectedAssignment.role.replace(/_/g, ' ')).toUpperCase()}</p>
                  </div>
                </div>
              </div>

              {/* Assignment Information */}
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2 mb-3">Assignment Information</h3>
                <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                  <div className="col-span-2">
                    <p className="text-xs text-foreground font-medium">Assignment Title</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Temporary Branch Reassignment</p>
                  </div>
                  <div className={selectedAssignment.temp_branch === "HQ" ? "" : "col-span-2"}>
                    <p className="text-xs text-foreground font-medium">Assignment Location</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{selectedAssignment.temp_branch}</p>
                  </div>
                  {selectedAssignment.temp_branch === "HQ" && (
                    <div>
                      <p className="text-xs text-foreground font-medium">Department</p>
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                        {(selectedAssignment as any).assigned_department || (selectedAssignment as any).department || "Not specified"}
                      </p>
                    </div>
                  )}
                  <div>
                    <p className="text-xs text-foreground font-medium">Start Date</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{format(new Date(selectedAssignment.start_date), "dd/MM/yyyy")}</p>
                  </div>
                  <div>
                    <p className="text-xs text-foreground font-medium">End Date</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{selectedAssignment.end_date ? format(new Date(selectedAssignment.end_date), "dd/MM/yyyy") : "Ongoing"}</p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs text-foreground font-medium">Duration</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {selectedAssignment.end_date 
                        ? `${Math.ceil((new Date(selectedAssignment.end_date).getTime() - new Date(selectedAssignment.start_date).getTime()) / (1000 * 3600 * 24)) + 1} Day${(Math.ceil((new Date(selectedAssignment.end_date).getTime() - new Date(selectedAssignment.start_date).getTime()) / (1000 * 3600 * 24)) + 1) === 1 ? '' : 's'}`
                        : "Ongoing"}
                    </p>
                  </div>
                </div>
              </div>

              {/* Purpose & Details */}
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2 mb-3">Purpose & Details</h3>
                <div className="space-y-3">
                  <div>
                    <p className="text-xs text-foreground font-medium mb-1">Reason for Assignment</p>
                    <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded border border-slate-100 dark:border-slate-800 text-sm text-slate-600 dark:text-slate-300">
                      Not provided
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-foreground font-medium mb-1">Remarks</p>
                    <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded border border-slate-100 dark:border-slate-800 text-sm text-slate-600 dark:text-slate-300 min-h-[60px]">
                      Not provided
                    </div>
                  </div>
                </div>
              </div>

              {/* Approval Information */}
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2 mb-3">Approval Information</h3>
                <div className="grid grid-cols-3 gap-x-4 gap-y-3">
                  <div>
                    <p className="text-xs text-foreground font-medium">Assigned By</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{selectedAssignment.assigned_by || "HR Admin"}</p>
                  </div>
                  <div>
                    <p className="text-xs text-foreground font-medium">Date</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{format(new Date(selectedAssignment.start_date), "dd/MM/yyyy")}</p>
                  </div>
                  <div>
                    <p className="text-xs text-foreground font-medium">Status</p>
                    <div className="mt-1">
                      {statusBadge(selectedAssignment.computedStatus || selectedAssignment.status)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t pt-4 mt-6">
                <Button variant="outline" onClick={() => setShowDetailsModal(false)}>Close</Button>
                {isHRAdmin && selectedAssignment?.computedStatus !== "Completed" && selectedAssignment?.computedStatus !== "Cancelled" && ( <Button className="bg-[#a01497] hover:bg-[#850f7c] text-white" onClick={(e) => { setShowDetailsModal(false); handleEditClick(e as any, selectedAssignment); }}>Edit</Button> )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <DeleteConfirmDialog
        open={showDeleteModal}
        onOpenChange={(open) => {
          if (!open) {
            setShowDeleteModal(false);
            setDeletingAssignment(null);
            setDeleteAssignmentError(null);
          }
        }}
        title="Delete Temporary Assignment?"
        description="Are you sure you want to permanently delete this temporary assignment?"
        itemLabel={deletingAssignment?.name || ""}
        itemSubLabel={deletingAssignment?.temp_branch ? `Temporary Branch: ${deletingAssignment.temp_branch}` : undefined}
        warningMessage="This action is permanent and cannot be undone."
        confirmButtonLabel="Delete Assignment"
        isDeleting={isDeletingAssignment}
        error={deleteAssignmentError}
        onConfirm={confirmDelete}
      />
    </div>
  );
};

export default TemporaryAssignments;

