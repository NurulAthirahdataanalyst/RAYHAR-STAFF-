import { useRole } from "@/contexts/RoleContext";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import { multiCompanyApi } from "@/modules/multi-company/services/multiCompanyApi";
import type { CompanyBranch, CompanyDepartment } from "@/modules/multi-company/types/multiCompany.types";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { API_BASE_URL } from "@/config/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2, Building2, Users } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ExportDropdown } from "@/components/shared/ExportDropdown";
import PageActions from "@/components/layout/PageActions";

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

export default function DepartmentReports() {
  const { role, userBranch, userDepartment, scopeType } = useRole();
  const { activeCompany } = useCompany();
  const isSubsidiary = activeCompany?.company_type === "subsidiary";
  const navigate = useNavigate();
  const isOwnDataOnly = (role || "").toLowerCase().trim() === "employee" || (scopeType || "").toLowerCase().includes("own") || (scopeType || "").toLowerCase().includes("self");
  const [loading, setLoading] = useState(true);
  const [employees, setEmployees] = useState<any[]>([]);
  const [companyBranches, setCompanyBranches] = useState<CompanyBranch[]>([]);
  const [companyDepartments, setCompanyDepartments] = useState<CompanyDepartment[]>([]);
  const [selectedBranch, setSelectedBranch] = useState("All");
  const [selectedDept, setSelectedDept] = useState("All");

  const isDepartmentScoped = scopeType === "Department Data Only" || (!scopeType && (role === "head_of_department" || role === "hod"));
  const isBranchScoped = scopeType === "Branch Data Only" || (!scopeType && role === "branch_leader");

  useEffect(() => {
    if (isDepartmentScoped || isBranchScoped || isOwnDataOnly) {
      navigate("/reports/attendance", { replace: true });
    }
  }, [isDepartmentScoped, isBranchScoped, isOwnDataOnly, navigate]);

  useEffect(() => {
    if (isDepartmentScoped || isBranchScoped || isOwnDataOnly) return;
    setSelectedBranch("All");
    setSelectedDept("All");
    fetchData();
  }, [isDepartmentScoped, isBranchScoped, isOwnDataOnly, userBranch, userDepartment, activeCompany?.id]);

  // Lock the internal states to match user's branch/dept for scoped roles
  useEffect(() => {
    if (isBranchScoped && userBranch) {
      setSelectedBranch(userBranch);
    }
    if (isDepartmentScoped && userDepartment) {
      setSelectedDept(userDepartment);
    }
  }, [isBranchScoped, isDepartmentScoped, userBranch, userDepartment]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const companyId = activeCompany?.id || 1;
      const params = new URLSearchParams({
        role: role || "",
        branch: userBranch || "",
        department: userDepartment || "",
        status: "Active",
      });

      const [empResult, branchResult, deptResult] = await Promise.allSettled([
        fetch(`${API_BASE_URL}/api/employees?${params}`).then((r) => r.json()),
        multiCompanyApi.getCompanyBranches(companyId),
        multiCompanyApi.getCompanyDepartments(companyId),
      ]);

      if (empResult.status === "fulfilled" && empResult.value?.success) {
        setEmployees(empResult.value.employees || []);
      } else {
        setEmployees([]);
      }

      if (branchResult.status === "fulfilled" && Array.isArray(branchResult.value)) {
        setCompanyBranches(branchResult.value);
      } else {
        setCompanyBranches([]);
      }

      if (deptResult.status === "fulfilled" && Array.isArray(deptResult.value)) {
        setCompanyDepartments(deptResult.value);
      } else {
        setCompanyDepartments([]);
      }
    } catch (error) {
      console.error("Error fetching department report:", error);
    } finally {
      setLoading(false);
    }
  };

  const isInvalidDepartment = (dept?: string | null) => {
    if (!dept) return true;
    const trimmed = dept.trim();
    return (
      trimmed === "" ||
      trimmed === "--" ||
      trimmed === "-" ||
      trimmed.toLowerCase() === "general" ||
      trimmed.toLowerCase() === "null" ||
      trimmed.toLowerCase() === "undefined"
    );
  };

  // Merge hardcoded names with dynamically registered company branches
  const branchNameLookup: Record<string, string> = { ...BRANCH_NAMES };
  companyBranches.forEach((b) => {
    const code = (b.code || "").trim();
    const name = (b.name || b.branch || "").trim();
    if (code && name) {
      branchNameLookup[code] = name;
    }
  });

  // Get unique branches and departments for dropdown filters
  // Include registered master records so new companies/branches/departments always appear even with 0 employees
  const branchCodeMap = new Map<string, string>();
  companyBranches.forEach((b) => {
    const code = (b.code || "").trim();
    if (code && !branchCodeMap.has(code.toUpperCase())) {
      branchCodeMap.set(code.toUpperCase(), code);
    }
  });
  employees.forEach((e) => {
    const code = (e.branch || "HQ").trim();
    if (code && !branchCodeMap.has(code.toUpperCase())) {
      branchCodeMap.set(code.toUpperCase(), code);
    }
  });
  const branches = ["All", ...Array.from(branchCodeMap.values())];

  const deptNameMap = new Map<string, string>();
  companyDepartments.forEach((d) => {
    const name = (d.name || "").trim();
    if (!isInvalidDepartment(name) && !deptNameMap.has(name.toUpperCase())) {
      deptNameMap.set(name.toUpperCase(), name);
    }
  });
  employees.forEach((e) => {
    const name = (e.department || "").trim();
    if (!isInvalidDepartment(name) && !deptNameMap.has(name.toUpperCase())) {
      deptNameMap.set(name.toUpperCase(), name);
    }
  });
  const departments = ["All", ...Array.from(deptNameMap.values())];

  // Filter employees based on selected dropdown options
  const filteredEmployees = employees.filter(e => {
    const matchesBranch = selectedBranch === "All" || (e.branch || 'HQ') === selectedBranch;
    const matchesDept = selectedDept === "All" || (e.department || '').trim().toUpperCase() === selectedDept.toUpperCase();
    return matchesBranch && matchesDept;
  });

  // Group by department using registered departments + filtered employees (exclude invalid department like '--')
  // Main company shows HQ departments; subsidiary companies show all departments across branches
  const deptMap: Record<string, { label: string; headcount: number; active: number }> = Object.create(null);
  companyDepartments.forEach((d) => {
    const deptName = (d.name || "").trim();
    if (isInvalidDepartment(deptName)) return;
    if (selectedDept !== "All" && deptName.toUpperCase() !== selectedDept.toUpperCase()) return;
    const key = deptName.toUpperCase();
    if (!deptMap[key]) {
      deptMap[key] = { label: deptName, headcount: 0, active: 0 };
    }
  });
  filteredEmployees.forEach(e => {
    const branch = e.branch || 'HQ';
    if (!isSubsidiary && branch !== 'HQ') return;

    const deptName = (e.department || '').trim();
    if (isInvalidDepartment(deptName)) return;

    const key = deptName.toUpperCase();
    if (!deptMap[key]) {
      deptMap[key] = { label: deptName, headcount: 0, active: 0 };
    }
    deptMap[key].headcount += 1;
    if (e.status !== 'Inactive') {
      deptMap[key].active += 1;
    }
  });

  const deptStatsList = Object.values(deptMap).map((stats) => ({
    department: stats.label,
    branch: isSubsidiary ? 'All' : 'HQ',
    headcount: stats.headcount,
    active: stats.active
  }));

  // Aggregate branch list by registered branches + filtered employees
  const branchMap: Record<string, { label: string; headcount: number; active: number }> = Object.create(null);
  companyBranches.forEach((b) => {
    const code = (b.code || "").trim();
    if (!code) return;
    if (!isSubsidiary && code.toUpperCase() === "HQ") return;
    if (selectedBranch !== "All" && code.toUpperCase() !== selectedBranch.toUpperCase()) return;
    const key = code.toUpperCase();
    if (!branchMap[key]) {
      branchMap[key] = { label: code, headcount: 0, active: 0 };
    }
  });
  (isSubsidiary ? filteredEmployees : filteredEmployees.filter(e => (e.branch || 'HQ') !== 'HQ')).forEach(e => {
    const b = (e.branch || 'HQ').trim();
    const key = b.toUpperCase();
    if (!branchMap[key]) {
      branchMap[key] = { label: b, headcount: 0, active: 0 };
    }
    branchMap[key].headcount += 1;
    if (e.status !== 'Inactive') {
      branchMap[key].active += 1;
    }
  });
  
  const branchList = Object.values(branchMap).map((stats) => ({
    branch: stats.label,
    headcount: stats.headcount,
    active: stats.active
  }));

  const handleExportCSV = () => {
    const headers = ["Department", "Branch", "Total Headcount", "Active Employees"];
    const rows = [
      ...deptStatsList.map(a => [
        `"${(a.department || '').replace(/"/g, '""')}"`,
        `"${a.branch}"`,
        a.headcount,
        a.active
      ]),
      ...branchList.map(b => [
        `"-"`,
        `"${(b.branch || '').replace(/"/g, '""')}"`,
        b.headcount,
        b.active
      ])
    ];

    const csvContent = "\ufeff" + [
      headers.join(","),
      ...rows.map(row => row.join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `department_branch_report.csv`);
    link.style.visibility = 'hidden';
    link.click();
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Filters injected into the global page header (top-right) */}
      <PageActions>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="flex items-center gap-1.5 w-[calc(50%-0.25rem)] sm:w-auto shrink-0">
            <span className="text-xs font-semibold text-foreground uppercase tracking-wider hidden sm:inline">Branch:</span>
            {role === "branch_leader" ? (
              <div className="h-9 px-3 w-full sm:w-auto bg-slate-100 dark:bg-slate-800 rounded-md flex items-center border border-slate-200 dark:border-slate-700">
                <span className="uppercase text-xs font-bold text-slate-500 dark:text-slate-400">
                  {userBranch || "ALL"}
                </span>
              </div>
            ) : (
              <Select value={selectedBranch} onValueChange={setSelectedBranch}>
                <SelectTrigger className="w-full sm:w-[175px] h-9 bg-white dark:bg-slate-950">
                  <SelectValue placeholder="All Branches" />
                </SelectTrigger>
                <SelectContent>
                  {branches.map(b => (
                    <SelectItem key={b} value={b} className="text-xs">
                      {b === "All" ? "All Branches" : (branchNameLookup[b] ? `${b} - ${toProperCase(branchNameLookup[b])}` : b)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {role !== "branch_leader" && (
            <div className="flex items-center gap-1.5 w-[calc(50%-0.25rem)] sm:w-auto shrink-0">
              <span className="text-xs font-semibold text-foreground uppercase tracking-wider hidden sm:inline">Dept:</span>
              {role === "head_of_department" || role === "hod" ? (
                <div className="h-9 px-3 w-full sm:w-auto bg-slate-100 dark:bg-slate-800 rounded-md flex items-center border border-slate-200 dark:border-slate-700">
                  <span className="uppercase text-xs font-bold text-slate-500 dark:text-slate-400">
                    {userDepartment || "ALL"}
                  </span>
                </div>
              ) : (
                <Select value={selectedDept} onValueChange={setSelectedDept}>
                  <SelectTrigger className="w-full sm:w-[155px] h-9 bg-white dark:bg-slate-950">
                    <SelectValue placeholder="All Departments" />
                  </SelectTrigger>
                  <SelectContent>
                    {departments.map(d => (
                      <SelectItem key={d} value={d} className="uppercase text-xs">
                        {d === "All" ? "All Departments" : d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          <div className="shrink-0 ml-auto sm:ml-0">
            <ExportDropdown onExportCSV={handleExportCSV} />
          </div>
        </div>
      </PageActions>

      <div className="w-full py-6">
        {/* KPI Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4 mb-6">
          <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                <Building2 className="w-6 h-6 text-primary" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Total Department</p>
                <h3 className="text-3xl font-bold mt-1">{deptStatsList.length}</h3>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-blue-500/10 flex items-center justify-center shrink-0">
                <Building2 className="w-6 h-6 text-blue-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Total Branch</p>
                <h3 className="text-3xl font-bold mt-1">{branchList.length}</h3>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-green-500/10 flex items-center justify-center shrink-0">
                <Users className="w-6 h-6 text-green-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Total Employees (Dept &amp; Branch)</p>
                <h3 className="text-3xl font-bold mt-1 text-green-600 dark:text-green-400">
                  {filteredEmployees.length}
                </h3>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-purple-500/10 flex items-center justify-center shrink-0">
                <Users className="w-6 h-6 text-purple-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Total Employees (Department)</p>
                <h3 className="text-3xl font-bold mt-1 text-purple-600 dark:text-purple-400">
                  {deptStatsList.reduce((sum, item) => sum + item.headcount, 0)}
                </h3>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
            <CardContent className="p-6 flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-orange-500/10 flex items-center justify-center shrink-0">
                <Users className="w-6 h-6 text-orange-500" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">Total Employees (All Branch)</p>
                <h3 className="text-3xl font-bold mt-1 text-orange-600 dark:text-orange-400">
                  {branchList.reduce((sum, item) => sum + item.headcount, 0)}
                </h3>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Tables */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
            <CardHeader>
              <CardTitle>
                {isSubsidiary ? "Department Statistics" : "Department Statistics (HQ)"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="space-y-3 py-2">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <div key={idx} className="flex items-center justify-between p-3 border-b border-border/50">
                      <div className="w-40 shrink-0"><Skeleton className={`h-4 ${idx % 2 === 0 ? "w-36" : "w-28"} rounded`} /></div>
                      <Skeleton className="h-4 w-10 rounded" />
                      <Skeleton className="h-4 w-10 rounded" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border overflow-hidden">
                  <Table wrapperClassName="max-h-[340px] custom-scrollbar">
                    <TableHeader className="bg-card sticky top-0 z-10">
                      <TableRow>
                        <TableHead>Department</TableHead>
                        <TableHead>Total Headcount</TableHead>
                        <TableHead>Active Employees</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {deptStatsList.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={3} className="text-center py-8 text-foreground">
                            No departments found.
                          </TableCell>
                        </TableRow>
                      ) : (
                        deptStatsList.map((req, idx) => (
                          <TableRow key={idx}>
                            <TableCell className="font-medium text-sm font-semibold text-slate-800 dark:text-slate-200 uppercase">{req.department}</TableCell>
                            <TableCell>{req.headcount}</TableCell>
                            <TableCell>{req.active}</TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border border-gray-200 dark:border-slate-800 rounded-xl shadow-sm">
            <CardHeader>
              <CardTitle>Branch Statistics</CardTitle>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="space-y-3 py-2">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <div key={idx} className="flex items-center justify-between p-3 border-b border-border/50">
                      <div className="w-40 shrink-0"><Skeleton className={`h-4 ${idx % 2 === 0 ? "w-36" : "w-28"} rounded`} /></div>
                      <Skeleton className="h-4 w-10 rounded" />
                      <Skeleton className="h-4 w-10 rounded" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border overflow-hidden">
                  <Table wrapperClassName="max-h-[340px] custom-scrollbar">
                    <TableHeader className="bg-card sticky top-0 z-10">
                      <TableRow>
                        <TableHead>Branch</TableHead>
                        <TableHead>Total Headcount</TableHead>
                        <TableHead>Active Employees</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {branchList.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={3} className="text-center py-8 text-foreground">
                            No branches found.
                          </TableCell>
                        </TableRow>
                      ) : (
                        branchList.map((req, idx) => (
                          <TableRow key={idx}>
                            <TableCell className="font-medium text-sm font-semibold text-slate-800 dark:text-slate-200 uppercase">{req.branch}</TableCell>
                            <TableCell>{req.headcount}</TableCell>
                            <TableCell>{req.active}</TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

      </div>
    </div>
  );
}
