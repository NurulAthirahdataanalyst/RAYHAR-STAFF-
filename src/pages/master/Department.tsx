import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Building2, Users, Loader2, Trash2, Search, Plus , X, ArrowLeft } from "lucide-react";
import { useRole } from "@/contexts/RoleContext";
import { useNavigate } from "react-router-dom";
import { API_BASE_URL } from "@/config/api";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import { toast } from "sonner";
import PageActions from "@/components/layout/PageActions";
import { DeleteConfirmDialog } from "@/components/shared/DeleteConfirmDialog";

export default function Department() {
  const { role, userBranch } = useRole();
  const { activeCompany } = useCompany();
  const navigate = useNavigate();
  const [employees, setEmployees] = useState<any[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [deptToDelete, setDeptToDelete] = useState<string | null>(null);
  const [deletingDept, setDeletingDept] = useState(false);
  const [deleteDeptError, setDeleteDeptError] = useState<string | null>(null);

  useEffect(() => {
    const fetchAll = async () => {
      setLoading(true);
      await fetchDepartments();
      await fetchEmployees();
      setLoading(false);
    };
    fetchAll();
  }, [role, userBranch, activeCompany?.id]);

  const fetchDepartments = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/departments?company_id=${activeCompany?.id || 1}`);
      const data = await response.json();
      if (data.success) {
        setDepartments(data.departments.map((d: any) => d.name));
      }
    } catch (error) {
      console.error("Error fetching departments:", error);
    }
  };

  const handleDeleteDepartment = (e: React.MouseEvent, deptName: string) => {
    e.stopPropagation();
    setDeleteDeptError(null);
    setDeptToDelete(deptName);
  };

  const confirmDeleteDepartment = async () => {
    if (!deptToDelete) return;
    setDeletingDept(true);
    setDeleteDeptError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/departments/${encodeURIComponent(deptToDelete)}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        toast.success("Department deleted successfully");
        setDeptToDelete(null);
        fetchDepartments();
      } else {
        const msg = data.error || "Failed to delete department";
        setDeleteDeptError(msg);
        toast.error(msg);
      }
    } catch (err) {
      setDeleteDeptError("Server error while deleting department.");
      toast.error("Server error");
    } finally {
      setDeletingDept(false);
    }
  };

  const isHeadOfDepartment = (emp: any): boolean => {
    if (!emp) return false;
    const r = (emp.role || "").toLowerCase().trim();
    const rn = (emp.role_name || "").toLowerCase().trim();
    const pos = (emp.position || "").toLowerCase().trim();
    const cleaned = r.replace(/[\s_-]+/g, "");
    const cleanedRn = rn.replace(/[\s_-]+/g, "");
    return (
      cleaned === "headofdepartment" ||
      cleaned === "hod" ||
      cleanedRn === "headofdepartment" ||
      cleanedRn === "hod" ||
      r === "head_of_department" ||
      rn === "head of department" ||
      pos === "head of department"
    );
  };

  const isActiveEmployee = (emp: any): boolean => {
    return (emp?.status || "").toLowerCase() === "active";
  };

  const fetchEmployees = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/employees?company_id=${activeCompany?.id || 1}`);
      const data = await response.json();

      if (response.ok && data.success) {
        setEmployees(data.employees || []);
      }
    } catch (error) {
      console.error("Error fetching employees:", error);
    }
  };

  const getDepartmentStats = (deptName: string) => {
    const deptEmployees = employees.filter(e => {
      if (!e.department) return false;
      const normEmpDept = e.department.toLowerCase().replace(/\bdepartment\b/g, '').trim();
      const normDeptName = deptName.toLowerCase().replace(/\bdepartment\b/g, '').trim();
      return normEmpDept === normDeptName || e.department.trim().toLowerCase() === deptName.trim().toLowerCase();
    });
    
    return {
      count: deptEmployees.length,
      active: deptEmployees.filter(e => isActiveEmployee(e)).length,
      hods: deptEmployees.filter(e => isHeadOfDepartment(e) && isActiveEmployee(e))
    };
  };

  const deptArray = departments.map((dept) => {
    const stats = getDepartmentStats(dept);
    return {
      department: dept,
      headcount: stats.count,
      active: stats.active,
      hods: stats.hods,
    };
  });

  const filteredList = deptArray.filter((e) =>
    e.department.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const totalActiveInDepartments = deptArray.reduce((sum, d) => sum + d.active, 0);

  return (
    <div className="space-y-4 sm:space-y-4 animate-in fade-in duration-500">

        <div className="mb-2 flex items-center justify-between">
          <Button
            variant="ghost"
            size="sm"
            className="mb-1 gap-2 px-0 text-foreground hover:bg-transparent hover:text-[#942392] transition-colors touch-target"
            onClick={() => navigate("/master")}
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="text-[10px] font-bold uppercase tracking-widest">
              Back to Employee Management
            </span>
          </Button>

          {role === "hr_admin" && ( <Button
            onClick={() => navigate("/settings?tab=department")}
            className="h-10 px-4 rounded-xl bg-[#942392] text-white hover:bg-[#942392]/95 font-black text-xs uppercase tracking-wider shadow-md transition-all whitespace-nowrap flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add New Department</span>
          </Button> )}
        </div>

      {loading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
          <Card className="border-none shadow-sm overflow-hidden bg-card/60 backdrop-blur-md p-4 space-y-3">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between py-3 border-b border-border/50">
                <div className="w-48 shrink-0"><Skeleton className={`h-4 ${idx % 2 === 0 ? "w-44" : "w-32"} rounded`} /></div>
                <Skeleton className="h-5 w-16 rounded-full" />
                <Skeleton className="h-7 w-20 rounded-lg" />
              </div>
            ))}
          </Card>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 mb-6">
            {/* KPI Card 1: Total Departments */}
            <div className="relative overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 sm:p-6 flex items-center hover:shadow-md transition-all">
              {/* Left vertical colored accent bar */}
              <div className="absolute left-0 top-0 bottom-0 w-2 bg-[#942392] rounded-l-2xl" />

              {/* Icon on left */}
              <div className="pl-3 pr-4 sm:pr-6 flex items-center justify-center shrink-0">
                <Building2 className="w-10 h-10 sm:w-11 sm:h-11 text-[#942392]" strokeWidth={2.2} />
              </div>

              {/* Vertical divider */}
              <div className="h-11 sm:h-12 w-[1px] bg-slate-200 dark:bg-slate-700 mr-5 sm:mr-6 shrink-0" />

              {/* Right: Label & Number */}
              <div className="flex flex-col min-w-0">
                <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
                  Total Departments
                </span>
                <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight mt-0.5">
                  {departments.length}
                </span>
              </div>
            </div>

            {/* KPI Card 2: Total Active Employees */}
            <div className="relative overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 sm:p-6 flex items-center hover:shadow-md transition-all">
              {/* Left vertical colored accent bar */}
              <div className="absolute left-0 top-0 bottom-0 w-2 bg-emerald-500 rounded-l-2xl" />

              {/* Icon on left */}
              <div className="pl-3 pr-4 sm:pr-6 flex items-center justify-center shrink-0">
                <Users className="w-10 h-10 sm:w-11 sm:h-11 text-emerald-500" strokeWidth={2.2} />
              </div>

              {/* Vertical divider */}
              <div className="h-11 sm:h-12 w-[1px] bg-slate-200 dark:bg-slate-700 mr-5 sm:mr-6 shrink-0" />

              {/* Right: Label & Number */}
              <div className="flex flex-col min-w-0">
                <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
                  Total Active Employees
                </span>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                    {totalActiveInDepartments}
                  </span>
                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                    in departments
                  </span>
                </div>
              </div>
            </div>
          </div>

          <Card className="border-border shadow-sm overflow-hidden bg-card/60 backdrop-blur-md">
            <CardHeader className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-border/50 bg-muted/20 pb-4">
              <CardTitle>Department Statistics</CardTitle>
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-foreground" />
                <Input
                  placeholder="Search department..."
                  className="pl-8 bg-background"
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
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/30">
                    <TableRow>
                      <TableHead className="py-4 pl-6">Department</TableHead>
                      <TableHead>Head of Department</TableHead>
                      <TableHead className="text-center">Total Headcount</TableHead>
                      <TableHead className="text-center">Active Employees</TableHead>
                      <TableHead className="text-right pr-6">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredList.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-12 text-foreground">
                          <div className="flex flex-col items-center gap-2">
                            <Building2 className="w-8 h-8 text-foreground/50" />
                            <p>No department records found.</p>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredList.map((req, idx) => (
                        <TableRow 
                          key={idx} 
                          className="cursor-pointer hover:bg-muted/50 transition-colors group"
                          onClick={() => navigate(`/master/department/${encodeURIComponent(req.department)}`)}
                        >
                          <TableCell className="py-4 pl-6 font-medium">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary group-hover:scale-110 transition-transform">
                                <Building2 className="w-4 h-4" />
                              </div>
                              {req.department}
                            </div>
                          </TableCell>
                          <TableCell>
                            {req.hods.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {req.hods.map((hod: any) => (
                                  <span key={hod.user_id} className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-bold uppercase rounded-full border-[1.5px] whitespace-nowrap bg-[#942392]/5 text-[#942392] border-[#942392]/20 dark:bg-[#942392]/10 dark:border-[#942392]/20">
                                    {hod.full_name || "Unknown HOD"}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-sm italic text-foreground">Not assigned</span>
                            )}
                          </TableCell>
                          <TableCell className="text-center font-semibold">
                            {req.headcount}
                          </TableCell>
                          <TableCell className="text-center">
                            <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-bold uppercase rounded-full border-[1.5px] whitespace-nowrap bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/20">
                              {req.active} Active
                            </span>
                          </TableCell>
                          <TableCell className="text-right pr-6">
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="w-8 h-8 shrink-0 hover:bg-rose-500/10 hover:text-rose-500 text-foreground opacity-0 group-hover:opacity-100 transition-opacity"
                              onClick={(e) => handleDeleteDepartment(e, req.department)}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <DeleteConfirmDialog
        open={!!deptToDelete}
        onOpenChange={(open) => {
          if (!open) {
            setDeptToDelete(null);
            setDeleteDeptError(null);
          }
        }}
        title="Delete Department?"
        description="Are you sure you want to permanently delete this department?"
        itemLabel={deptToDelete || ""}
        warningMessage="This action is permanent and cannot be undone. Departments can only be deleted when no active employees are assigned to them."
        confirmButtonLabel="Delete Department"
        isDeleting={deletingDept}
        error={deleteDeptError}
        onConfirm={confirmDeleteDepartment}
      />
    </div>
  );
}


