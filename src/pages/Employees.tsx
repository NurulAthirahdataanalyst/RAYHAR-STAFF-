import { sanitizeUrl, safeFileUrl, downloadUploadedFile, getMcAttachmentUrl, preloadImage, isPdfUrl } from '@/utils/security';
import { formatBranchName, toProperCase } from '@/utils/branchUtils';
import { useCompany } from '@/modules/multi-company/contexts/CompanyContext';
import { multiCompanyApi } from '@/modules/multi-company/services/multiCompanyApi';
import { useNavigate } from "react-router-dom";
import { MonthPicker } from '@/components/shared/MonthPicker';
import { TableScrollTopButton } from '@/components/shared/TableScrollTopButton';
import PageActions from '@/components/layout/PageActions';
import { useRole } from "@/contexts/RoleContext";
import { LeaveStatusDecisionBy } from "@/components/leave/ApprovalHistoryTimeline";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { 
  Search, 
  Loader2, 
  CalendarCheck, 
  TrendingUp, 
  Clock, 
  FileText, 
  Users,
  User,
  Briefcase,
  Building2,
  X,
  PhoneCall,
  Download,
  Printer,
    MapPin,
    Trash2,
    ArrowLeft, Plus,
  Eye,
  EyeOff,
  RotateCcw
} from 'lucide-react';
import { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { useReactToPrint } from "react-to-print";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger, PopoverAnchor } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { formatMyKad, parseMyKad, formatMalaysianPhone, formatDisplayDate, calculateWorkExperience, parseLocalDate, isFutureJoinDate } from "@/utils/mykadUtils";
import { Calendar } from "@/components/ui/calendar";
import { CalendarDays } from "lucide-react";
import { parseCutiGantiRows, getCleanReason } from "@/lib/leaveStorage";
import { API_BASE_URL } from "../config/api";
import { ExportDropdown } from "@/components/shared/ExportDropdown";
import { StaffProfileDialog } from "@/components/shared/StaffProfileDialog";

const BRANCH_NAMES: Record<string, string> = {
  HQ: "Rayhar HQ",
  KMM: "Kemaman",
  TGG: "Kuala Terengganu",
  CNH: "Cheneh",
  KBG: "Kuala Berang",
  DGN: "Dungun",
  JTH: "Jertih",
  KBR: "Kota Baru",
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
  SEP: "Sepang",
};

// Using toProperCase from @/utils/branchUtils

function getDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371e3;
  const p1 = lat1 * Math.PI/180;
  const p2 = lat2 * Math.PI/180;
  const dp = (lat2-lat1) * Math.PI/180;
  const dl = (lon2-lon1) * Math.PI/180;
  const a = Math.sin(dp/2)*Math.sin(dp/2) + Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)*Math.sin(dl/2);
  const c = 2*Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

function formatJoiningDate(dateVal?: string | Date | null): string {
  if (!dateVal) return "—";
  if (typeof dateVal === "string") {
    const trimmed = dateVal.trim();
    if (!trimmed || trimmed === "—" || trimmed === "-") return "—";
    const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (dateOnlyMatch && !trimmed.includes("T") && !trimmed.includes(" ")) {
      const year = parseInt(dateOnlyMatch[1], 10);
      const monthIndex = parseInt(dateOnlyMatch[2], 10) - 1;
      const day = parseInt(dateOnlyMatch[3], 10);
      const d = new Date(year, monthIndex, day);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
      }
    }
  }
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export default function Employees() {
  const navigate = useNavigate();

  const { activeCompany, companies } = useCompany();
  const { role, userBranch, userDepartment, scopeType, canEdit, hasPermission } = useRole();
  const isDepartmentScoped = scopeType === "Department Data Only" || (!scopeType && role === "head_of_department");
  const isBranchScoped = scopeType === "Branch Data Only" || (!scopeType && role === "branch_leader");
  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [workspaceEmployee, setWorkspaceEmployee] = useState<any>(null);
  const [userCompanyAssignments, setUserCompanyAssignments] = useState<any[]>([]);
  const [loadingWorkspaceModal, setLoadingWorkspaceModal] = useState(false);
  const [savingWorkspaceAccess, setSavingWorkspaceAccess] = useState(false);
  const canEditEmployees = role === "hr_admin" || role === "admin" || (canEdit("employee.directory") && role !== "branch_leader" && role !== "head_of_department");
  const canAccessMasterOverview = role === "hr_admin" || role === "managing_director" || role === "operation_manager" || hasPermission(["employee.department", "employee.role"]);
  const printRef = useRef<HTMLDivElement>(null);
  
  const handlePrint = useReactToPrint({
    contentRef: printRef,
  });
  const [search, setSearch] = useState("");
  const [empSearchOpen, setEmpSearchOpen] = useState(false);
  const [empSearchText, setEmpSearchText] = useState("");
  const [checkedEmployees, setCheckedEmployees] = useState<string[]>([]);
  const [selectedBranch, setSelectedBranch] = useState("All");
  const [selectedDepartment, setSelectedDepartment] = useState("All");
  const [selectedPosition, setSelectedPosition] = useState("All");
  const [selectedStatus, setSelectedStatus] = useState("Active");
  const [currentPage, setCurrentPage] = useState(1);
  const [entriesPerPage, setEntriesPerPage] = useState(10);
  const tableRef = useRef<HTMLTableElement>(null);
  const [dbEmployees, setDbEmployees] = useState<any[]>([]);
  const [temporaryStaff, setTemporaryStaff] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEmployee, setSelectedEmployee] = useState<any | null>(null);
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [employeeLeaves, setEmployeeLeaves] = useState<any[]>([]);
  const [viewLeaveStatus, setViewLeaveStatus] = useState<"Approved" | "Pending" | "Rejected" | null>(null);
  const [selectedLeaveFormDetail, setSelectedLeaveFormDetail] = useState<any>(null);
  const [printingLeaveId, setPrintingLeaveId] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [analytics, setAnalytics] = useState<any>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [deleteConfirmEmp, setDeleteConfirmEmp] = useState<any>(null);
  const [statusConfirmEmp, setStatusConfirmEmp] = useState<any>(null);
  const [analyticsDate, setAnalyticsDate] = useState<string>(new Date().toISOString().substring(0, 7));

  const fetchAnalytics = async (userId: string, dateStr = analyticsDate) => {
    setLoadingAnalytics(true);
    try {
      const params = new URLSearchParams();
      if (dateStr) {
        const monthStr = dateStr.substring(0, 7); // YYYY-MM
        const yearStr = dateStr.substring(0, 4);  // YYYY
        params.append("month", monthStr);
        params.append("year", yearStr);
      }
      
      const res = await fetch(`${API_BASE_URL}/api/employees/${userId}/analytics?${params}`);
      const data = await res.json();
      if (data.success) {
        setAnalytics(data.analytics);
      }
    } catch (e) {
      console.error(e);
    }
    setLoadingAnalytics(false);
  };

  useEffect(() => {
    if (selectedEmployee && isModalOpen) {
      fetchAnalytics(selectedEmployee.user_id, analyticsDate);
      fetchAttendanceSettings(selectedEmployee.user_id);
    } else {
      setAnalytics(null);
    }
  }, [selectedEmployee, isModalOpen, analyticsDate]);

  const [todayStats, setTodayStats] = useState<any>(null);

  const fetchTodayStats = async (uid: string) => {
    try {
      const dStr = new Date().toLocaleDateString("en-CA");
      const res = await fetch(`${API_BASE_URL}/api/dashboard-stats?userId=${uid}&date=${dStr}`);
      const data = await res.json();
      if (data.success && data.stats) {
        setTodayStats(data.stats);
      } else {
        setTodayStats(null);
      }
    } catch(e) {
      setTodayStats(null);
    }
  };

  const [tempAssignment, setTempAssignment] = useState({ location: "", start_date: "", end_date: "", status: "Active" });
  const [tempAssignmentsHistory, setTempAssignmentsHistory] = useState<any[]>([]);
  const [allowedLocations, setAllowedLocations] = useState<string[]>([]);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [locationHistory, setLocationHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const fetchAttendanceSettings = async (userId: string) => {
    fetchTodayStats(userId);
    setLoadingSettings(true);
    try {
      const [waRes, alRes, histRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/work-assignments/${userId}`),
        fetch(`${API_BASE_URL}/api/allowed-locations/${userId}`),
          fetch(`${API_BASE_URL}/api/employee-location-history?userId=${userId}&days=14`)
      ]);
      const waData = await waRes.json();
      const alData = await alRes.json();

      if (waData.success && waData.assignments.length > 0) {
        setTempAssignmentsHistory(waData.assignments);
        const activeOrLatest = waData.assignments[0];
        setTempAssignment({
          location: activeOrLatest.location,
          start_date: activeOrLatest.start_date ? activeOrLatest.start_date.split('T')[0] : "",
          end_date: activeOrLatest.end_date ? activeOrLatest.end_date.split('T')[0] : "",
          status: activeOrLatest.status
        });
      } else {
        setTempAssignmentsHistory([]);
        setTempAssignment({ location: "", start_date: "", end_date: "", status: "Active" });
      }

      if (alData.success) {
        setAllowedLocations(alData.allowedLocations);
        }
        if (histRes.ok) {
          const hData = await histRes.json();
          let sorted = [];
          if (hData.success) {
            sorted = (Array.isArray(hData.history) ? hData.history : []).slice().sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
            
            const now = new Date();
            try {
              const attRes = await fetch(`${API_BASE_URL}/api/attendance/history?userId=${userId}&month=all&year=${now.getFullYear()}`);
              const attJ = await attRes.json();
              if (attJ.success && attJ.history) {
                sorted.forEach((loc: any) => {
                  const locTime = new Date(loc.timestamp).getTime();
                  const matchingAtt = attJ.history.find((a: any) => {
                    if (!a.clock_in) return false;
                    const ciTime = new Date(a.clock_in).getTime();
                    if (Math.abs(locTime - ciTime) < 120000) return true;
                    if (a.clock_out) {
                      const coTime = new Date(a.clock_out).getTime();
                      if (Math.abs(locTime - coTime) < 120000) return true;
                    }
                    return false;
                  });
                  if (matchingAtt) {
                    const ciTime = new Date(matchingAtt.clock_in).getTime();
                    const coTime = matchingAtt.clock_out ? new Date(matchingAtt.clock_out).getTime() : 0;
                    if (Math.abs(locTime - ciTime) < 120000) loc.attendance_status = "Clock In";
                    else if (coTime && Math.abs(locTime - coTime) < 120000) loc.attendance_status = "Clock Out";
                  }
                });
              }
            } catch (e) {
              console.error("Failed to merge attendance history", e);
            }
          }
          setLocationHistory(sorted);
        }
    } catch (e) {
      console.error(e);
    }
    setLoadingSettings(false);
  };

  const saveTempAssignment = async () => {
    if (!selectedEmployee) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/work-assignments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...tempAssignment, user_id: selectedEmployee.user_id })
      });
      const data = await res.json();
      if (data.success) {
        toast({ title: "Temporary Assignment Saved" });
        fetchAttendanceSettings(selectedEmployee.user_id);
      } else {
        throw new Error(data.error);
      }
    } catch (e: any) {
      toast({ title: "Error Saving Assignment", description: e.message, variant: "destructive" });
    }
  };

  const saveAllowedLocations = async () => {
    if (!selectedEmployee) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/allowed-locations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: selectedEmployee.user_id, branches: allowedLocations })
      });
      const data = await res.json();
      if (data.success) {
        toast({ title: "Allowed Locations Saved" });
      } else {
        throw new Error(data.error);
      }
    } catch (e: any) {
      toast({ title: "Error Saving Locations", description: e.message, variant: "destructive" });
    }
  };

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [loadingLeaves, setLoadingLeaves] = useState(false);
  const { toast } = useToast();

  // Add User State
  const [signupName, setSignupName] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupBranch, setSignupBranch] = useState("HQ");
  const [signupDepartment, setSignupDepartment] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupIc, setSignupIc] = useState("");
  const [signupPhone, setSignupPhone] = useState("");
  const [selectedEmployeeDetailId, setSelectedEmployeeDetailId] = useState<string | null>(null);
  const [signupCompanyId, setSignupCompanyId] = useState<number>(1);
  const [signupJoinDate, setSignupJoinDate] = useState<string>("");
  const [signupAnnualLeave, setSignupAnnualLeave] = useState<string>("");
  const [signupMedicalLeave, setSignupMedicalLeave] = useState<string>("");
  const [signupReplacementLeave, setSignupReplacementLeave] = useState<string>("");
  const [signupUnpaidLeave, setSignupUnpaidLeave] = useState<string>("");
  const parsedSignupIc = useMemo(() => parseMyKad(signupIc), [signupIc]);
  const signupWorkExperience = useMemo(() => calculateWorkExperience(signupJoinDate), [signupJoinDate]);
  const [showPassword, setShowPassword] = useState(false);
  const [signupRole, setSignupRole] = useState("");
  const [availableRoles, setAvailableRoles] = useState<any[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);

  // Modal specific branches, departments, roles for Add Staff Dialog
  const [modalBranches, setModalBranches] = useState<any[]>([]);
  const [modalDepartments, setModalDepartments] = useState<any[]>([]);
  const [modalRoles, setModalRoles] = useState<any[]>([]);
  const [loadingModalData, setLoadingModalData] = useState(false);

  const fetchModalDataForCompany = async (companyId: number) => {
    setLoadingModalData(true);
    try {
      const [bRes, dRes, rRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/branches?company_id=${companyId}`),
        fetch(`${API_BASE_URL}/api/departments?company_id=${companyId}`),
        fetch(`${API_BASE_URL}/api/roles?company_id=${companyId}`),
      ]);
      const [bData, dData, rData] = await Promise.all([
        bRes.json(),
        dRes.json(),
        rRes.json(),
      ]);

      const branches = bData.success && Array.isArray(bData.branches) ? bData.branches : [];
      setModalBranches(branches);
      if (branches.length > 0) {
        setSignupBranch(branches[0].code);
      } else {
        setSignupBranch("");
      }

      const depts = dData.success && Array.isArray(dData.departments) ? dData.departments : [];
      setModalDepartments(depts);
      if (depts.length > 0) {
        setSignupDepartment(depts[0].name || depts[0].department_name || "");
      } else {
        setSignupDepartment("");
      }

      const roles = rData.success && Array.isArray(rData.roles) ? rData.roles : [];
      setModalRoles(roles);
      const activeRoles = roles.filter((r: any) => r.status === 'Active');
      if (activeRoles.length > 0) {
        setSignupRole(activeRoles[0].name);
      } else {
        setSignupRole("");
      }
    } catch (err) {
      console.error("Error fetching modal company data:", err);
    } finally {
      setLoadingModalData(false);
    }
  };

  useEffect(() => {
    setPortalTarget(document.getElementById("page-header-actions"));
  }, []);
  const [branchesList, setBranchesList] = useState<any[]>([]);
  const [departmentsList, setDepartmentsList] = useState<any[]>([]);
  const [branchMap, setBranchMap] = useState<Record<string, string>>(BRANCH_NAMES);

  useEffect(() => {
    fetchRoles();
  }, []);

  const fetchBranchesAndDepartments = async (companyId?: number) => {
    try {
      const cId = companyId || activeCompany?.id || 1;
      const bRes = await fetch(`${API_BASE_URL}/api/branches?company_id=${cId}`);
      const bData = await bRes.json();
      if (bData.success) {
        setBranchesList(bData.branches || []);
        const newMap: Record<string, string> = { ...BRANCH_NAMES };
        (bData.branches || []).forEach((b: any) => {
          newMap[b.code] = toProperCase(b.name);
        });
        setBranchMap(newMap);
        if (bData.branches && bData.branches.length > 0) {
          if (!bData.branches.some((b: any) => b.code === signupBranch)) {
            setSignupBranch(bData.branches[0].code);
          }
        }
      }
      const dRes = await fetch(`${API_BASE_URL}/api/departments?company_id=${cId}`);
      const dData = await dRes.json();
      if (dData.success) {
        setDepartmentsList(dData.departments || []);
        if (dData.departments && dData.departments.length > 0) {
          if (!dData.departments.some((d: any) => (d.name || d.department_name) === signupDepartment)) {
            setSignupDepartment(dData.departments[0].name || dData.departments[0].department_name || "");
          }
        }
      }
    } catch (error) {
      console.error("Error fetching branches/departments:", error);
    }
  };

  const fetchRoles = async (companyId?: number) => {
    try {
      const cId = companyId || activeCompany?.id || 1;
      const response = await fetch(`${API_BASE_URL}/api/roles?company_id=${cId}`);
      const data = await response.json();
      if (data.success && Array.isArray(data.roles)) {
        setAvailableRoles(data.roles);
        if (data.roles.length > 0) {
          if (!data.roles.some((r: any) => r.name.toLowerCase() === signupRole.toLowerCase())) {
            setSignupRole(data.roles[0].name);
          }
        }
      }
    } catch (error) {
      console.error("Error fetching roles:", error);
    }
  };

  useEffect(() => {
    const cId = activeCompany?.id || 1;
    setSignupCompanyId(cId);
    void fetchEmployees(cId);
    void fetchBranchesAndDepartments(cId);
    void fetchRoles(cId);
  }, [activeCompany?.id, role, userBranch, userDepartment]);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail?.company?.id) {
        void fetchEmployees(e.detail.company.id);
        void fetchBranchesAndDepartments(e.detail.company.id);
        void fetchRoles(e.detail.company.id);
      }
    };
    const handleBranchUpdate = () => {
      const cId = activeCompany?.id || 1;
      void fetchEmployees(cId);
      void fetchBranchesAndDepartments(cId);
    };
    window.addEventListener('rayhar_company_switched', handler);
    window.addEventListener('app:refresh', handleBranchUpdate);
    window.addEventListener('rayhar_branches_updated', handleBranchUpdate);
    return () => {
      window.removeEventListener('rayhar_company_switched', handler);
      window.removeEventListener('app:refresh', handleBranchUpdate);
      window.removeEventListener('rayhar_branches_updated', handleBranchUpdate);
    };
  }, []);

  const handleOpenWorkspaceModal = async (emp: any) => {
    const uid = emp.user_id || emp.id;
    setWorkspaceEmployee(emp);
    setWorkspaceModalOpen(true);
    setLoadingWorkspaceModal(true);
    try {
      const userComps = await multiCompanyApi.getUserCompanies(uid);
      setUserCompanyAssignments(userComps || []);
    } catch (e) {
      console.error('Failed to load user companies:', e);
      setUserCompanyAssignments([]);
    } finally {
      setLoadingWorkspaceModal(false);
    }
  };

  const handleToggleCompanyAccess = async (companyId: number, currentActive: boolean) => {
    if (!workspaceEmployee) return;
    const uid = workspaceEmployee.user_id || workspaceEmployee.id;
    try {
      setSavingWorkspaceAccess(true);
      await multiCompanyApi.assignCompany({
        user_id: uid,
        company_id: companyId,
        status: currentActive ? 'inactive' : 'active'
      });
      const updated = await multiCompanyApi.getUserCompanies(uid);
      setUserCompanyAssignments(updated || []);
      toast({
        title: "Workspace Access Updated",
        description: `Successfully updated access for ${companies.find(c => c.id === companyId)?.company_name}`
      });
      void fetchEmployees(activeCompany?.id || 1);
    } catch (e: any) {
      toast({
        title: "Error",
        description: e.message || "Failed to update workspace assignment",
        variant: "destructive"
      });
    } finally {
      setSavingWorkspaceAccess(false);
    }
  };

  const fetchEmployees = async (companyId?: number, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const cId = companyId || activeCompany?.id || 1;
      const params = new URLSearchParams({
        role,
        branch: userBranch || "",
        department: userDepartment || "",
        company_id: cId.toString()
      });

      const [empRes, assignRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/employees?${params}`),
        fetch(`${API_BASE_URL}/api/work-assignments-all`)
      ]);
      const data = await empRes.json();
      const assignData = await assignRes.json();
      let assignments: any[] = [];
      if (assignData.success) {
        assignments = assignData.assignments || [];
        setTemporaryStaff(assignments);
      }

      if (!empRes.ok || !data.success) {
        throw new Error(data.error || "Failed to fetch employees");
      }

      const rawEmployees = Array.isArray(data.employees) ? data.employees : [];
      // Guarantee each staff appears exactly once: 1 name, 1 email, no duplicates
      const seenUsers = new Set<string>();
      const uniqueEmployees = rawEmployees.filter((emp: any) => {
        const idKey = emp.user_id ? `id:${String(emp.user_id).trim().toLowerCase()}` : null;
        const emailKey = emp.email ? `email:${String(emp.email).trim().toLowerCase()}` : null;
        if (idKey && seenUsers.has(idKey)) return false;
        if (emailKey && seenUsers.has(emailKey)) return false;
        if (idKey) seenUsers.add(idKey);
        if (emailKey) seenUsers.add(emailKey);
        return true;
      });

      const formattedData = uniqueEmployees.map((employee: any) => {
        const activeAssignment = assignments.find((a: any) => 
          a.user_id === employee.user_id && a.status === 'Active' && 
          (!a.start_date || new Date(a.start_date) <= new Date()) &&
          (!a.end_date || new Date(a.end_date) >= new Date())
        );

        let empPosition = "Employee";
        if (employee.role_name) {
          empPosition = employee.role_name;
        } else if (employee.role === "operation_manager" || employee.role === "finance_manager") {
          empPosition = "Operation Manager";
        } else if (employee.role === "hr_admin") {
          empPosition = "HR Admin";
        } else if (employee.role === "managing_director") {
          empPosition = "Managing Director";
        } else if (employee.role === "head_of_department") {
          empPosition = "Head of Department";
        } else if (employee.role === "branch_leader") {
          empPosition = "Branch Leader";
        } else if (employee.role) {
          empPosition = String(employee.role).split('_').map((word: string) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
        }

        return {
          ...employee,
          id: employee.user_id,
          name: employee.full_name || "New User",
          email: employee.email || "Account Active",
          position: empPosition,
          branch: employee.branch || "HQ",
          department: employee.department || "General",
          status: employee.status || "Active",
          tempBranch: activeAssignment ? activeAssignment.location : null,
        };
      });

      setDbEmployees(formattedData);
    } catch (error) {
      console.error("Error fetching employees:", error);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    const fetchLeaves = async () => {
      if (!viewLeaveStatus || !selectedEmployee) {
        setEmployeeLeaves([]);
        return;
      }

      setLoadingLeaves(true);
      try {
        const response = await fetch(`${API_BASE_URL}/api/leave-requests?userId=${selectedEmployee.user_id}`);
        const data = await response.json();
        if (data.success) {
          setEmployeeLeaves(data.leaveRequests || []);
        } else {
          setEmployeeLeaves([]);
        }
      } catch (err) {
        console.error("Error fetching leaves", err);
        setEmployeeLeaves([]);
      } finally {
        setLoadingLeaves(false);
      }
    };
    fetchLeaves();
  }, [viewLeaveStatus, selectedEmployee]);

  const uniqueBranches = Array.from(
    new Set([
      ...branchesList.map((b: any) => b.code),
      ...(Array.isArray(dbEmployees) ? dbEmployees : []).map((emp) => emp.branch)
    ].filter(Boolean))
  ).sort((a, b) => {
    if (a === "Rayhar HQ" || a === "HQ") return -1;
    if (b === "Rayhar HQ" || b === "HQ") return 1;
    const nameA = branchMap[a] || a;
    const nameB = branchMap[b] || b;
    return nameA.localeCompare(nameB);
  }) as string[];

  const uniqueDepartments = Array.from(
    new Set([
      ...departmentsList.map((d: any) => d.name || d),
      ...(Array.isArray(dbEmployees) ? dbEmployees : []).map((emp) => emp.department)
    ].filter(Boolean))
  ).sort((a, b) => (a as string).localeCompare(b as string)) as string[];

  // Dynamic Position/Role list incorporating all newly created active roles
  const uniquePositions = useMemo(() => {
    const fromRoles = (Array.isArray(availableRoles) ? availableRoles : [])
      .filter((r) => r.status === "Active")
      .map((r) => r.name);
    const fromEmployees = (Array.isArray(dbEmployees) ? dbEmployees : [])
      .map((emp) => emp.position)
      .filter(Boolean);
    return Array.from(new Set([...fromRoles, ...fromEmployees])).sort();
  }, [availableRoles, dbEmployees]);

  const filtered = dbEmployees.filter((e) => {
    const q = search.toLowerCase();
    const matchesSearch = checkedEmployees.length > 0
        ? checkedEmployees.includes(e.id?.toString() || e.user_id || e.name)
        : (!search ||
           e.name.toLowerCase().includes(q) ||
           e.position?.toLowerCase().includes(q) ||
           String(e.user_id || e.id || "").toLowerCase().includes(q) ||
           String(e.email || "").toLowerCase().includes(q));
    const matchesBranch = selectedBranch === "All" || e.branch === selectedBranch;
    const normUserDept = (userDepartment || "").toLowerCase().replace(/\bdepartment\b/g, "").trim();
    const normEmpDept = (e.department || "").toLowerCase().replace(/\bdepartment\b/g, "").trim();
    const matchesDepartment = isDepartmentScoped
      ? (Boolean(normUserDept) && normEmpDept === normUserDept)
      : (selectedDepartment === "All" || e.department === selectedDepartment);
    const matchesPosition = selectedPosition === "All" ||
      e.position?.toLowerCase() === selectedPosition.toLowerCase() ||
      e.role?.toLowerCase() === selectedPosition.toLowerCase() ||
      (e.role_name && e.role_name.toLowerCase() === selectedPosition.toLowerCase());
    const matchesStatus = selectedStatus === "All" || e.status === selectedStatus;
    return matchesSearch && matchesBranch && matchesDepartment && matchesPosition && matchesStatus;
  });

  const isHOD = role?.toLowerCase() === "head_of_department";
  const hodDept = (userDepartment || "").trim().toLowerCase();

  const isBranchLeader = role?.toLowerCase() === "branch_leader";
  const blBranch = (userBranch || "").trim().toLowerCase();

  const relevantTempStaff = (() => {
    if (isHOD && hodDept) {
      return temporaryStaff.filter((a: any) => {
        const isHq = (a.temp_branch === "HQ" || a.location === "HQ");
        const assignedDept = (a.assigned_department || a.department || "").trim().toLowerCase();
        return isHq && assignedDept === hodDept;
      });
    }
    if (isBranchLeader && blBranch) {
      return temporaryStaff.filter((a: any) => {
        const tempBranch = (a.temp_branch || a.location || "").trim().toLowerCase();
        return tempBranch === blBranch;
      });
    }
    return [];
  })();

  const onDutyTempStaff = relevantTempStaff.filter((a: any) => {
    if (a.status !== 'Active') return false;
    const start = new Date(a.start_date);
    const end = a.end_date ? new Date(a.end_date) : new Date('2099-12-31');
    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);
    const now = new Date();
    return now >= start && now <= end;
  });

  // Sort priority for roles: Head of Department at position 4, Branch Leader at position 5
  const getRolePriority = (roleStr: string) => {
    const normalized = (roleStr || "").toLowerCase().trim().replace(/\s+/g, "_");
    switch (normalized) {
      case "managing_director": return 1;
      case "operation_manager":
      case "finance_manager": return 2;
      case "hr_admin": return 3;
      case "head_of_department": return 4;
      case "branch_leader": return 5;
      case "branch_officer": return 6;
      case "employee": return 7;
      default: return 8;
    }
  };

  const sorted = [...filtered].sort((a, b) => {
    // 1. Any Deleted staff is ALWAYS placed at the very bottom, never in between active staff
    const isDeletedA = a.status === 'Deleted';
    const isDeletedB = b.status === 'Deleted';
    if (isDeletedA && !isDeletedB) return 1;
    if (!isDeletedA && isDeletedB) return -1;

    // 2. Sort by role hierarchy
    const priorityA = getRolePriority(a.role);
    const priorityB = getRolePriority(b.role);
    
    if (priorityA !== priorityB) {
      return priorityA - priorityB;
    }
    // 3. Secondary sort: alphabetical by name
    return a.name.localeCompare(b.name);
  });

  const handleExportCSV = () => {
    const escapeCsv = (val: any): string => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const headers = [
      "Employee ID",
      "Full Name",
      "Email Address",
      "Phone Number",
      "IC Number (MyKad)",
      "Date of Birth",
      "Age",
      "Gender",
      "Branch",
      "Department",
      "Company",
      "Role",
      "Date of Join",
      "Employment Status",
      "Date Created"
    ];

    const listToExport = sorted && sorted.length > 0 ? sorted : (Array.isArray(filtered) ? filtered : []);
    const rows = listToExport.map((emp) => {
      const parsedIc = parseMyKad(emp.ic_number || "");
      const employeeId = emp.user_id || emp.id || "-";
      const fullName = emp.full_name || emp.name || "-";
      const emailAddress = emp.email || "-";
      const phoneNumber = emp.phone ? formatMalaysianPhone(emp.phone) : "-";
      const icNumber = emp.ic_number ? formatMyKad(emp.ic_number) : (parsedIc.formatted || "-");
      const dateOfBirth = emp.dob ? formatDisplayDate(emp.dob) : (parsedIc.formattedDob || "-");
      const age = parsedIc.age !== null && parsedIc.age !== undefined ? String(parsedIc.age) : "-";
      const gender = emp.gender || parsedIc.gender || "-";
      const branch = emp.branch || "-";
      const department = emp.department || "-";
      
      let companyName = activeCompany?.company_name || "Rayhar Travels";
      if (emp.assigned_companies && Array.isArray(emp.assigned_companies) && emp.assigned_companies.length > 0) {
        const defaultComp = emp.assigned_companies.find((c: any) => c.is_default);
        const activeMatch = emp.assigned_companies.find((c: any) => c.company_id === activeCompany?.id);
        companyName = defaultComp?.company_name || activeMatch?.company_name || emp.assigned_companies[0]?.company_name || companyName;
      }
      
      let roleDisplay = emp.position || emp.role_name || emp.role || "Employee";
      if (roleDisplay === "Finance Manager" || roleDisplay === "finance_manager") {
        roleDisplay = "Operation Manager";
      } else if (typeof roleDisplay === "string") {
        roleDisplay = roleDisplay.replace(/_/g, ' ');
      }

      const dateOfJoin = emp.join_date ? formatDisplayDate(emp.join_date) : "-";
      const employmentStatus = emp.status || "Active";
      const dateCreated = emp.created_at ? formatDisplayDate(emp.created_at) : "-";

      return [
        employeeId,
        fullName,
        emailAddress,
        phoneNumber,
        icNumber,
        dateOfBirth,
        age,
        gender,
        branch,
        department,
        companyName,
        roleDisplay,
        dateOfJoin,
        employmentStatus,
        dateCreated
      ];
    });

    const csvContent = "\uFEFF" + [
      headers.map(escapeCsv).join(","),
      ...rows.map(r => r.map(escapeCsv).join(","))
    ].join("\r\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `Employee_Export_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [search, selectedBranch, selectedDepartment, selectedPosition, selectedStatus]);

  const indexOfLastItem = currentPage * entriesPerPage;
  const indexOfFirstItem = indexOfLastItem - entriesPerPage;
  const currentItems = sorted.slice(indexOfFirstItem, indexOfLastItem);
  const totalPages = Math.ceil(sorted.length / entriesPerPage);

  const handleEmployeeClick = (emp: any) => {
    setSelectedEmployee(emp);
    setSelectedEmployeeDetailId(emp.user_id || emp.id);
  };

  
  const handleDeleteEmployee = async () => {
    if (!deleteConfirmEmp) return;
    try {
      const response = await fetch(`${API_BASE_URL}/api/employees/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: deleteConfirmEmp.id || deleteConfirmEmp.user_id,
          status: "Deleted",
          changer_role: role
        })
      });

      if (!response.ok) throw new Error("Failed to delete employee");

      toast({
        title: "Success",
        description: "Staff record has been permanently deleted.",
      });

      await fetchEmployees();
      setDeleteConfirmEmp(null);
    } catch (error) {
      console.error("Error deleting employee:", error);
      toast({
        title: "Error",
        description: "Failed to delete employee. Please try again.",
        variant: "destructive",
      });
    }
  };

    const handleToggleStatus = (e: React.MouseEvent, emp: any) => {
    e.stopPropagation();
    setStatusConfirmEmp(emp);
  };

  const confirmToggleStatus = async () => {
    if (!statusConfirmEmp) return;
    try {
      const currentStatus = statusConfirmEmp.status || "Active";
      const nextStatus = currentStatus === "Active" ? "Inactive" : "Active";
      
      const response = await fetch(`${API_BASE_URL}/api/employees/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: statusConfirmEmp.id || statusConfirmEmp.user_id,
          status: nextStatus,
          changer_role: role
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok && data?.error && !String(data.error).includes("fk_user_role_role") && !String(data.error).includes("fk_profiles_role")) {
        throw new Error(data.error || "Failed to update status");
      }

      toast({
        title: "Success",
        description: `Staff record has been marked as ${nextStatus}.`,
      });

      setStatusConfirmEmp(null);
      await fetchEmployees();
    } catch (error) {
      console.error("Error updating status:", error);
      toast({
        title: "Error",
        description: "Failed to update employee status. Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signupPassword.length < 6) {
      toast({ title: "Password too short", description: "Password must be at least 6 characters.", variant: "destructive" });
      return;
    }
    if (signupJoinDate && isFutureJoinDate(signupJoinDate)) {
      toast({ title: "Invalid Date of Join", description: "DATE OF JOIN must be today or earlier.", variant: "destructive" });
      return;
    }
    setIsSubmitting(true);

    try {
      const allRoles = modalRoles.length > 0 ? modalRoles : availableRoles;
      const matchedRole = allRoles.find(
        (r) => r.name.toLowerCase() === signupRole.toLowerCase()
      );
      const chosenRoleName = matchedRole ? matchedRole.name : (signupRole || 'Employee');
      const response = await fetch(`${API_BASE_URL}/api/signup`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'X-Company-Id': String(signupCompanyId)
        },
        body: JSON.stringify({ 
          full_name: signupName, 
          email: signupEmail, 
          password: signupPassword,
          branch: signupBranch,
          department: signupDepartment && signupDepartment !== 'NONE' ? signupDepartment : null,
          role: chosenRoleName,
          status: 'Active',
          company_id: signupCompanyId,
          ic_number: signupIc ? formatMyKad(signupIc) : null,
          phone: signupPhone ? formatMalaysianPhone(signupPhone) : null,
          gender: parsedSignupIc.gender || null,
          dob: parsedSignupIc.dob || null,
          join_date: signupJoinDate || null,
          annual_leave_days: signupAnnualLeave.trim() !== "" ? Number(signupAnnualLeave) : null,
          medical_leave_days: signupMedicalLeave.trim() !== "" ? Number(signupMedicalLeave) : null,
          replacement_leave_days: signupReplacementLeave.trim() !== "" ? Number(signupReplacementLeave) : null,
          unpaid_leave_days: signupUnpaidLeave.trim() !== "" ? Number(signupUnpaidLeave) : null,
        }),
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast({ title: "User Created!", description: `Successfully created user ${data.user.full_name}` });
        setIsAddModalOpen(false);
        // Reset form
        setSignupName("");
        setSignupEmail("");
        setSignupPassword("");
        setSignupIc("");
        setSignupPhone("");
        setSignupJoinDate("");
        setSignupAnnualLeave("");
        setSignupMedicalLeave("");
        setSignupReplacementLeave("");
        setSignupUnpaidLeave("");
        setSignupBranch("HQ");
        setSignupDepartment("");
        setSignupRole(""); // reset so placeholder shows
        fetchEmployees(); // Refresh list
      } else {
        toast({ title: "Signup failed", description: data.error || "Could not create user", variant: "destructive" });
      }
    } catch (err) {
      console.error("Signup connection error:", err);
      toast({ title: "Connection Error", description: "Could not connect to the server.", variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (selectedEmployeeDetailId) {
    return (
      <div className="w-full space-y-4 animate-in fade-in duration-300">
        <StaffProfileDialog
          employeeId={selectedEmployeeDetailId}
          initialEmployee={selectedEmployee}
          isOpen={true}
          isPage={true}
          onClose={() => {
            setSelectedEmployeeDetailId(null);
            setSelectedEmployee(null);
            void fetchEmployees(activeCompany?.id || 1, true);
          }}
          onBack={() => {
            setSelectedEmployeeDetailId(null);
            setSelectedEmployee(null);
            void fetchEmployees(activeCompany?.id || 1, true);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-4 animate-in fade-in duration-500">

        <PageActions>
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <Button
              variant="outline"
              onClick={handleExportCSV}
              className="h-10 px-4 rounded-xl border border-border/80 bg-background hover:bg-muted/60 text-foreground font-black text-xs print:text-[13px] uppercase tracking-wider shadow-sm transition-all whitespace-nowrap flex items-center gap-1.5 cursor-pointer active:scale-95"
              title="Export Employee List to CSV"
            >
              <Download className="w-3.5 h-3.5 text-[#942392]" />
              <span>Export CSV</span>
            </Button>

            {canEditEmployees && (
              <Button 
                onClick={() => {
                  const currentCid = activeCompany?.id || 1;
                  setSignupCompanyId(currentCid);
                  setSignupName("");
                  setSignupEmail("");
                  setSignupPassword("");
                  setSignupIc("");
                  setSignupPhone("");
                  setSignupJoinDate("");
                  setSignupAnnualLeave("");
                  setSignupMedicalLeave("");
                  setSignupReplacementLeave("");
                  setSignupUnpaidLeave("");
                  void fetchModalDataForCompany(currentCid);
                  setIsAddModalOpen(true);
                }}
                className="h-10 px-4 rounded-xl bg-[#942392] text-white hover:bg-[#942392]/95 font-black text-xs print:text-[13px] uppercase tracking-wider shadow-md transition-all whitespace-nowrap flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Staff</span>
              </Button>
            )}
          </div>
        </PageActions>

        <div className="mb-2 flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#942392]/10 dark:bg-purple-950/40 border border-[#942392]/20 text-xs font-bold text-foreground">
            <Building2 className="w-3.5 h-3.5 text-[#942392] dark:text-purple-300 shrink-0" />
            <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Active Company:</span>
            <span className="font-black text-[#942392] dark:text-purple-200 uppercase tracking-wide">
              {activeCompany?.company_name || "Rayhar Travels"}
            </span>
          </div>
        </div>



      <div className="flex flex-wrap items-center gap-2 bg-card/50 backdrop-blur-sm p-3 rounded-2xl border border-border/50">
           <Popover open={empSearchOpen} onOpenChange={setEmpSearchOpen}>
              <PopoverTrigger asChild>
                 <div className="relative w-full sm:w-[170px] shrink-0 cursor-pointer">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground/50 z-10 pointer-events-none" />
                  
                  <Input
                    placeholder={checkedEmployees.length > 0 ? `${checkedEmployees.length} employee${checkedEmployees.length > 1 ? 's' : ''} selected` : "Search employees..."}
                    value={empSearchText}
                    onChange={(e) => {
                        setEmpSearchText(e.target.value);
                        setSearch(e.target.value);
                        if (!empSearchOpen) setEmpSearchOpen(true);
                    }}
                    className={`pl-9 pr-8 h-9 border bg-background/50 rounded-xl font-semibold text-xs focus-visible:ring-1 focus-visible:ring-[#942392]/50 w-full transition-all ${checkedEmployees.length > 0 ? 'border-[#942392]/50 text-[#942392] placeholder:text-[#942392]/80 placeholder:font-bold' : 'border-border/60 placeholder:text-muted-foreground dark:placeholder:text-slate-400 font-medium'}`}
                  />
                  {(search || checkedEmployees.length > 0) && (
                    <button 
                      onClick={(e) => { e.stopPropagation(); setSearch(''); setCheckedEmployees([]); setEmpSearchText(''); }} 
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </PopoverTrigger>
              <PopoverContent className="w-[340px] p-0 shadow-xl" align="start" onOpenAutoFocus={(e) => e.preventDefault()}>
                {checkedEmployees.length > 0 && (
                  <div className="p-3 border-b border-border/50">
                    <div className="flex flex-wrap gap-1.5">
                      {checkedEmployees.map(id => {
                        const emp = dbEmployees.find(e => (e.id?.toString() || e.user_id || e.name) === id);
                        return emp ? (
                          <span key={id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#942392]/10 text-[#942392] text-[10px] print:text-[13px] font-bold">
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
                <div className="max-h-[260px] overflow-y-auto p-1">
                  {(() => {
                    const empList = dbEmployees
                      .filter(e => {
                        const bMatch = selectedBranch === "All" || e.branch === selectedBranch;
                        const pMatch = selectedPosition === "All" || e.position === selectedPosition;
                        const sMatch = selectedStatus === "All" || e.status === selectedStatus;
                        const tMatch = !empSearchText || e.name.toLowerCase().includes(empSearchText.toLowerCase()) || (e.user_id || '').toLowerCase().includes(empSearchText.toLowerCase());
                        return bMatch && pMatch && sMatch && tMatch;
                      })
                      .sort((a, b) => {
                        const isDeletedA = a.status === 'Deleted';
                        const isDeletedB = b.status === 'Deleted';
                        if (isDeletedA && !isDeletedB) return 1;
                        if (!isDeletedA && isDeletedB) return -1;

                        const aId = a.id?.toString() || a.user_id || a.name;
                        const bId = b.id?.toString() || b.user_id || b.name;
                        const aChecked = checkedEmployees.includes(aId) ? 0 : 1;
                        const bChecked = checkedEmployees.includes(bId) ? 0 : 1;
                        if (aChecked !== bChecked) return aChecked - bChecked;
                        return a.name.localeCompare(b.name);
                      });
                    return (
                      <>
                        {!empSearchText && (
                          <div
                            onClick={() => {
                              if (checkedEmployees.length === empList.length) {
                                setCheckedEmployees([]);
                              } else {
                                setCheckedEmployees(empList.map(e => e.id?.toString() || e.user_id || e.name));
                              }
                            }}
                            className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors ${checkedEmployees.length === empList.length && empList.length > 0 ? 'bg-[#942392]/5' : 'hover:bg-yellow-50 dark:hover:bg-yellow-900/20'}`}
                          >
                            <label className="relative cursor-pointer" style={{width:18,height:18}} onClick={(e) => e.preventDefault()}>
                              <input type="checkbox" checked={checkedEmployees.length === empList.length && empList.length > 0} readOnly className="sr-only peer" />
                              <svg viewBox="0 0 18 18" width="18" height="18" className="relative z-10" style={{fill:'none',strokeLinecap:'round',strokeLinejoin:'round',stroke: checkedEmployees.length === empList.length && empList.length > 0 ? '#942392' : '#c8ccd4',strokeWidth:1.5,transition:'all 0.2s ease'}}>
                                <path d="M1,9 L1,3.5 C1,2 2,1 3.5,1 L14.5,1 C16,1 17,2 17,3.5 L17,14.5 C17,16 16,17 14.5,17 L3.5,17 C2,17 1,16 1,14.5 L1,9 Z"
                                  style={{strokeDasharray:60, strokeDashoffset: checkedEmployees.length === empList.length && empList.length > 0 ? 60 : 0, transition:'all 0.3s linear'}} />
                                <polyline points="1 9 7 14 15 4"
                                  style={{strokeDasharray:22, strokeDashoffset: checkedEmployees.length === empList.length && empList.length > 0 ? 42 : 66, transition: checkedEmployees.length === empList.length && empList.length > 0 ? 'all 0.2s linear 0.15s' : 'all 0.2s linear'}} />
                              </svg>
                            </label>
                            <div className="flex-1 min-w-0">
                              <p className="text-xs print:text-[11px] font-bold text-foreground">ALL EMPLOYEES</p>
                              <p className="text-[8px] print:text-[13px] text-muted-foreground">Select all in list</p>
                            </div>
                          </div>
                        )}
                        {empList.map(emp => {
                          const empId = emp.id?.toString() || emp.user_id || emp.name;
                          const isChecked = checkedEmployees.includes(empId);
                          return (
                            <div
                              key={empId}
                              onClick={() => {
                                setCheckedEmployees(prev =>
                                  prev.includes(empId) ? prev.filter(x => x !== empId) : [...prev, empId]
                                );
                              }}
                              className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors ${isChecked ? 'bg-[#942392]/5' : 'hover:bg-yellow-50 dark:hover:bg-yellow-900/20'}`}
                            >
                              <label className="relative cursor-pointer" style={{width:18,height:18}} onClick={(e) => e.preventDefault()}>
                                <input type="checkbox" checked={isChecked} readOnly className="sr-only peer" />
                                <svg viewBox="0 0 18 18" width="18" height="18" className="relative z-10" style={{fill:'none',strokeLinecap:'round',strokeLinejoin:'round',stroke: isChecked ? '#942392' : '#c8ccd4',strokeWidth:1.5,transition:'all 0.2s ease'}}>
                                  <path d="M1,9 L1,3.5 C1,2 2,1 3.5,1 L14.5,1 C16,1 17,2 17,3.5 L17,14.5 C17,16 16,17 14.5,17 L3.5,17 C2,17 1,16 1,14.5 L1,9 Z"
                                    style={{strokeDasharray:60, strokeDashoffset: isChecked ? 60 : 0, transition:'all 0.3s linear'}} />
                                  <polyline points="1 9 7 14 15 4"
                                    style={{strokeDasharray:22, strokeDashoffset: isChecked ? 42 : 66, transition: isChecked ? 'all 0.2s linear 0.15s' : 'all 0.2s linear'}} />
                                </svg>
                              </label>
                              <div className="flex-1 min-w-0">
                                <p className={`text-xs print:text-[11px] font-bold truncate ${isChecked ? 'text-[#942392]' : 'text-foreground'}`}>{emp.name}</p>
                                <p className="text-[8px] print:text-[13px] text-muted-foreground truncate">{emp.user_id || emp.email || ''} · {emp.branch || ''}</p>
                              </div>
                              {isChecked && <span className="text-[10px] print:text-[13px] font-bold text-[#942392] bg-[#942392]/10 px-2 py-0.5 rounded-full">Selected</span>}
                            </div>
                          );
                        })}
                      </>
                    );
                  })()}
                </div>
                {checkedEmployees.length > 0 && (
                  <div className="border-t border-border/50 p-2 flex justify-between items-center">
                    <span className="text-[10px] print:text-[13px] font-bold text-[#942392]">{checkedEmployees.length} selected</span>
                    <Button size="sm" variant="ghost" className="text-[8px] print:text-[13px] h-6 text-red-500 hover:text-red-600" onClick={() => setCheckedEmployees([])}>Clear All</Button>
                  </div>
                )}
              </PopoverContent>
            </Popover>

          {!isDepartmentScoped && !isBranchScoped && (["hr_admin", "managing_director", "operation_manager", "finance_manager"].includes(role) || uniqueBranches.length > 1) && (
            <Select value={selectedBranch} onValueChange={setSelectedBranch}>
              <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[140px] shrink-0 h-9 border-border/60 bg-background/50 focus:ring-[#942392]/20 font-bold text-xs rounded-xl">
                <SelectValue placeholder="All Branches" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="All" className="text-xs print:text-[11px] font-bold">All Branches</SelectItem>
                {(Array.isArray(uniqueBranches) ? uniqueBranches : []).map((br) => (
                  <SelectItem key={br} value={br} className="text-xs print:text-[11px] font-bold">
                    {br === "All" ? "All Branches" : `${br} - ${toProperCase(branchMap[br] || br)}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {!isDepartmentScoped && !isBranchScoped && (["hr_admin", "managing_director", "operation_manager", "finance_manager"].includes(role) || uniqueDepartments.length > 1) && (
            <Select value={selectedDepartment} onValueChange={setSelectedDepartment}>
              <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[150px] shrink-0 h-9 border-border/60 bg-background/50 focus:ring-[#942392]/20 font-bold text-xs rounded-xl">
                <SelectValue placeholder="All Departments" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="All" className="text-xs print:text-[11px] font-bold">All Departments</SelectItem>
                {(Array.isArray(uniqueDepartments) ? uniqueDepartments : []).map((dept) => (
                  <SelectItem key={dept} value={dept} className="text-xs print:text-[11px] font-bold">
                    {toProperCase(dept)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Select value={selectedPosition} onValueChange={setSelectedPosition}>
            <SelectTrigger className="flex-1 min-w-[105px] sm:flex-none sm:w-[140px] shrink-0 h-9 border-border/60 bg-background/50 focus:ring-[#942392]/20 font-bold text-xs rounded-xl">
              <SelectValue placeholder="All Positions" />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="All" className="text-xs print:text-[11px] font-bold">All Positions</SelectItem>
              {(Array.isArray(uniquePositions) ? uniquePositions : []).map((pos) => (
                <SelectItem key={pos} value={pos} className="text-xs print:text-[11px] font-bold capitalize">
                  {pos.replace(/_/g, ' ')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={selectedStatus} onValueChange={setSelectedStatus}>
            <SelectTrigger className="flex-1 min-w-[95px] sm:flex-none sm:w-[120px] shrink-0 h-9 border-border/60 bg-background/50 focus:ring-[#942392]/20 font-bold text-xs rounded-xl">
              <SelectValue placeholder="Status: Active" />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="All" className="text-xs print:text-[11px] font-bold">All Statuses</SelectItem>
              <SelectItem value="Active" className="text-xs print:text-[11px] font-bold">Active Only</SelectItem>
              <SelectItem value="Inactive" className="text-xs print:text-[11px] font-bold">Inactive Only</SelectItem>
              <SelectItem value="Deleted" className="text-xs print:text-[11px] font-bold">Deleted Only</SelectItem>
            </SelectContent>
          </Select>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSearch("");
              setEmpSearchText("");
              setCheckedEmployees([]);
              setSelectedBranch("All");
              setSelectedDepartment("All");
              setSelectedPosition("All");
              setSelectedStatus("All");
            }}
            className="h-9 shrink-0 px-3 border-border/60 bg-background/50 hover:bg-muted font-bold text-xs rounded-xl flex items-center gap-1.5 text-foreground/80 hover:text-foreground transition-all shadow-sm"
            title="Reset all filters"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </Button>
        
          <Badge variant="outline" className="hidden sm:flex ml-auto px-3 py-1.5 text-xs print:text-[11px] font-bold whitespace-nowrap bg-muted/30 border-border/60 h-9 items-center justify-center rounded-md shrink-0">
            Total {loading ? <Skeleton className="ml-2 h-5 w-7 rounded-md" /> : <span className="ml-2 flex items-center justify-center bg-[#942392] text-white rounded-md h-5 min-w-[20px] px-1.5 text-[8px] print:text-[13px] leading-none shrink-0">{filtered.length}</span>}
          </Badge>
      </div>

      <Card className="border-none shadow-sm overflow-hidden bg-card/60 backdrop-blur-md">
        <CardContent className="p-0">
          {loading ? (
            <>
              <div className="hidden md:block overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/30">
                    <TableRow>
                      <TableHead className="py-4 px-6">Staff Member</TableHead>
                      <TableHead className="py-4 px-6">Position</TableHead>
                      <TableHead className="py-4 px-6">Branch</TableHead>
                      <TableHead className="py-4 px-6">Joining Date</TableHead>
                      <TableHead className="py-4 px-6">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-border/50">
                    {([
                      { nameW: "w-44", emailW: "w-32", posW: "w-28", branchW: "w-24", joinW: "w-24" },
                      { nameW: "w-36", emailW: "w-40", posW: "w-24", branchW: "w-32", joinW: "w-20" },
                      { nameW: "w-52", emailW: "w-36", posW: "w-32", branchW: "w-20", joinW: "w-24" },
                      { nameW: "w-40", emailW: "w-28", posW: "w-20", branchW: "w-28", joinW: "w-20" },
                      { nameW: "w-48", emailW: "w-36", posW: "w-28", branchW: "w-24", joinW: "w-24" },
                      { nameW: "w-32", emailW: "w-32", posW: "w-24", branchW: "w-36", joinW: "w-20" },
                      { nameW: "w-44", emailW: "w-40", posW: "w-32", branchW: "w-20", joinW: "w-24" },
                      { nameW: "w-36", emailW: "w-28", posW: "w-24", branchW: "w-28", joinW: "w-20" },
                    ]).map((rowCfg, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="py-4 px-6">
                          <div className="flex items-center gap-4">
                            <Skeleton className="w-10 h-10 rounded-xl shrink-0" />
                            <div className="space-y-1.5">
                              <Skeleton className={`h-4 ${rowCfg.nameW} rounded`} />
                              <Skeleton className={`h-2.5 ${rowCfg.emailW} rounded`} />
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="py-4 px-6">
                          <Skeleton className={`h-3.5 ${rowCfg.posW} rounded`} />
                        </TableCell>
                        <TableCell className="py-4 px-6">
                          <Skeleton className={`h-3.5 ${rowCfg.branchW} rounded`} />
                        </TableCell>
                        <TableCell className="py-4 px-6">
                          <Skeleton className={`h-3.5 ${rowCfg.joinW} rounded`} />
                        </TableCell>
                        <TableCell className="py-4 px-6">
                          <div className="flex items-center gap-2">
                            <Skeleton className="h-6 w-24 rounded-full" />
                            <Skeleton className="h-6 w-20 rounded-full" />
                            <Skeleton className="h-7 w-7 rounded-md" />
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="md:hidden divide-y divide-border/50">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="p-4 flex items-center gap-4">
                    <Skeleton className="w-12 h-12 rounded-2xl shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <Skeleton className={`h-4 ${idx % 2 === 0 ? "w-36" : "w-28"} rounded`} />
                        <Skeleton className="h-5 w-20 rounded-full" />
                      </div>
                      <Skeleton className={`h-3 ${idx % 2 === 0 ? "w-44" : "w-32"} rounded`} />
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              {/* Desktop Table View */}
              <div className="hidden md:block">
                <Table ref={tableRef} wrapperClassName="max-h-[380px] custom-scrollbar">
                  <TableHeader className="bg-slate-50 dark:bg-slate-900 sticky top-0 z-10">
                    <TableRow>
                      <TableHead className="py-4 px-6">Staff Member</TableHead>
                      <TableHead className="py-4 px-6">Position</TableHead>
                      <TableHead className="py-4 px-6">Branch</TableHead>
                      <TableHead className="py-4 px-6">Joining Date</TableHead>
                      <TableHead className="py-4 px-6">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-border/50">
                    {currentItems.length > 0 ? (
                      (Array.isArray(currentItems) ? currentItems : []).map((emp) => (
                        <TableRow 
                          key={emp.user_id || emp.id || emp.email} 
                          className="hover:bg-[#942392]/5 transition-colors cursor-pointer group"
                          onClick={() => handleEmployeeClick(emp)}
                        >
                          <TableCell className="py-4 px-6">
                            <div className="flex items-center gap-4">
                              <div className="w-10 h-10 rounded-xl bg-[#942392]/10 flex items-center justify-center text-xs font-black text-[#942392] group-hover:scale-110 transition-transform">
                                {String(emp.name).split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-foreground group-hover:text-[#942392] transition-colors">{emp.name}</p>
                                <p className="text-[8px] print:text-[13px] text-foreground truncate font-medium">
                                  {[emp.user_id || emp.id, emp.email].filter(Boolean).join(" • ")}
                                </p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="py-4 px-6">
                            <span className="text-xs print:text-[11px] font-bold text-foreground capitalize">
                              {emp.position === "Finance Manager" || emp.position === "finance_manager" ? "Operation Manager" : emp.position.replace(/_/g, ' ')}
                            </span>
                          </TableCell>
                          <TableCell className="py-4 px-6 text-xs print:text-[11px] font-bold text-foreground">
                            <div className="flex flex-col gap-1 items-start">
                              <span>{toProperCase(branchMap[emp.branch] || emp.branch)}</span>
                              {emp.tempBranch && (
                                <Badge variant="outline" className="text-[9px] print:text-[13px] bg-[#a01497]/10 text-[#a01497] border-[#a01497]/20 whitespace-nowrap">
                                  Temp: {toProperCase(branchMap[emp.tempBranch] || emp.tempBranch)}
                                </Badge>
                              )}
                              {emp.assigned_companies && emp.assigned_companies.length > 1 && (
                                <div className="flex flex-wrap gap-1 mt-0.5">
                                  {emp.assigned_companies.map((c: any) => (
                                    <Badge key={c.company_id} variant="outline" className="text-[8px] font-extrabold px-1.5 py-0 h-4 bg-purple-50 text-[#942392] border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800">
                                      {c.company_name}
                                    </Badge>
                                  ))}
                                </div>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="py-4 px-6 whitespace-nowrap">
                            <span className="text-xs print:text-[11px] font-bold text-foreground">
                              {formatJoiningDate(emp.join_date)}
                            </span>
                          </TableCell>
                          <TableCell className="py-4 px-6" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center gap-2">
                              <span className={`inline-flex items-center justify-center px-3 py-1 text-[10px] print:text-[13px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap ${emp.status === 'Active' ? 'bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/20' : emp.status === 'Inactive' ? 'bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/20' : 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-500/10 dark:border-rose-500/20'}`}>
                                  {emp.status === 'Deleted' ? 'Deleted Staff' : `${emp.status} Staff`}
                                </span>
                              {canEditEmployees && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={(e) => handleToggleStatus(e, emp)}
                                  className={`inline-flex items-center justify-center px-3 py-1 h-auto text-[10px] print:text-[13px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap transition-colors ${emp.status === "Active" ? "bg-transparent text-red-600 border-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-500/10 dark:hover:text-red-500" : "bg-transparent text-emerald-600 border-emerald-600 hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-500"}`}
                                >
                                  {emp.status === "Active" ? "Inactive" : "Re-activate"}
                                </Button>
                                )}
                                {canEditEmployees && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    title="Manage Workspace Access (Dual / Multi-Company)"
                                    onClick={(e) => { e.stopPropagation(); handleOpenWorkspaceModal(emp); }}
                                    className="h-7 w-7 p-0 text-[#942392] hover:bg-[#942392]/10 rounded-md"
                                  >
                                    <Building2 className="w-4 h-4" />
                                  </Button>
                                )}
                                {canEditEmployees && emp.status !== "Deleted" && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={(e) => { e.stopPropagation(); setDeleteConfirmEmp(emp); }}
                                    className="h-7 w-7 p-0 text-foreground hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 rounded-md"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                )}
                              </div>
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={5} className="py-12 text-center text-foreground italic font-medium">No employees found matching your search.</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-border/50 max-h-[380px] overflow-y-auto custom-scrollbar">
                {currentItems.length > 0 ? (
                  (Array.isArray(currentItems) ? currentItems : []).map((emp) => (
                    <div 
                      key={emp.user_id || emp.id || emp.email} 
                      className="p-4 active:bg-[#942392]/5 transition-colors flex items-center gap-4 cursor-pointer"
                      onClick={() => handleEmployeeClick(emp)}
                    >
                      <div className="w-12 h-12 rounded-2xl bg-[#942392]/10 flex items-center justify-center text-sm font-black text-[#942392] shrink-0">
                        {String(emp.name).split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <p className="font-black text-sm text-foreground truncate">{emp.name}</p>
                           <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                            <span className={`inline-flex items-center justify-center px-3 py-1 text-[10px] print:text-[13px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap ${emp.status === 'Active' ? 'bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/20' : emp.status === 'Inactive' ? 'bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/20' : 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-500/10 dark:border-rose-500/20'}`}>
                                {emp.status === 'Deleted' ? 'Deleted Staff' : `${emp.status} Staff`}
                                </span>
                            {canEditEmployees && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={(e) => handleToggleStatus(e, emp)}
                                className={`inline-flex items-center justify-center px-3 py-1 h-auto text-[10px] print:text-[13px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-nowrap transition-colors ${emp.status === "Active" ? "bg-transparent text-red-600 border-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-500/10 dark:hover:text-red-500" : "bg-transparent text-emerald-600 border-emerald-600 hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-500"}`}
                              >
                                {emp.status === "Active" ? "Inactive" : "Activate"}
                              </Button>
                                )}
                                {canEditEmployees && emp.status !== "Deleted" && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={(e) => { e.stopPropagation(); setDeleteConfirmEmp(emp); }}
                                    className="h-7 w-7 p-0 text-foreground hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 rounded-md"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                )}
                              </div>
                        </div>
                        <p className="text-[10px] text-foreground/80 truncate font-medium mb-1">
                          {[emp.user_id || emp.id, emp.email].filter(Boolean).join(" • ")}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[10px] print:text-[13px] font-bold text-foreground uppercase tracking-wider">
                          <span className="truncate max-w-[100px]">
                            {emp.position === "Finance Manager" || emp.position === "finance_manager" ? "Operation Manager" : emp.position.replace(/_/g, ' ')}
                          </span>
                          <span className="opacity-30">•</span>
                          <span>{emp.branch}</span>
                          {emp.join_date && (
                            <>
                              <span className="opacity-30">•</span>
                              <span>{formatJoiningDate(emp.join_date)}</span>
                            </>
                          )}
                          {emp.tempBranch && (
                            <>
                              <span className="opacity-30">•</span>
                              <Badge variant="outline" className="text-[9px] print:text-[13px] bg-[#a01497]/10 text-[#a01497] border-[#a01497]/20">
                                Temp: {emp.tempBranch}
                              </Badge>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="py-12 text-center text-foreground italic font-medium p-6">No employees found.</div>
                )}
              </div>

              {/* Pagination Controls */}
              {filtered.length > 0 && (
                <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-gray-100 dark:border-slate-800 gap-4 bg-slate-50/50 dark:bg-slate-900/50">
                  <div className="flex items-center gap-4 text-[10px] print:text-[13px] font-bold text-foreground uppercase tracking-widest">
                    <span>
                      TOTAL SHOWING {indexOfFirstItem + 1} TO {Math.min(indexOfLastItem, filtered.length)} OF {filtered.length} ENTRIES
                    </span>
                    <div className="flex items-center gap-2">
                      <span>Show</span>
                      <Select 
                        value={entriesPerPage.toString()} 
                        onValueChange={(val) => { setEntriesPerPage(Number(val)); setCurrentPage(1); }}
                      >
                        <SelectTrigger className="h-7 text-xs print:text-[11px] font-bold rounded-lg border-border w-[70px]">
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
                      onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                      disabled={currentPage === 1}
                      className="h-8 px-3 text-xs print:text-[11px] font-bold"
                    >
                      {"<"}
                    </Button>
                    <div className="flex items-center gap-1 overflow-x-auto max-w-[150px] sm:max-w-none scrollbar-hide">
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => (
                        <Button
                          key={pageNum}
                          variant={currentPage === pageNum ? "default" : "outline"}
                          size="sm"
                          onClick={() => setCurrentPage(pageNum)}
                          className={`h-8 w-8 p-0 text-xs print:text-[11px] font-bold ${currentPage === pageNum ? 'bg-[#a01497] text-white hover:bg-[#8a1182]' : 'text-slate-600 dark:text-slate-300'}`}
                        >
                          {pageNum}
                        </Button>
                      ))}
                    </div>
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                      disabled={currentPage === totalPages || totalPages === 0}
                      className="h-8 px-3 text-xs print:text-[11px] font-bold"
                    >
                      {">"}
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Temporary Staff Sections for HOD and Branch Leader */}
      {(isHOD || isBranchLeader) && relevantTempStaff.length > 0 && !loading && (
        <div className="mt-8 mb-4 space-y-8">
          {/* On Duty Section */}
          {onDutyTempStaff.length > 0 && (
            <div>
              <h3 className="text-sm font-black uppercase tracking-wider text-foreground mb-4">Temporary Staff On Duty</h3>
              <Card className="border-none shadow-sm overflow-hidden bg-card/60 backdrop-blur-md rounded-[24px]">
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-purple-500/10 text-purple-900 dark:text-purple-100 border-b border-purple-500/20">
                          <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Personnel</th>
                          <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Permanent Branch</th>
                          <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Assignment Period</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {onDutyTempStaff.map((assignment: any) => (
                          <tr key={`duty-${assignment.id}`} className="hover:bg-purple-500/5 transition-colors">
                            <td className="py-4 px-6">
                              <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-purple-500/20 flex items-center justify-center text-[9px] print:text-[13px] font-black text-purple-700 dark:text-purple-300">
                                  {assignment.name ? assignment.name.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase() : "NA"}
                                </div>
                                <div className="min-w-0">
                                  <p className="font-bold text-foreground text-sm">{assignment.name}</p>
                                  <p className="text-[8px] print:text-[13px] text-foreground truncate font-medium uppercase tracking-widest flex items-center gap-1">
                                    <span className="px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300">TEMP</span>
                                    {assignment.employee || assignment.user_id}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-4 px-6 font-semibold text-foreground text-sm">
                              {assignment.primary_branch || "HQ"}
                            </td>
                            <td className="py-4 px-6 text-sm font-semibold text-foreground uppercase">
                              {new Date(assignment.start_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()} - {assignment.end_date ? new Date(assignment.end_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase() : 'ONGOING'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* History Section */}
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-foreground mb-4">History of Temporary Staff</h3>
            <Card className="border-none shadow-sm overflow-hidden bg-card rounded-[24px]">
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-purple-500/10 text-purple-900 dark:text-purple-100 border-b border-purple-500/20">
                        <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Personnel</th>
                        <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Permanent Branch</th>
                        <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Assignment Period</th>
                        <th className="text-left py-4 px-6 text-[10px] print:text-[13px] font-black text-slate-900 dark:text-slate-100 uppercase tracking-widest whitespace-nowrap">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {relevantTempStaff.map((assignment: any) => {
                        const start = new Date(assignment.start_date);
                        const end = assignment.end_date ? new Date(assignment.end_date) : new Date('2099-12-31');
                        start.setHours(0, 0, 0, 0);
                        end.setHours(23, 59, 59, 999);
                        const now = new Date();

                        const isDuty = assignment.status === 'Active' && now >= start && now <= end;
                        const isUpcoming = assignment.status === 'Active' && now < start;
                        const isCompleted = assignment.status === 'Completed' || (assignment.status === 'Active' && now > end);

                        let statusText = assignment.status;
                        let badgeClass = 'bg-slate-50 text-slate-700 border-slate-300 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-700';

                        if (isDuty) {
                          statusText = 'ON DUTY';
                          badgeClass = 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
                        } else if (isUpcoming) {
                          statusText = 'UPCOMING';
                          badgeClass = 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
                        } else if (isCompleted) {
                          statusText = 'COMPLETED';
                          badgeClass = 'bg-slate-50 text-slate-700 border-slate-300 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-700';
                        } else if (assignment.status === 'Cancelled') {
                          statusText = 'CANCELLED';
                          badgeClass = 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
                        }

                        return (
                          <tr key={`hist-${assignment.id}`} className="hover:bg-purple-500/5 transition-colors">
                            <td className="py-4 px-6">
                              <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-purple-500/20 flex items-center justify-center text-[9px] print:text-[13px] font-black text-purple-700 dark:text-purple-300">
                                  {assignment.name ? assignment.name.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase() : "NA"}
                                </div>
                                <div className="min-w-0">
                                  <p className="font-bold text-foreground text-sm">{assignment.name}</p>
                                  <p className="text-[8px] print:text-[13px] text-foreground truncate font-medium uppercase tracking-widest flex items-center gap-1">
                                    {assignment.employee || assignment.user_id}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-4 px-6 font-semibold text-foreground text-sm">
                              {assignment.primary_branch || "HQ"}
                            </td>
                            <td className="py-4 px-6 text-sm font-semibold text-foreground uppercase">
                              {new Date(assignment.start_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()} - {assignment.end_date ? new Date(assignment.end_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase() : 'ONGOING'}
                            </td>
                            <td className="py-4 px-6 text-xs font-semibold">
                              <span className={`inline-flex items-center justify-center px-3 py-1 rounded-full text-[10px] print:text-[12px] uppercase tracking-wider font-bold border ${badgeClass}`}>
                                {statusText}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Manage Workspace Access Dialog (Assign staff to 1 or both workspaces) */}
      <Dialog open={workspaceModalOpen} onOpenChange={setWorkspaceModalOpen}>
        <DialogContent className="max-w-md p-0 overflow-hidden rounded-2xl border-none shadow-2xl">
          <DialogHeader className="bg-[#942392] p-5 text-white">
            <DialogTitle className="text-base font-black uppercase tracking-tight text-white flex items-center gap-2">
              <Building2 className="w-5 h-5" />
              <span>Workspace Access Assignment</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-white/80 font-medium">
              Assign {workspaceEmployee?.name} to one or both company workspaces.
            </DialogDescription>
          </DialogHeader>

          <div className="p-5 space-y-4">
            <div className="p-3 rounded-xl bg-purple-50/60 dark:bg-purple-950/20 border border-purple-200/60 dark:border-purple-800/40 text-xs">
              <p className="font-bold text-[#942392] mb-1">Dual Workspace Access</p>
              <p className="text-muted-foreground text-[11px] leading-relaxed">
                If checked, this staff member will appear in both workspaces and can access operations across entities.
              </p>
            </div>

            {loadingWorkspaceModal ? (
              <div className="space-y-3">
                {Array.from({ length: 2 }).map((_, idx) => (
                  <div key={idx} className="flex items-center justify-between p-3.5 rounded-xl border border-border/70 bg-background">
                    <div className="flex items-center gap-3">
                      <Skeleton className="w-9 h-9 rounded-lg shrink-0" />
                      <div className="space-y-1.5">
                        <Skeleton className={`h-3.5 ${idx === 0 ? "w-28" : "w-36"} rounded`} />
                        <Skeleton className="h-2.5 w-20 rounded" />
                      </div>
                    </div>
                    <Skeleton className="h-8 w-28 rounded-xl" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {companies.map((c) => {
                  const assignment = userCompanyAssignments.find(a => a.company_id === c.id);
                  const isAssigned = Boolean(assignment && assignment.status === 'active');
                  return (
                    <div
                      key={c.id}
                      className="flex items-center justify-between p-3.5 rounded-xl border border-border/70 hover:border-[#942392]/50 bg-background transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-[#942392]/10 text-[#942392] font-black flex items-center justify-center text-xs">
                          {c.company_name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-xs font-black text-foreground">{c.company_name}</p>
                          <p className="text-[10px] text-muted-foreground font-medium">
                            {c.company_type === 'main' ? 'Main Company' : 'Subsidiary Entity'}
                          </p>
                        </div>
                      </div>

                      <Button
                        size="sm"
                        disabled={savingWorkspaceAccess}
                        variant={isAssigned ? "default" : "outline"}
                        onClick={() => handleToggleCompanyAccess(c.id, isAssigned)}
                        className={isAssigned 
                          ? "bg-[#942392] hover:bg-[#7b1d7a] text-white font-bold text-xs h-8 px-3 rounded-xl"
                          : "font-bold text-xs h-8 px-3 rounded-xl border-dashed"
                        }
                      >
                        {isAssigned ? "Assigned (Active)" : "+ Assign Access"}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <DialogFooter className="p-4 border-t border-border/50 bg-muted/20">
            <Button
              variant="outline"
              onClick={() => setWorkspaceModalOpen(false)}
              className="w-full rounded-xl font-bold text-xs h-9"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Employee Details */}
      <StaffProfileDialog 
        employeeId={selectedEmployee?.user_id} 
        isOpen={isModalOpen} 
        onClose={() => setIsModalOpen(false)} 
      />

      {/* LEAVE FORMS DIALOG */}
      <Dialog open={!!viewLeaveStatus} onOpenChange={(open) => !open && setViewLeaveStatus(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-hidden p-0 border-0 border-none shadow-2xl rounded-2xl flex flex-col">
          <div className="print:hidden flex flex-col flex-1 overflow-hidden">
            <DialogHeader className="bg-[#942392] p-6 text-white shrink-0 border-none">
              <DialogTitle className="flex items-center gap-2 text-white">
                <FileText className="h-5 w-5 text-white/90" />
                {viewLeaveStatus} Leaves - {selectedEmployee?.name}
              </DialogTitle>
              <DialogDescription className="text-white/80">
                Review the submitted leave forms with this status.
              </DialogDescription>
            </DialogHeader>

            <div className="p-6 overflow-y-auto flex-1">

          {loadingLeaves ? (
            <div className="border border-border/50 rounded-xl overflow-hidden mt-2">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead className="text-[8px]">Leave Type</TableHead>
                    <TableHead className="text-[8px]">Start Date</TableHead>
                    <TableHead className="text-[8px]">End Date</TableHead>
                    <TableHead className="text-[8px]">Days</TableHead>
                    <TableHead className="text-[8px] text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <TableRow key={idx}>
                      <TableCell><Skeleton className={`h-3.5 ${idx % 2 === 0 ? "w-28" : "w-20"} rounded`} /></TableCell>
                      <TableCell><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                      <TableCell><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                      <TableCell><Skeleton className="h-3.5 w-8 rounded" /></TableCell>
                      <TableCell className="text-right"><Skeleton className="h-7 w-16 rounded ml-auto" /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="space-y-4 mt-2">
              {employeeLeaves.filter(req => {
                const status = (req.status || "").toLowerCase().trim();
                const viewStatus = (viewLeaveStatus || "").toLowerCase().trim();
                if (viewStatus === "pending") return status.includes("pending");
                return status === viewStatus;
              }).length === 0 ? (
                <p className="text-sm text-center text-foreground p-4 italic">No {viewLeaveStatus?.toLowerCase()} leave records found for this staff member.</p>
              ) : (
                <div className="border border-border/50 rounded-xl overflow-hidden">
                  <Table>
                    <TableHeader className="bg-muted/50">
                      <TableRow>
                        <TableHead className="text-[8px] print:text-[13px]">Leave Type</TableHead>
                        <TableHead className="text-[8px] print:text-[13px]">Start Date</TableHead>
                        <TableHead className="text-[8px] print:text-[13px]">End Date</TableHead>
                        <TableHead className="text-[8px] print:text-[13px]">Days</TableHead>
                        <TableHead className="text-[8px] print:text-[13px] text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {employeeLeaves
                        .filter(req => {
                          const status = (req.status || "").toLowerCase().trim();
                          const viewStatus = (viewLeaveStatus || "").toLowerCase().trim();
                          if (viewStatus === "pending") return status.includes("pending");
                          return status === viewStatus;
                        })
                        .map(req => {
                          const fromStr = new Date(req.start_date).toLocaleDateString('ms-MY', { day: '2-digit', month: '2-digit', year: 'numeric' });
                          const toStr = new Date(req.end_date).toLocaleDateString('ms-MY', { day: '2-digit', month: '2-digit', year: 'numeric' });
                          return (
                            <TableRow key={req.leave_id} className="cursor-pointer hover:bg-muted/30 transition-colors" onClick={() => setSelectedLeaveFormDetail(req)}>
                              <TableCell className="font-bold text-xs">{req.leave_type}</TableCell>
                              <TableCell className="text-xs">{fromStr}</TableCell>
                              <TableCell className="text-xs">{toStr}</TableCell>
                              <TableCell className="text-xs print:text-[11px] font-bold">{Number(req.days || 0).toFixed(1)} Days</TableCell>
                              <TableCell className="text-right">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-[8px] print:text-[13px] bg-[#942392] text-white hover:bg-[#5c0073] font-bold"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedLeaveFormDetail(req);
                                  }}
                                >
                                  View Form
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* LEAVE APPLICATION DETAIL DIALOG (MATCHES LEAVE ADMIN) */}
      <Dialog open={!!selectedLeaveFormDetail} onOpenChange={(open) => !open && setSelectedLeaveFormDetail(null)}>
        <DialogContent className="max-w-3xl w-[calc(100vw-1.5rem)] sm:w-[95vw] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-2.5rem)] sm:max-h-[90vh] overflow-y-auto border-none shadow-2xl rounded-2xl sm:rounded-[32px] p-0 safe-area-bottom">
          {selectedLeaveFormDetail && (() => {
            const req = selectedLeaveFormDetail;
            const fromStr = new Date(req.start_date).toLocaleDateString('ms-MY', { day: '2-digit', month: '2-digit', year: 'numeric' });
            const toStr = new Date(req.end_date).toLocaleDateString('ms-MY', { day: '2-digit', month: '2-digit', year: 'numeric' });
            return (
              <>
                <div className="px-4 py-3.5 pr-11 sm:p-6 bg-gradient-to-br from-[#942392] to-[#a855f7] text-white print:hidden">
                  <DialogHeader className="text-left space-y-1">
                    <DialogTitle className="flex items-center gap-2.5 sm:gap-3 text-white text-base sm:text-xl font-black tracking-tight">
                      <FileText className="h-5 w-5 sm:h-6 sm:w-6 shrink-0" />
                      Leave Application Detail
                    </DialogTitle>
                    <DialogDescription className="text-white/80 font-bold uppercase text-[9px] sm:text-[10px] print:text-[13px] tracking-widest">
                      HR Approval Registry • ID: {req.leave_id}
                    </DialogDescription>
                  </DialogHeader>
                </div>

                <div id="leave-form-print" ref={printRef} className="p-3 sm:p-6 print:p-6 space-y-3 sm:space-y-4">
                  <div className="rounded-2xl sm:rounded-[24px] border border-border/50 p-3.5 sm:p-6 print:p-6 space-y-4 bg-card shadow-sm">
                    <div className="text-center border-b-2 border-foreground/50 dark:border-purple-500/50 pb-4">
                      <h2 className="text-2xl print:text-4xl font-black tracking-tighter text-foreground dark:text-purple-400">RAYHAR GROUP</h2>
                      <p className="text-[10px] print:text-xs font-black tracking-[0.2em] print:tracking-[0.3em] uppercase opacity-60 dark:text-purple-300">Permohonan Cuti Kakitangan</p>
                    </div>

                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <User className="w-4 h-4 text-[#942392]" />
                        <h3 className="text-[10px] print:text-[13px] font-black uppercase tracking-[0.2em]">Maklumat Kakitangan</h3>
                      </div>

                      <div className="grid grid-cols-2 gap-4 print:gap-y-6 print:gap-x-8 text-xs print:text-[11px] font-bold">
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[9px] print:text-[13px] uppercase font-black text-slate-950 dark:text-slate-50">Nama Penuh</span>
                          <p className="border-b pb-1 print:pb-2 border-border/40 truncate">{selectedEmployee?.name}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[9px] print:text-[13px] uppercase font-black text-slate-950 dark:text-slate-50">Cawangan</span>
                          <p className="border-b pb-1 print:pb-2 border-border/40">{selectedEmployee?.branch || "HQ"}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[9px] print:text-[13px] uppercase font-black text-slate-950 dark:text-slate-50">Jenis Cuti</span>
                          <p className="border-b pb-1 print:pb-2 border-border/40">{req.leave_type}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[9px] print:text-[13px] uppercase font-black text-slate-950 dark:text-slate-50">Status</span>
                          <p className={`font-black uppercase ${
                            req.status === "Rejected" ? "text-rose-600" :
                            req.status === "Approved" ? "text-emerald-600" :
                            "text-[#942392]"
                          }`}>
                            {req.status}
                            <LeaveStatusDecisionBy
                              status={req.status}
                              approvalHistory={Array.isArray(req.approval_history) ? req.approval_history : []}
                              approverRole={req.approver_role}
                              branch={selectedEmployee?.branch}
                              department={selectedEmployee?.department}
                            />
                          </p>
                        </div>
                      </div>
                    </div>

                    {!(req.leave_type === "Replacement Leave" || req.leave_type === "Cuti Ganti") ? (
                      <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-4 print:gap-x-8 text-xs print:text-[11px] font-bold">
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[9px] print:text-[13px] uppercase font-black text-slate-950 dark:text-slate-50">Dari</span>
                          <p className="border-b pb-1 print:pb-2 border-border/40 font-bold text-foreground">{req.from}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[9px] print:text-[13px] uppercase font-black text-slate-950 dark:text-slate-50">Hingga</span>
                          <p className="border-b pb-1 print:pb-2 border-border/40 font-bold text-foreground">{req.to}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[9px] print:text-[13px] uppercase font-black text-slate-950 dark:text-slate-50">Bilangan Hari</span>
                          <p className="border-b pb-1 print:pb-2 border-border/40 font-bold text-foreground">{Number(req.days || 0).toFixed(1)} Days</p>
                        </div>
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[9px] print:text-[13px] uppercase font-black text-slate-950 dark:text-slate-50">Baki Layak</span>
                          <p className="border-b pb-1 print:pb-2 border-border/40 font-bold text-foreground">{req.balance !== undefined && req.balance !== null ? `${Number(req.balance).toFixed(1)} Days` : "-"}</p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between p-3 bg-muted/30 rounded-[20px] border border-border/50">
                        <span className="text-[10px] print:text-[13px] font-black uppercase text-slate-950 dark:text-slate-50 tracking-wider pl-2">Jumlah Hari Cuti Ganti</span>
                        <div className="text-center bg-white dark:bg-slate-900 rounded-[14px] border border-border/50 px-6 py-1.5 shadow-sm flex flex-col justify-center">
                          <p className="text-[9px] print:text-[13px] uppercase font-black text-[#942392]">Hari</p>
                          <p className="font-black text-lg text-[#942392] leading-none mt-0.5">{req.days}</p>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <p className="text-[9px] print:text-[13px] uppercase font-black text-slate-950 dark:text-slate-50">Sebab / Tujuan</p>
                      <p className="rounded-[16px] border border-border/40 p-4 font-bold text-foreground bg-muted/10 text-xs print:text-[11px] leading-relaxed">
                        {getCleanReason(req.reason) || "-"}
                      </p>
                    </div>

                    {/* Conditional Fields: Cuti Ganti */}
                    {(req.leave_type === "Replacement Leave" || req.leave_type === "Cuti Ganti") && (() => {
                      const rows = parseCutiGantiRows(
                        req.reason,
                        req.cuti_ganti_tarikh,
                        req.cuti_ganti_hari,
                        req.cuti_ganti_jam
                      );
                      return (
                        <div className="space-y-3">
                          <p className="text-[10px] print:text-[13px] font-black uppercase text-blue-600 opacity-80 tracking-widest px-1">Butiran Cuti Ganti</p>
                          <div className="border border-blue-500/20 rounded-[20px] overflow-hidden bg-blue-500/5">
                            <Table>
                              <TableHeader>
                                <TableRow className="bg-blue-500/10 hover:bg-blue-500/10 border-b border-blue-500/20">
                                  <TableHead className="py-2.5 px-4 text-[8px] print:text-[13px]">Tarikh Cuti</TableHead>
                                  <TableHead className="py-2.5 px-4 text-[8px] print:text-[13px]">Tarikh/Hari Cuti Ganti</TableHead>
                                  <TableHead className="py-2.5 px-4 text-[8px] print:text-[13px]">Keterangan / Tugasan</TableHead>
                                  <TableHead className="py-2.5 px-4 text-[8px] print:text-[13px] text-right">Jam Bekerja</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody className="divide-y divide-blue-500/10 font-bold text-foreground/80">
                                {rows.map((row, idx) => (
                                  <TableRow key={idx} className="hover:bg-blue-500/5">
                                    <TableCell className="py-2 px-4">{row.tarikhCuti || "-"}</TableCell>
                                    <TableCell className="py-2 px-4">{row.tarikhGanti || "-"}</TableCell>
                                    <TableCell className="py-2 px-4 whitespace-normal break-words max-w-[200px] text-[9px] print:text-[13px] text-blue-900/80 font-medium">{row.keterangan || "-"}</TableCell>
                                    <TableCell className="py-2 px-4 text-right">{row.jamGanti || 0} Jam</TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Conditional Fields: Cuti Tanpa Gaji */}
                    {(req.leave_type === "Unpaid Leave" || req.leave_type === "Cuti Tanpa Gaji") && (
                      <div className="grid grid-cols-2 gap-4 print:gap-y-6 print:gap-x-8 text-[8px] print:text-[13px] border rounded-[20px] p-4 bg-rose-500/5 border-rose-500/20">
                        <div>
                          <p className="uppercase font-black text-rose-600 opacity-60">No. Tel H/P</p>
                          <p className="font-black mt-0.5">{req.cuti_tanpa_gaji_phone || "-"}</p>
                        </div>
                        <div>
                          <p className="uppercase font-black text-rose-600 opacity-60">Tandatangan</p>
                          <p className="font-black mt-0.5 text-rose-700">
                            {req.cuti_tanpa_gaji_signature ? "âœ“ DISAHKAN" : "TIADA PENGESAHAN"}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Conditional Fields: Cuti Sakit (MC) */}
                    {(req.leave_type === "Sick Leave" || req.leave_type === "Cuti Sakit") && req.mc_file_url && (
                      <div className="p-4 bg-purple-500/10 border border-purple-500/20 rounded-[16px] flex items-center justify-between group print:hidden">
                        <div className="flex items-center gap-3">
                          <FileText className="w-5 h-5 text-[#942392]" />
                          <span className="text-[10px] print:text-[13px] font-black text-[#942392] uppercase tracking-widest">MC Attachment</span>
                        </div>
                      <div className="flex items-center gap-2">
                        <a
                          href={sanitizeUrl(getMcAttachmentUrl(req.mc_file_url) || safeFileUrl(req.mc_file_url, "about:blank"))}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[10px] print:text-[13px] font-black uppercase tracking-widest bg-[#942392] text-white px-4 py-2 rounded-xl hover:bg-[#5e0080] transition-colors shadow-lg"
                        >
                          View File
                        </a>
                        <button
                          onClick={async (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            try {
                              const empName = req.employee || req.full_name || "UNKNOWN";
                              const branchName = req.branch || "HQ";
                              const leaveType = req.type || req.leave_type || "MC";
                              
                              let originalExt = "pdf";
                              if (req.mc_file_url) {
                                const match = req.mc_file_url.match(/\.([a-zA-Z0-9]+)$/);
                                if (match) {
                                  originalExt = match[1];
                                }
                              }
                              const filename = `${empName} - ${branchName} - ${leaveType}.${originalExt}`;
                              
                              await downloadUploadedFile(req.mc_file_url, filename);
                            } catch (err) {
                              import("react-hot-toast").then(({ toast }) => toast.error("Failed to download file"));
                            }
                          }}
                          className="flex items-center justify-center gap-1.5 h-8 px-3 rounded-md border border-[#942392]/20 text-[#942392] hover:bg-[#942392] hover:text-white transition-colors"
                          title="Download File"
                        >
                          <Download className="w-4 h-4" />
                          <span className="text-[10px] font-bold uppercase tracking-wider hidden sm:inline-block">Download File</span>
                        </button>
                      </div>
                      </div>
                    )}

                    {/* Maklumat Waris Section */}
                    <div className="pt-4 border-t border-border/50 space-y-4">
                      <div className="flex items-center gap-2">
                        <PhoneCall className="w-4 h-4 text-rose-500" />
                        <h3 className="text-[10px] print:text-[13px] font-black uppercase tracking-[0.2em]">Maklumat Waris (Kecemasan)</h3>
                      </div>
                      <div className="grid grid-cols-2 gap-4 print:gap-y-6 print:gap-x-8 bg-muted/20 print:bg-transparent print:border-none p-4 print:px-0 rounded-[20px]">
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[10px] print:text-[13px] font-black text-slate-950 dark:text-slate-50 uppercase">Nama</span>
                          <p className="text-xs print:text-[11px] font-bold truncate">{req.waris_nama || "-"}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[10px] print:text-[13px] font-black text-slate-950 dark:text-slate-50 uppercase">Hubungan</span>
                          <p className="text-xs print:text-[11px] font-bold truncate">{req.waris_hubungan || "-"}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[10px] print:text-[13px] font-black text-slate-950 dark:text-slate-50 uppercase">No. Telefon</span>
                          <p className="text-xs print:text-[11px] font-bold text-foreground">{req.waris_phone || "-"}</p>
                        </div>
                        <div className="space-y-1 print:space-y-1.5">
                          <span className="text-[10px] print:text-[13px] font-black text-slate-950 dark:text-slate-50 uppercase">Alamat</span>
                          <p className="text-xs print:text-[11px] font-bold break-words">{req.waris_alamat || "-"}</p>
                        </div>
                      </div>
                    </div>

                    {/* Approval History Timeline */}
                    {req.approval_history && req.approval_history.length > 0 && (
                      <div className="space-y-4 pt-4 border-t border-border/50">
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-[#942392]" />
                          <h3 className="text-[10px] print:text-[13px] font-black uppercase tracking-[0.2em]">
                            Approval History
                          </h3>
                        </div>
                        <div className="relative space-y-4 before:absolute before:inset-0 before:ml-4 before:-translate-x-px before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-border/50 before:to-transparent">
                          {(Array.isArray(req.approval_history) ? req.approval_history : []).map((history: any, idx: number) => (
                            <div key={idx} className="relative flex items-start gap-4">
                              <div className={`absolute left-4 -translate-x-1/2 flex h-2 w-2 items-center justify-center rounded-full border border-white dark:border-slate-900 ${history.status === 'Approved' ? 'bg-emerald-500' : 'bg-rose-500'} z-10`} />
                              <div className="ml-6 flex-1 bg-muted/30 rounded-[16px] p-3 border border-border/40">
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <div className="flex items-center gap-2">
                                    <span className={`text-[10px] print:text-[13px] font-black uppercase px-2 py-0.5 rounded-md ${history.status === 'Approved' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-rose-500/10 text-rose-600'}`}>
                                      {history.status}
                                    </span>
                                    <span className="text-[10px] print:text-[13px] font-black text-foreground/70">
                                      by {history.approver_name || history.approver_id}
                                    </span>
                                  </div>
                                  <span className="text-[10px] print:text-[13px] font-black text-foreground/50">
                                    {new Date(history.created_at).toLocaleDateString('ms-MY')}
                                  </span>
                                </div>
                                {history.remarks && (
                                  <p className="text-[8px] print:text-[13px] italic text-foreground bg-white/50 dark:bg-black/20 p-2 rounded-lg mt-1">
                                    "{history.remarks}"
                                  </p>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="hidden print:block pt-24 mt-12 pb-2">
                      <div className="grid grid-cols-2 gap-16">
                        <div className="border-t border-foreground pt-2 text-center">
                          <p className="text-[10px] print:text-[13px] font-bold uppercase">Tandatangan Kakitangan</p>
                        </div>
                        <div className="border-t border-foreground pt-2 text-center">
                          <p className="text-[10px] print:text-[13px] font-bold uppercase">Kelulusan Pengurus / HR</p>
                        </div>
                      </div>
                      <p className="text-[9px] print:text-[13px] text-center italic mt-4 text-foreground">
                        Borang ini sah digunakan sebagai bukti rasmi cuti kakitangan setelah mendapat kelulusan pihak pengurusan.
                      </p>
                    </div>

                    <p className="text-[8px] print:text-[13px] text-center italic text-muted-foreground pt-4 print:hidden">
                      Borang ini sah digunakan sebagai bukti rasmi cuti kakitangan setelah mendapat kelulusan pihak pengurusan.
                    </p>

                    <div className="pt-4 flex justify-end gap-3 print:hidden">
                      <Button
                        type="button"
                        variant="outline"
                        className="gap-2 border-[#942392] text-[#942392] hover:bg-[#942392]/5 rounded-xl font-black text-[8px] print:text-[13px] uppercase tracking-widest px-6"
                        onClick={async () => {
                          const originalTitle = document.title;
                          const empName = selectedEmployee?.name || selectedEmployee?.full_name || "UNKNOWN";
                          const branch = selectedEmployee?.branch || selectedEmployee?.branch_code || "HQ";
                          document.title = `LEAVE REQUEST ( ${empName.toUpperCase()} - ${branch.toUpperCase()} )`;
                          if (req.mc_file_url) {
                            await preloadImage(getMcAttachmentUrl(req.mc_file_url), safeFileUrl(req.mc_file_url));
                            await new Promise((r) => setTimeout(r, 200));
                          }
                          handlePrint();
                          setTimeout(() => {
                            document.title = originalTitle;
                          }, 500);
                        }}
                      >
                        <Printer className="w-4 h-4" /> Save to PDF
                      </Button>
                    </div>

                    </div>
                {/* Print-only MC Document Page */}
                    {(req.leave_type === "Sick Leave" || req.leave_type === "Cuti Sakit") && req.mc_file_url && (
                      <div 
                        className="opacity-0 h-0 w-0 overflow-hidden absolute print:static print:opacity-100 print:h-auto print:w-full print:break-before-page print:pt-6 print:border-2 print:border-black print:p-6 print:mt-6 print:overflow-visible"
                        style={{
                          pageBreakBefore: "always",
                          breakBefore: "page",
                          pageBreakInside: "avoid",
                          breakInside: "avoid"
                        }}
                      >
                        <div className="text-center mb-6">
                          <h2 className="text-xl font-bold uppercase tracking-widest text-black border-b-2 border-black inline-block pb-2">MC DOCUMENT</h2>
                        </div>
                        {isPdfUrl(req.mc_file_url) ? (
                          <div className="p-8 border-2 border-slate-300 rounded-xl text-center my-6 space-y-3 bg-slate-50/50">
                            <FileText className="w-12 h-12 mx-auto text-[#942392]" />
                            <p className="font-black text-sm uppercase text-slate-800 tracking-wider">Lampiran Sijil Cuti Sakit (Format PDF)</p>
                            <p className="text-xs text-slate-600 font-mono break-all">{req.mc_file_url.split('/').pop()}</p>
                            <p className="text-xs text-slate-500 italic mt-2">Dokumen ini telah dilampirkan dalam format PDF. Sila guna butang &quot;View File&quot; atau &quot;Download File&quot; dalam portal untuk melihat fail asal.</p>
                          </div>
                        ) : (
                          <div className="w-full flex items-center justify-center max-h-[750px]">
                            <img 
                              src={sanitizeUrl(getMcAttachmentUrl(req.mc_file_url) || safeFileUrl(req.mc_file_url, "about:blank"))} 
                              alt="MC Attachment" 
                              className="max-w-full max-h-[750px] object-contain block mx-auto"
                              onError={(e) => {
                                const currentSrc = e.currentTarget.src;
                                if (currentSrc.includes('supabase.co')) {
                                  e.currentTarget.src = sanitizeUrl(safeFileUrl(req.mc_file_url, "about:blank"));
                                }
                              }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      
      {/* Status Confirmation Modal */}
      <Dialog open={!!statusConfirmEmp} onOpenChange={(open) => !open && setStatusConfirmEmp(null)}>
        <DialogContent className="sm:max-w-[420px] p-6 sm:p-7 border border-slate-100 dark:border-slate-800 bg-white dark:bg-card shadow-2xl rounded-xl [&>button]:hidden">
          {statusConfirmEmp?.status === "Active" ? (
            <div className="flex flex-col items-center text-center">
              <div className="w-14 h-14 rounded-xl bg-[#FEF3C7] dark:bg-amber-950/40 flex items-center justify-center mb-4">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 28 24"
                  className="w-8 h-7"
                  aria-hidden="true"
                >
                  <defs>
                    <mask id="inactive-users-mask">
                      <rect width="28" height="24" fill="white" />
                      {/* Separation halo around center person */}
                      <circle cx="12.5" cy="7.5" r="4.3" fill="black" />
                      <path d="M5.4 19.5c0-3.9 3.1-6.5 7.1-6.5s7.1 2.6 7.1 6.5" fill="black" />
                      {/* Redraw center person inside halo */}
                      <circle cx="12.5" cy="7.5" r="3.3" fill="white" />
                      <path d="M6.6 19.5c0-3.2 2.6-5.4 5.9-5.4s5.9 2.2 5.9 5.4" fill="white" />
                      {/* Separation halo around bottom-right X badge */}
                      <circle cx="20.5" cy="17.5" r="5.3" fill="black" />
                      {/* Redraw badge circle */}
                      <circle cx="20.5" cy="17.5" r="4.3" fill="white" />
                      {/* Cutout X inside badge */}
                      <path
                        d="M18.9 15.9l3.2 3.2M22.1 15.9l-3.2 3.2"
                        stroke="black"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                    </mask>
                  </defs>
                  <g fill="#D97706" mask="url(#inactive-users-mask)">
                    {/* Left person */}
                    <circle cx="6" cy="9.2" r="2.6" />
                    <path d="M1.5 18.2c0-2.6 2-4.4 4.5-4.4s4.5 1.8 4.5 4.4" />
                    {/* Right person */}
                    <circle cx="19" cy="9.2" r="2.6" />
                    <path d="M14.5 18.2c0-2.6 2-4.4 4.5-4.4s4.5 1.8 4.5 4.4" />
                    {/* Center person */}
                    <circle cx="12.5" cy="7.5" r="3.3" />
                    <path d="M6.6 19.5c0-3.2 2.6-5.4 5.9-5.4s5.9 2.2 5.9 5.4" />
                    {/* Bottom-right X badge */}
                    <circle cx="20.5" cy="17.5" r="4.3" />
                  </g>
                </svg>
              </div>

              <DialogHeader className="space-y-2 text-center sm:text-center">
                <DialogTitle className="text-lg font-bold text-slate-900 dark:text-white text-center">
                  Mark Employee as Inactive?
                </DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-2 text-center">
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      Are you sure you want to mark{" "}
                      <strong className="font-semibold text-slate-900 dark:text-white">
                        {statusConfirmEmp?.name}
                      </strong>{" "}
                      from{" "}
                      <strong className="font-semibold text-slate-900 dark:text-white">
                        {statusConfirmEmp?.branch}
                      </strong>{" "}
                      as Inactive?
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      This action is temporary and can be reversed later. The employee&apos;s records will be retained.
                    </p>
                  </div>
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-2 gap-3 mt-6 w-full">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStatusConfirmEmp(null)}
                  className="bg-[#F8F9FA] hover:bg-slate-200/70 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 w-full font-semibold text-sm px-5 h-10 rounded-lg shadow-none"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={confirmToggleStatus}
                  className="bg-[#D97706] hover:bg-[#B45309] text-white w-full font-semibold text-sm px-5 h-10 rounded-lg shadow-sm"
                >
                  Yes, Mark Inactive
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center text-center">
              <div className="w-14 h-14 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center mb-4">
                <Users className="w-7 h-7 text-emerald-600 dark:text-emerald-400" />
              </div>

              <DialogHeader className="space-y-2 text-center sm:text-center">
                <DialogTitle className="text-lg font-bold text-slate-900 dark:text-white text-center">
                  Reactivate Employee?
                </DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-2 text-center">
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      Are you sure you want to reactivate{" "}
                      <strong className="font-semibold text-slate-900 dark:text-white">
                        {statusConfirmEmp?.name}
                      </strong>
                      ?
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      This action will restore the employee&apos;s active status and grant them system access.
                    </p>
                  </div>
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-2 gap-3 mt-6 w-full">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStatusConfirmEmp(null)}
                  className="bg-[#F8F9FA] hover:bg-slate-200/70 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 w-full font-semibold text-sm px-5 h-10 rounded-lg shadow-none"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={confirmToggleStatus}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white w-full font-semibold text-sm px-5 h-10 rounded-lg shadow-sm"
                >
                  Yes, Reactivate
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog open={!!deleteConfirmEmp} onOpenChange={(open) => !open && setDeleteConfirmEmp(null)}>
        <DialogContent className="sm:max-w-[420px] p-6 sm:p-7 border border-slate-100 dark:border-slate-800 bg-white dark:bg-card shadow-2xl rounded-xl [&>button]:hidden">
          <div className="flex flex-col items-center text-center">
            <div className="w-14 h-14 rounded-xl bg-[#FDECEB] dark:bg-red-950/40 flex items-center justify-center mb-4">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#E70D0D"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-7 h-7"
                aria-hidden="true"
              >
                <path d="M4 7h16" />
                <path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12" />
                <path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3" />
                <path d="M10 12l4 4m0 -4l-4 4" />
              </svg>
            </div>

            <DialogHeader className="space-y-2 text-center sm:text-center">
              <DialogTitle className="text-lg font-bold text-slate-900 dark:text-white text-center">
                Confirm Delete Employee?
              </DialogTitle>
              <DialogDescription asChild>
                <div className="space-y-2 text-center">
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Are you sure you want to permanently delete{" "}
                    <strong className="font-semibold text-slate-900 dark:text-white">
                      {deleteConfirmEmp?.name}
                    </strong>{" "}
                    from{" "}
                    <strong className="font-semibold text-slate-900 dark:text-white">
                      {deleteConfirmEmp?.branch}
                    </strong>
                    ?
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    This action is permanent and cannot be undone or recovered. All employee records associated with this account will be deleted.
                  </p>
                </div>
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-2 gap-3 mt-6 w-full">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteConfirmEmp(null)}
                className="bg-[#F8F9FA] hover:bg-slate-200/70 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 w-full font-semibold text-sm px-5 h-10 rounded-lg shadow-none"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={handleDeleteEmployee}
                className="bg-[#E70D0D] hover:bg-[#c80b0b] text-white w-full font-semibold text-sm px-5 h-10 rounded-lg shadow-sm"
              >
                Yes, Delete
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add User Modal - 4-Column Desktop Layout */}
      <Dialog open={isAddModalOpen} onOpenChange={setIsAddModalOpen}>
        <DialogContent className="sm:max-w-4xl md:max-w-5xl lg:max-w-6xl w-full max-h-[90vh] flex flex-col gap-0 overflow-hidden p-0 border-0 border-none shadow-2xl rounded-3xl [&>button]:text-white [&>button]:hover:text-white/80 bg-card">
          <DialogHeader className="bg-[#942392] px-6 py-5 text-white border-b border-white/20 shrink-0 text-left">
            <DialogTitle className="text-white font-black uppercase tracking-tight text-lg m-0">Add New Staff</DialogTitle>
            <DialogDescription className="text-white/80 text-xs font-bold uppercase tracking-wider m-0 mt-1">
              Create a new user account for an employee with designated company, branch, and role.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSignup} className="flex flex-col flex-1 min-h-0 bg-card">
            <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Locked Target Company Badge */}
              <div className="space-y-1.5 col-span-1 sm:col-span-2 lg:col-span-2">
                <Label className="text-[10px] font-black uppercase tracking-widest text-foreground flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#942392]" />
                  Target Company
                </Label>
                <div className="h-11 px-4 rounded-xl border border-[#942392]/25 bg-[#942392]/[0.06] dark:bg-purple-950/30 flex items-center justify-between gap-2 text-xs font-black text-foreground select-none">
                  <span className="truncate uppercase text-[#942392] dark:text-purple-200">
                    {activeCompany?.company_name || "Rayhar Travels"}
                  </span>
                  <Badge variant="outline" className="text-[9px] font-black uppercase tracking-wider border-[#942392]/30 text-[#942392] dark:text-purple-300 bg-background/80 shrink-0">
                    {activeCompany?.company_type === "subsidiary" ? "Subsidiary" : "Main Company"}
                  </Badge>
                </div>
              </div>

              {/* Full Name */}
              <div className="space-y-1.5 col-span-1 sm:col-span-2 lg:col-span-2">
                <Label htmlFor="signup-name" className="text-[10px] font-black uppercase tracking-widest text-foreground">
                  Full Name <span className="text-rose-500">*</span>
                </Label>
                <Input
                  id="signup-name"
                  type="text"
                  className="h-11 px-4 bg-background/50 border border-border/80 focus:border-[#942392] focus:ring-2 focus:ring-[#942392]/10 rounded-xl text-xs font-bold uppercase placeholder:normal-case"
                  placeholder="e.g. AHMAD ALBAB"
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value.toUpperCase())}
                  required
                />
              </div>

              {/* IC Number */}
              <div className="space-y-1.5 col-span-1 sm:col-span-1 lg:col-span-2">
                <Label htmlFor="signup-ic" className="text-[10px] font-black uppercase tracking-widest text-foreground">
                  ID Card (IC) Number
                </Label>
                <Input
                  id="signup-ic"
                  type="text"
                  maxLength={14}
                  className="h-11 px-4 bg-background/50 border border-border/80 focus:border-[#942392] focus:ring-2 focus:ring-[#942392]/10 rounded-xl text-xs font-mono font-bold"
                  placeholder="e.g. 900101-14-5678"
                  value={signupIc}
                  onChange={(e) => setSignupIc(formatMyKad(e.target.value))}
                />
              </div>

              {/* Phone Number */}
              <div className="space-y-1.5 col-span-1 sm:col-span-1 lg:col-span-2">
                <Label htmlFor="signup-phone" className="text-[10px] font-black uppercase tracking-widest text-foreground">
                  Phone Number
                </Label>
                <Input
                  id="signup-phone"
                  type="text"
                  maxLength={12}
                  className="h-11 px-4 bg-background/50 border border-border/80 focus:border-[#942392] focus:ring-2 focus:ring-[#942392]/10 rounded-xl text-xs font-mono font-bold"
                  placeholder="e.g. 012-3456789"
                  value={signupPhone}
                  onChange={(e) => setSignupPhone(formatMalaysianPhone(e.target.value))}
                />
              </div>

              {/* Real-time Dynamic Info Bar from IC */}
              {signupIc && (
                <div className="col-span-1 sm:col-span-2 lg:col-span-4 p-3 bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200/80 dark:border-purple-800/60 rounded-xl flex items-center justify-between flex-wrap gap-2 animate-in fade-in slide-in-from-top-1 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#942392]">Date of Birth:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">{parsedSignupIc.formattedDob || "Calculating..."}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#942392]">Age:</span>
                    <span className="font-black text-[#942392]">{parsedSignupIc.age !== null ? `${parsedSignupIc.age} years old` : "—"}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#942392]">Gender:</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white dark:bg-purple-900 border border-purple-200 text-[#942392] dark:text-purple-200">
                      {parsedSignupIc.gender || "—"}
                    </span>
                  </div>
                </div>
              )}

              {/* Date of Join (Day Picker Popover) */}
              <div className="space-y-1.5 col-span-1">
                <Label className="text-[10px] font-black uppercase tracking-widest text-foreground">
                  Date of Join
                </Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="flex items-center justify-between w-full h-11 px-4 bg-background/50 border border-border/80 focus:border-[#942392] focus:ring-2 focus:ring-[#942392]/10 rounded-xl text-xs font-bold text-foreground text-left shadow-xs hover:bg-muted/50"
                    >
                      <span>
                        {signupJoinDate && parseLocalDate(signupJoinDate)
                          ? parseLocalDate(signupJoinDate)!.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()
                          : "SELECT DATE"}
                      </span>
                      <CalendarDays className="w-4 h-4 text-foreground/60" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0 border-none shadow-2xl rounded-2xl overflow-y-auto z-[80]" align="start" collisionPadding={12}>
                    <Calendar
                      mode="single"
                      selected={parseLocalDate(signupJoinDate)}
                      onSelect={(d) => {
                        if (d) {
                          if (isFutureJoinDate(d)) {
                            toast({
                              title: "Invalid Date of Join",
                              description: "DATE OF JOIN must be today or earlier.",
                              variant: "destructive",
                            });
                            return;
                          }
                          const localIso = new Date(d.getTime() - (d.getTimezoneOffset() * 60000)).toISOString().split('T')[0];
                          setSignupJoinDate(localIso);
                        } else {
                          setSignupJoinDate("");
                        }
                      }}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              </div>

              {/* Branch Assignment */}
              <div className="space-y-1.5 col-span-1">
                <Label htmlFor="signup-branch" className="text-[10px] font-black uppercase tracking-widest text-foreground">
                  Branch Assignment <span className="text-rose-500">*</span>
                </Label>
                <Select value={signupBranch} onValueChange={setSignupBranch} disabled={loadingModalData}>
                  <SelectTrigger className="h-11 px-4 rounded-xl border border-input bg-background/50 text-xs font-bold shadow-xs">
                    <SelectValue placeholder={loadingModalData ? "Loading branches..." : "Select Branch"} />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    {modalBranches.map((b) => (
                      <SelectItem key={b.code} value={b.code} className="text-xs font-bold">
                        {b.code} - {toProperCase(b.name)}
                      </SelectItem>
                    ))}
                    {modalBranches.length === 0 && (
                      <SelectItem value="NO_BRANCH" disabled className="text-xs">No branches found</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>

              {/* Department */}
              <div className="space-y-1.5 col-span-1">
                <Label htmlFor="signup-department" className="text-[10px] font-black uppercase tracking-widest text-foreground">
                  Department {modalDepartments.length > 0 && <span className="text-slate-400 font-normal normal-case">(Optional)</span>}
                </Label>
                {modalDepartments.length > 0 ? (
                  <Select value={signupDepartment} onValueChange={setSignupDepartment} disabled={loadingModalData}>
                    <SelectTrigger className="h-11 px-4 rounded-xl border border-input bg-background/50 text-xs font-bold shadow-xs">
                      <SelectValue placeholder="Select Department" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="NONE" className="text-xs font-bold text-muted-foreground">
                        No Department / General
                      </SelectItem>
                      {modalDepartments.map((d) => {
                        const dName = d.name || d.department_name || d;
                        return (
                          <SelectItem key={dName} value={dName} className="text-xs font-bold">
                            {toProperCase(dName)}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="h-11 px-4 rounded-xl border border-input/60 bg-muted/40 flex items-center justify-between text-xs font-bold text-muted-foreground cursor-not-allowed select-none">
                    <span>No Department</span>
                    <span className="text-[9px] uppercase font-bold text-muted-foreground/60 tracking-wider">Single Branch Entity</span>
                  </div>
                )}
              </div>

              {/* Role */}
              <div className="space-y-1.5 col-span-1">
                <Label htmlFor="signup-role" className="text-[10px] font-black uppercase tracking-widest text-foreground">
                  Role <span className="text-rose-500">*</span>
                </Label>
                <Select value={signupRole} onValueChange={setSignupRole} disabled={loadingModalData}>
                  <SelectTrigger className="h-11 px-4 rounded-xl border border-input bg-background/50 text-xs font-bold shadow-xs">
                    <SelectValue placeholder={loadingModalData ? "Loading roles..." : "Select Role"} />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl max-h-64">
                    <SelectGroup>
                      <SelectLabel className="text-xs font-bold text-slate-500 uppercase tracking-wider">Available Roles</SelectLabel>
                      {modalRoles
                        .filter((r) => r.status === 'Active')
                        .map((r) => (
                          <SelectItem key={r.id} value={r.name} className="text-xs font-bold">
                            {r.name}
                          </SelectItem>
                        ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              {/* Real-time Dynamic Work Experience Bar from Date of Join */}
              {signupJoinDate && signupWorkExperience.isValid && (
                <div className="col-span-1 sm:col-span-2 lg:col-span-4 p-3 bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200/80 dark:border-purple-800/60 rounded-xl flex items-center justify-between flex-wrap gap-2 animate-in fade-in slide-in-from-top-1 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#942392]">Work Experience</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#942392]">Total Days:</span>
                    <span className="font-black text-[#942392]">{signupWorkExperience.totalDaysLabel}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#942392]">Duration:</span>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white dark:bg-purple-900 border border-purple-200 text-[#942392] dark:text-purple-200">
                      {signupWorkExperience.durationLabel}
                    </span>
                  </div>
                </div>
              )}

              {/* Manual Leave Allocation Section */}
              <div className="col-span-1 sm:col-span-2 lg:col-span-4 p-3.5 rounded-xl border border-border/80 bg-muted/20 dark:bg-slate-900/40 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#942392]">
                    Leave Allocation
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="signup-annual-leave" className="text-[10px] font-black uppercase tracking-wider text-foreground">
                      Annual &amp; Emergency Leave
                    </Label>
                    <div className="relative">
                      <Input
                        id="signup-annual-leave"
                        type="number"
                        step="0.5"
                        min="0"
                        placeholder="0"
                        value={signupAnnualLeave}
                        onChange={(e) => setSignupAnnualLeave(e.target.value)}
                        className="h-10 px-3 pr-12 bg-background border border-border/80 focus:border-[#942392] rounded-xl text-xs font-bold"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase text-muted-foreground pointer-events-none">
                        Days
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="signup-medical-leave" className="text-[10px] font-black uppercase tracking-wider text-foreground">
                      Medical Leave
                    </Label>
                    <div className="relative">
                      <Input
                        id="signup-medical-leave"
                        type="number"
                        step="0.5"
                        min="0"
                        placeholder="0"
                        value={signupMedicalLeave}
                        onChange={(e) => setSignupMedicalLeave(e.target.value)}
                        className="h-10 px-3 pr-12 bg-background border border-border/80 focus:border-[#942392] rounded-xl text-xs font-bold"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase text-muted-foreground pointer-events-none">
                        Days
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="signup-replacement-leave" className="text-[10px] font-black uppercase tracking-wider text-foreground">
                      Replacement Leave
                    </Label>
                    <div className="relative">
                      <Input
                        id="signup-replacement-leave"
                        type="number"
                        step="0.5"
                        min="0"
                        placeholder="0"
                        value={signupReplacementLeave}
                        onChange={(e) => setSignupReplacementLeave(e.target.value)}
                        className="h-10 px-3 pr-12 bg-background border border-border/80 focus:border-[#942392] rounded-xl text-xs font-bold"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase text-muted-foreground pointer-events-none">
                        Days
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="signup-unpaid-leave" className="text-[10px] font-black uppercase tracking-wider text-foreground">
                      Unpaid Leave
                    </Label>
                    <div className="relative">
                      <Input
                        id="signup-unpaid-leave"
                        type="number"
                        step="0.5"
                        min="0"
                        placeholder="0"
                        value={signupUnpaidLeave}
                        onChange={(e) => setSignupUnpaidLeave(e.target.value)}
                        className="h-10 px-3 pr-12 bg-background border border-border/80 focus:border-[#942392] rounded-xl text-xs font-bold"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold uppercase text-muted-foreground pointer-events-none">
                        Days
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Email Address */}
              <div className="space-y-1.5 col-span-1 sm:col-span-2 lg:col-span-2">
                <Label htmlFor="signup-email" className="text-[10px] font-black uppercase tracking-widest text-foreground">
                  Official Email Address <span className="text-rose-500">*</span>
                </Label>
                <Input
                  id="signup-email"
                  type="email"
                  className="h-11 px-4 bg-background/50 border border-border/80 focus:border-[#942392] focus:ring-2 focus:ring-[#942392]/10 rounded-xl text-xs font-bold"
                  placeholder="ahmad@rayhar.com"
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  required
                />
              </div>

              {/* Password */}
              <div className="space-y-1.5 col-span-1 sm:col-span-2 lg:col-span-2">
                <Label htmlFor="signup-password" className="text-[10px] font-black uppercase tracking-widest text-foreground">
                  Initial Password <span className="text-rose-500">*</span>
                </Label>
                <div className="relative">
                  <Input
                    id="signup-password"
                    type={showPassword ? "text" : "password"}
                    className="h-11 px-4 bg-background/50 border border-border/80 focus:border-[#942392] focus:ring-2 focus:ring-[#942392]/10 rounded-xl text-xs font-bold pr-10"
                    placeholder="Min. 6 characters"
                    value={signupPassword}
                    onChange={(e) => setSignupPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
            </div>

            {/* Pinned action buttons footer */}
            <div className="shrink-0 border-t border-border/60 px-6 py-4 bg-card flex items-center justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAddModalOpen(false)}
                className="h-11 px-6 rounded-xl text-xs font-black uppercase tracking-wider"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="h-11 px-6 rounded-xl bg-[#942392] hover:bg-[#800A7A] text-white shadow-md text-xs font-black uppercase tracking-wider flex items-center gap-2"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="animate-spin h-4 w-4" />
                    <span>Creating...</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    <span>Create User</span>
                  </>
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <TableScrollTopButton entriesPerPage={entriesPerPage} tableRef={tableRef} />
    </div>
  );
}

