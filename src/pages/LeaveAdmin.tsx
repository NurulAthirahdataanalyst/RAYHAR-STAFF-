import { useEffect, useState, useRef, useMemo } from "react";
import { useSearchParams, Navigate } from "react-router-dom";
import { ExportDropdown } from "@/components/shared/ExportDropdown";
import { TableScrollTopButton } from "@/components/shared/TableScrollTopButton";

import PageActions from "@/components/layout/PageActions";
import { exportToCSV } from "@/utils/export";
import { LeaveDetailsModal } from "@/components/leave/LeaveDetailsModal";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Check, X, Users, MapPin, Info, Loader2, FileText, Printer, PhoneCall, Clock, CheckCircle2, XCircle, ChevronRight, ChevronLeft, ClipboardList, Download, RotateCcw, Search, MessageSquare } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useRole } from "@/contexts/RoleContext";
import { parseCutiGantiRows, getCleanReason } from "@/lib/leaveStorage";
import { API_BASE_URL } from "../config/api";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import { canUserActOnLeaveStage } from "@/utils/leaveDiscussionPermissions";
import {
  formatLeaveBalance,
  formatLeaveDays,
  getCompactSessionBadge,
  isExpiredPendingLeave,
  isPureLeaveIdSearch,
  matchesLeaveSearchQuery,
  resolveEffectiveLeaveStatus,
  ensureAutoRejectApprovalHistory,
} from "@/utils/leaveFormat";

const getDisplayStatus = (status: string, branch?: string, companyName?: string) => {
  const isRayRent = 
    (branch && branch.toUpperCase() === "RAYRENT") || 
    (companyName && companyName.toLowerCase().includes("rayrent"));

  const isRayharVacation = 
    (branch && branch.toUpperCase().includes("RV")) || 
    (companyName && companyName.toLowerCase().includes("vacation"));

  if (isRayRent && (status === "Pending MD" || status === "Pending Managing Director")) {
    return "Awaiting Branch Leader Approval";
  }

  if (isRayharVacation && (
    status === "Pending Travel Consultant" || 
    status === "Pending Travel Consultant Approval" || 
    status === "Pending MD" || 
    status === "Pending Managing Director" || 
    status === "Pending HOD"
  )) {
    return "Awaiting Administrative Assistant Approval";
  }

  switch (status) {
    case "Pending HOD":
    case "Pending Head of Department":
      return "Awaiting Head of Department Approval";
    case "Pending Operation":
    case "Pending Operation Manager":
    case "Pending Finance":
    case "Pending Finance Manager":
      return "Awaiting Operation Manager Approval";
    case "Pending MD":
    case "Pending Managing Director":
      return "Awaiting Managing Director Approval";
    case "Pending Branch Leader":
      return "Awaiting Branch Leader Approval";
    case "Pending Assure Leader":
    case "Pending Assure":
      return "Awaiting Assure Leader Approval";
    case "Pending Administrative Assistant":
    case "Pending Administrative Assistant Approval":
    case "Pending Administrative":
      return "Awaiting Administrative Assistant Approval";
    case "Pending General Manager":
    case "Pending General Manager Approval":
      return "Awaiting General Manager Approval";
    default:
      if (status && status.startsWith("Pending ")) {
        const rolePart = status.replace(/^Pending\s+/, "");
        return `Awaiting ${rolePart} Approval`;
      }
      return status;
  }
};

type Employee = {
  user_id: string;
  full_name: string;
  branch?: string;
  department?: string;
};

type LeaveRequest = {
  id: number;
  userId?: string;
  user_id?: string;
  created_by?: string;
  createdBy?: string;
  employee_id?: string;
  employeeId?: string;
  companyId?: number;
  companyName?: string;
  employee: string;
  branch: string;
  department?: string;
  type: string;
  from: string;
  to: string;
  days: number;
  reason: string;
  createdAt?: string;
  status: "Pending HOD" | "Pending Branch Leader" | "Pending Operation Manager" | "Pending Finance" | "Pending MD" | "Pending Managing Director" | "Approved" | "Rejected" | string;
  warisNama: string;
  warisPhone: string;
  warisAlamat: string;
  warisHubungan: string;
  approverRole?: string;
  cutiGantiTarikh?: string;
  cutiGantiHari?: string;
  cutiGantiJam?: number;
  cutiTanpaGajiPhone?: string;
  cutiTanpaGajiSignature?: boolean;
  mcFileUrl?: string;
  approvalHistory?: {
    id: number;
    approver_id: string;
    approver_role: string;
    approver_name: string;
    status: string;
    remarks: string;
    created_at: string;
    approver_department?: string;
    approver_branch?: string;
  }[];
  replacementValidations?: {
    id: number;
    replacement_date: string;
    required_hours: string | number;
    actual_hours: string | number | null;
    validation_status:
      | "Pending"
      | "Awaiting Replacement Date"
      | "Waiting for Replacement Date"
      | "Passed"
      | "Validated"
      | "Failed"
      | "Cancelled";
    working_hours_formatted?: string | null;
    clock_in_at?: string | null;
    clock_out_at?: string | null;
    attendance_status?: string | null;
    validation_notes?: string | null;
    validated_at?: string | null;
  }[];
  workflowSteps?: {
    step_order?: number;
    step_label?: string;
    role_name?: string;
    branch_scope?: string;
  }[];
  halfDayTracking?: any[];
  discussionCount?: number;
  unreadDiscussionCount?: number;
};

const formatDate = (value: string) => (value ? value.slice(0, 10) : "");

const formatRole = (role: string) => {
  if (!role) return "APPROVER";
  const map: Record<string, string> = {
    branch_leader: "BRANCH LEADER",
    managing_director: "MANAGING DIRECTOR",
    operation_manager: "OPERATION MANAGER",
    finance_manager: "OPERATION MANAGER",
    head_of_department: "HEAD OF DEPARTMENT",
    hr_admin: "HR ADMIN",
    branch_officer: "BRANCH OFFICER",
    employee: "EMPLOYEE",
  };
  const key = role.toLowerCase().trim();
  return map[key] || role.replace(/_/g, ' ').toUpperCase();
};

const formatApproverRole = (role: string, department?: string, branch?: string) => {
  if (!role) return "APPROVER";
  const normalized = role.toLowerCase().trim();
  if (normalized === "head_of_department") {
    return `HEAD OF DEPARTMENT (${department || "N/A"})`;
  }
  if (normalized === "branch_leader") {
    return `BRANCH LEADER (${branch || "N/A"})`;
  }
  if (normalized === "operation_manager" || normalized === "finance_manager") {
    return "OPERATION MANAGER";
  }
  if (normalized === "managing_director") {
    return "MANAGING DIRECTOR";
  }
  if (normalized === "hr_admin") {
    return "HR ADMIN";
  }
  return formatRole(role);
};

// Roles that can approve/reject leave requests
const APPROVER_ROLES = [
  "hr_admin",
  "hr",
  "admin",
  "managing_director",
  "operation_manager",
  "finance_manager",
  "head_of_department",
  "branch_leader",
  "assure_leader",
  "assure leader",
  "general_manager",
  "administrative_assistant",
];
// Roles that can see the leave admin panel (view + approve or view only)
const ADMIN_VIEW_ROLES = ["hr_admin", "branch_leader", ...APPROVER_ROLES];

type TabFilter = "pending" | "approved" | "rejected" | "history";

export default function LeaveAdmin() {
  const { user } = useAuth();
  const { role, roleName, scopeType, userBranch, userDepartment, userId, hasPermission, loading: roleLoading } = useRole();
  const { activeCompany } = useCompany();

  const normRoleToken = String(role || "").toLowerCase().trim().replace(/\s+/g, "_");
  const isAllCompanyAccess =
    [
      "hr_admin",
      "hr",
      "admin",
      "managing_director",
      "md",
      "operation_manager",
      "finance_manager",
      "assure_leader",
      "general_manager",
      "gm",
      "administrative_assistant",
      "superadmin",
    ].includes(normRoleToken) ||
    scopeType === "Parent Group Data" ||
    scopeType === "Company Staff Data" ||
    (typeof hasPermission === "function" &&
      (hasPermission("leave.approval") || hasPermission("leave.team_requests")) &&
      scopeType !== "Branch Data Only" &&
      scopeType !== "Department Data Only" &&
      normRoleToken !== "branch_leader" &&
      normRoleToken !== "head_of_department");
  const queryBranch = isAllCompanyAccess ? "" : (userBranch || "");
  const queryDept = isAllCompanyAccess ? "" : (userDepartment || "");

  const inferCompanyIdFromBranch = (branch?: string): number => {
    const b = String(branch || "").toUpperCase().trim();
    if (b.startsWith("RV")) return 3;
    if (b === "RAYRENT") return 2;
    return 1;
  };

  const current_user_id = String(userId || user?.user_id || user?.id || "").trim();
  const current_employee_id = String(user?.employee_id || user?.user_id || user?.id || userId || "").trim();

  const isOwnLeaveRequest = (req: Partial<LeaveRequest> | null | undefined): boolean => {
    if (!req) return false;
    const reqCreatedBy = String(req.created_by || req.createdBy || req.userId || req.user_id || "").trim().toLowerCase();
    const reqEmployeeId = String(req.employee_id || req.employeeId || req.userId || req.user_id || "").trim().toLowerCase();
    const reqUserId = String(req.userId || req.user_id || "").trim().toLowerCase();

    const currentUid = current_user_id.toLowerCase();
    const currentEid = current_employee_id.toLowerCase();

    return Boolean(
      (currentUid && (currentUid === reqCreatedBy || currentUid === reqEmployeeId || currentUid === reqUserId)) ||
      (currentEid && (currentEid === reqEmployeeId || currentEid === reqCreatedBy || currentEid === reqUserId))
    );
  };

  const canAccessLeaveAdmin =
    APPROVER_ROLES.includes(role) ||
    (typeof hasPermission === "function" && (
      hasPermission("leave.approval") ||
      hasPermission("leave.team_requests") ||
      hasPermission("leave.entitlement") ||
      hasPermission("leave.calendar")
    ));

  if (!roleLoading && !canAccessLeaveAdmin) {
    return <Navigate to="/" replace />;
  }
  const currentCompanyId = activeCompany?.id || 1;
  const canApprove =
    APPROVER_ROLES.includes(role) ||
    (typeof hasPermission === "function" && hasPermission("leave.approval"));
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const tableRef = useRef<HTMLTableElement>(null);
  const [selectedRequest, setSelectedRequest] = useState<LeaveRequest | null>(null);
  const [bakiLayak, setBakiLayak] = useState<number | string>('-');
  const [activeTab, setActiveTab] = useState<TabFilter>("history");
  const [selectedMonth, setSelectedMonth] = useState<string>("all");
  const [selectedYear, setSelectedYear] = useState<string>(new Date().getFullYear().toString());
  const [selectedLeaveType, setSelectedLeaveType] = useState<string>("all");

  // Employee Multi-Select & Search Filter
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedEmps, setSelectedEmps] = useState<Employee[]>([]);
  const [empSearch, setEmpSearch] = useState("");
  const [empSearchOpen, setEmpSearchOpen] = useState(false);

  const fetchEmployees = async () => {
    try {
      const scopeParams = new URLSearchParams({
        role: role || "",
        branch: queryBranch,
        department: queryDept,
        status: "Active",
        company_id: String(activeCompany?.id || 1),
      });
      const response = await fetch(`${API_BASE_URL}/api/employees?${scopeParams}`, {
        headers: {
          'x-company-id': String(activeCompany?.id || 1)
        }
      });
      const data = await response.json();
      if (data.success && Array.isArray(data.employees)) {
        setEmployees(data.employees);
      } else if (data.success && Array.isArray(data.data)) {
        setEmployees(data.data);
      }
    } catch (err) {
      console.error("Error fetching employees for filter:", err);
    }
  };

  // Merge any employees from requests into employees list if not present
  const allEmployees = useMemo(() => {
    const map = new Map<string, Employee>();
    employees.forEach((e) => {
      const key = e.user_id || e.full_name;
      if (key) map.set(key, e);
    });
    requests.forEach((r) => {
      const key = r.userId || r.employee;
      if (key && !map.has(key)) {
        map.set(key, {
          user_id: r.userId || key,
          full_name: r.employee,
          branch: r.branch || "HQ",
          department: r.department || "—",
        });
      }
    });
    return Array.from(map.values()).sort((a, b) =>
      (a.full_name || "").localeCompare(b.full_name || "")
    );
  }, [employees, requests]);

  const filteredEmps = useMemo(() => {
    const q = empSearch.toLowerCase().trim();
    const list = allEmployees.filter((e) => {
      if (!q) return true;
      return (
        (e.full_name && e.full_name.toLowerCase().includes(q)) ||
        (e.user_id && e.user_id.toLowerCase().includes(q)) ||
        (e.department && e.department.toLowerCase().includes(q)) ||
        (e.branch && e.branch.toLowerCase().includes(q))
      );
    });

    return list.sort((a, b) => {
      const aSelected = selectedEmps.some(
        (s) => s.user_id === a.user_id || s.full_name === a.full_name
      )
        ? 0
        : 1;
      const bSelected = selectedEmps.some(
        (s) => s.user_id === b.user_id || s.full_name === b.full_name
      )
        ? 0
        : 1;
      if (aSelected !== bSelected) return aSelected - bSelected;
      return (a.full_name || "").localeCompare(b.full_name || "");
    });
  }, [allEmployees, empSearch, selectedEmps]);

  const toggleEmp = (emp: Employee) => {
    setSelectedEmps((prev) => {
      const exists = prev.find(
        (e) => e.user_id === emp.user_id || e.full_name === emp.full_name
      );
      if (exists) {
        return prev.filter(
          (e) => e.user_id !== emp.user_id && e.full_name !== emp.full_name
        );
      } else {
        return [...prev, emp];
      }
    });
  };

  const months = [
    { value: "01", label: "January" },
    { value: "02", label: "February" },
    { value: "03", label: "March" },
    { value: "04", label: "April" },
    { value: "05", label: "May" },
    { value: "06", label: "June" },
    { value: "07", label: "July" },
    { value: "08", label: "August" },
    { value: "09", label: "September" },
    { value: "10", label: "October" },
    { value: "11", label: "November" },
    { value: "12", label: "December" },
  ];

  // Remarks Modal State
  const [remarksDialogOpen, setRemarksDialogOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<{ id: number, action: "approve" | "reject", status: string } | null>(null);
  const [remarks, setRemarks] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const uniqueLeaveTypes = Array.from(new Set(requests.map(r => r.type))).filter(Boolean).sort();

  // First, filter by year, month, and employee
  const isAssureViewer = normRoleToken.includes("assure");
  const requestsByMonth = requests.filter((req) => {
    const reqCompanyId = req.companyId || inferCompanyIdFromBranch(req.branch);
    if (!isAssureViewer && activeCompany?.id && reqCompanyId !== currentCompanyId) return false;
    if (!req.from) return false;
    const reqYear = req.from.substring(0, 4);
    const reqMonth = req.from.substring(5, 7);

    if (selectedYear && selectedYear !== "all" && reqYear !== selectedYear) {
      return false;
    }
    if (selectedMonth && selectedMonth !== "all" && reqMonth !== selectedMonth) {
      return false;
    }

    if (selectedEmps.length > 0) {
      const empIds = new Set(selectedEmps.map((e) => (e.user_id || "").toLowerCase()));
      const empNames = new Set(selectedEmps.map((e) => (e.full_name || "").toLowerCase().trim()));
      const reqUserId = (req.userId || "").toLowerCase();
      const reqEmpName = (req.employee || "").toLowerCase().trim();
      const matchId = reqUserId && empIds.has(reqUserId);
      const matchName = reqEmpName && empNames.has(reqEmpName);
      if (!matchId && !matchName) return false;
    } else if (empSearch.trim()) {
      if (!matchesLeaveSearchQuery(req, empSearch)) return false;
    }

    return true;
  });

  // Then, filter by active tab
  const filteredRequestsByTab = requestsByMonth.filter((req) => {
    switch (activeTab) {
      case "pending":
        return req.status.startsWith("Pending");
      case "approved":
        return req.status === "Approved";
      case "rejected":
        return req.status === "Rejected";
      case "history":
        return true; // Show all
    }
    return false;
  });

  // Then filter by leave type
  const filteredRequests = filteredRequestsByTab.filter((req) => {
    if (selectedLeaveType === "all") return true;
    return req.type === selectedLeaveType;
  });

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const totalPages = Math.ceil(filteredRequests.length / itemsPerPage);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedMonth, selectedYear, selectedLeaveType, activeTab, selectedEmps, empSearch]);

  const currentData = filteredRequests.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const pendingCount = requestsByMonth.filter((r) => r.status.startsWith("Pending")).length;
  const approvedCount = requestsByMonth.filter((r) => r.status === "Approved").length;
  const rejectedCount = requestsByMonth.filter((r) => r.status === "Rejected").length;

  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (roleLoading) return;
    void fetchRequests();
    void fetchEmployees();

    const sse = new EventSource(`${API_BASE_URL}/api/presence/stream`);
    sse.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'leave-status' || data.type === 'leave-request' || data.type === 'leave-discussion' || data.type === 'refresh') {
          void fetchRequests();
        }
      } catch (e) {}
    };

    const handleCompanySwitch = () => {
      setSelectedEmps([]);
      setEmpSearch("");
      void fetchRequests();
      void fetchEmployees();
    };
    window.addEventListener('rayhar_company_switched', handleCompanySwitch);
    return () => {
      sse.close();
      window.removeEventListener('rayhar_company_switched', handleCompanySwitch);
    };
  }, [role, roleName, scopeType, userBranch, userDepartment, userId, roleLoading, activeCompany?.id]);

  // Handle URL query parameters (tab, month, year, leaveId)
  useEffect(() => {
    let updated = false;
    const newParams = new URLSearchParams(searchParams);

    const tabParam = searchParams.get("tab");
    const monthParam = searchParams.get("month");
    const yearParam = searchParams.get("year");

    if (tabParam) {
      const cleanTab = tabParam.toLowerCase() as TabFilter;
      if (["pending", "approved", "rejected", "history"].includes(cleanTab)) {
        setActiveTab(cleanTab);
        if (cleanTab === "approved" && !monthParam && selectedMonth === "all") {
          const curM = (new Date().getMonth() + 1).toString().padStart(2, "0");
          setSelectedMonth(curM);
        }
        newParams.delete("tab");
        updated = true;
      }
    }

    if (monthParam) {
      if (monthParam === "all") {
        setSelectedMonth("all");
      } else if (monthParam === "current") {
        const curM = (new Date().getMonth() + 1).toString().padStart(2, "0");
        setSelectedMonth(curM);
      } else {
        const parsed = parseInt(monthParam, 10);
        if (!isNaN(parsed) && parsed >= 1 && parsed <= 12) {
          setSelectedMonth(parsed.toString().padStart(2, "0"));
        }
      }
      newParams.delete("month");
      updated = true;
    }

    if (yearParam) {
      if (yearParam === "all") {
        setSelectedYear("all");
      } else {
        const parsed = parseInt(yearParam, 10);
        if (!isNaN(parsed) && parsed >= 2000 && parsed <= 2100) {
          setSelectedYear(parsed.toString());
        }
      }
      newParams.delete("year");
      updated = true;
    }

    const leaveId = searchParams.get("leaveId");
    const focusParam = searchParams.get("focus");
    if (leaveId && requests.length > 0) {
      const match = requests.find(r => r.id === parseInt(leaveId, 10));
      if (match) {
        if (String(match.status).startsWith("Pending") || (match.status as string) === "Pending HR") {
          setActiveTab("pending");
        } else if (match.status === "Approved") {
          setActiveTab("approved");
        } else if (match.status === "Rejected") {
          setActiveTab("rejected");
        } else {
          setActiveTab("history");
        }
        setSelectedYear("all");
        setSelectedMonth("all");
        if (focusParam === "discussion") {
          setSelectedRequest(match);
          setTimeout(() => {
            document.getElementById("leave-discussion-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }, 250);
          newParams.delete("focus");
        }
        newParams.delete("leaveId");
        updated = true;
      }
    }

    if (updated) {
      setSearchParams(newParams, { replace: true });
    }
  }, [searchParams, requests, selectedRequest, setSearchParams]);

  // Fetch bakiLayak when selectedRequest changes
  useEffect(() => {
    if (selectedRequest) {
      const typeUpper = (selectedRequest.type || "").toUpperCase();
      let reqBal: number | string | undefined = (selectedRequest as any).balance;
      
      if (reqBal === undefined || reqBal === null) {
        if (['ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN'].includes(typeUpper)) {
          reqBal = (selectedRequest as any).annual_leave_balance;
        } else if (['SICK LEAVE', 'MEDICAL LEAVE', 'CUTI SAKIT'].includes(typeUpper)) {
          reqBal = (selectedRequest as any).medical_leave_balance;
        } else if (['REPLACEMENT LEAVE', 'CUTI GANTI'].includes(typeUpper)) {
          reqBal = (selectedRequest as any).replacement_leave_balance;
        }
      }

      if (reqBal !== undefined && reqBal !== null) {
        setBakiLayak(reqBal);
      } else {
        setBakiLayak("-");
      }

      const userId = (selectedRequest as any).userId || (selectedRequest as any).user_id || "";
      if (userId) {
        fetch(`${API_BASE_URL}/api/profiles/${encodeURIComponent(userId)}/leave-balance`)
          .then(res => res.json())
          .then(data => {
            const balances = data.balances || (data.data ? {
              annual: data.data.annual?.balance,
              medical: data.data.medical?.balance,
              replacement: data.data.replacement?.balance
            } : null);

            if (balances) {
              let balanceToDisplay: string | number = "-";
              
              if (['ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN'].includes(typeUpper)) {
                balanceToDisplay = balances.annual ?? "-";
              } else if (['SICK LEAVE', 'MEDICAL LEAVE', 'CUTI SAKIT'].includes(typeUpper)) {
                balanceToDisplay = balances.medical ?? "-";
              } else if (['REPLACEMENT LEAVE', 'CUTI GANTI'].includes(typeUpper)) {
                balanceToDisplay = balances.replacement ?? "-";
              } else {
                balanceToDisplay = balances.annual ?? "-";
              }
              
              setBakiLayak(balanceToDisplay);
            }
          })
          .catch(err => console.error("Error fetching balance:", err));
      }
    }
  }, [selectedRequest]);

  const fetchRequests = async () => {
    setLoading(true);
    const maxRetries = 2;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const params = new URLSearchParams({
          role,
          roleName: roleName || "",
          branch: queryBranch,
          department: queryDept,
          company_id: String(activeCompany?.id || 1),
          viewerId: userId || "",
          scope_type: scopeType || "",
        });

        const response = await fetch(`${API_BASE_URL}/api/leave-requests?${params}`, {
          headers: {
            'x-company-id': String(activeCompany?.id || 1),
            ...(userId ? { 'x-operator-id': userId } : {}),
            ...(scopeType ? { 'x-user-scope': encodeURIComponent(scopeType) } : {}),
          }
        });
        if (!response.ok) {
          throw new Error(`Server returned status ${response.status}`);
        }
        const data = await response.json();

        if (!data.success) {
          throw new Error(data.error || "Failed to fetch leave requests");
        }

        const formatted = data.leaveRequests.map((request: any) => {
          const rawStatus = request.status || "Pending HOD";
          const expired = isExpiredPendingLeave(rawStatus, request.start_date);
          const effectiveStatus = resolveEffectiveLeaveStatus(rawStatus, request.start_date, "Pending HOD");
          const effectiveHistory = expired
            ? ensureAutoRejectApprovalHistory(request.approval_history, rawStatus)
            : (request.approval_history || []);

          return {
          createdAt: request.created_at ? formatDate(request.created_at) : "-",
          id: request.leave_id,
          userId: request.user_id,
          user_id: request.user_id,
          created_by: request.created_by || request.user_id,
          createdBy: request.created_by || request.user_id,
          employee_id: request.employee_id || request.user_id,
          employeeId: request.employee_id || request.user_id,
          companyId: request.company_id || inferCompanyIdFromBranch(request.branch),
          companyName: request.company_name || (request.branch === "RAYRENT" ? "RayRent" : String(request.branch || "").toUpperCase().startsWith("RV") ? "Rayhar Vacation" : "Rayhar Travels"),
          companyType: request.company_type || "",
          employee: request.full_name || request.user_id,
          branch: request.branch || "HQ",
          branchName: request.branch_name || "",
          department: request.department || "—",
          type: request.leave_type,
          from: formatDate(request.start_date),
          to: formatDate(request.end_date),
          days: Number(request.days || 0),
          leaveSession: request.leave_session,
          startSession: request.start_session,
          endSession: request.end_session,
          phone: request.phone || request.applicant_phone || "-",
          balance: request.balance !== undefined && request.balance !== null ? Number(request.balance) : (request.annual_leave_balance !== undefined ? Number(request.annual_leave_balance) : undefined),
          annual_leave_balance: request.annual_leave_balance,
          medical_leave_balance: request.medical_leave_balance,
          replacement_leave_balance: request.replacement_leave_balance,
          reason: request.reason || "-",
          status: effectiveStatus,
          // Mapped from backend snake_case to frontend camelCase
          warisNama: request.waris_nama || "N/A",
          warisPhone: request.waris_phone || "N/A",
          warisAlamat: request.waris_alamat || "N/A",
          warisHubungan: request.waris_hubungan || "N/A",
          approverRole: request.approver_role,
          cutiGantiTarikh: request.cuti_ganti_tarikh ? formatDate(request.cuti_ganti_tarikh) : undefined,
          cutiGantiHari: request.cuti_ganti_hari,
          cutiGantiJam: request.cuti_ganti_jam,
          cutiTanpaGajiPhone: request.cuti_tanpa_gaji_phone,
          cutiTanpaGajiSignature: request.cuti_tanpa_gaji_signature,
          mcFileUrl: request.mc_file_url,
          approvalHistory: effectiveHistory,
          pendingApproverName: request.pending_approver_name,
          pendingApproverContext: request.pending_approver_context,
          replacementValidations: request.replacement_validations || [],
          halfDayTracking: request.half_day_tracking || [],
          workflowSteps: request.workflow_steps || [],
          discussionCount: Number(request.discussion_count || 0),
          unreadDiscussionCount: Number(request.unread_discussion_count || 0),
        };
        });

        setRequests(formatted);
        setLoading(false);
        return;
      } catch (error) {
        if (attempt < maxRetries) {
          // Wait 1.5s then retry silently in case server is waking up / redeploying
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        console.error("Leave approval fetch error:", error);
        toast.error("Unable to load leave requests", {
          id: "leave-admin-fetch-error",
          description: error instanceof Error ? error.message : "Please try again.",
        });
        setLoading(false);
      }
    }
  };

  const handleAction = async (id: number, action: "approve" | "reject", currentStatus: string, targetReq?: LeaveRequest) => {
    const req = targetReq || requests.find((r) => r.id === id);
    if (req && isOwnLeaveRequest(req)) {
      toast.error("Unauthorized Action", {
        description: "You cannot approve or reject your own leave request.",
      });
      return;
    }
    setPendingAction({ id, action, status: currentStatus });
    setRemarks("");
    setRemarksDialogOpen(true);
  };

  const submitAction = async () => {
    if (!pendingAction) return;
    const { id, action } = pendingAction;
    const req = requests.find((r) => r.id === id);
    if (req && isOwnLeaveRequest(req)) {
      toast.error("Unauthorized Action", {
        description: "You cannot approve or reject your own leave request.",
      });
      setRemarksDialogOpen(false);
      setPendingAction(null);
      return;
    }
    setIsSubmitting(true);

    try {
      const response = await fetch(`${API_BASE_URL}/api/leave-requests/${id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: action === "approve" ? "Approve" : "Reject",
          approver_id: userId,
          role: role,
          remarks: remarks,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to update leave request");
      }

      setRequests((prev) =>
        prev.map((req) => (req.id === id ? { ...req, status: data.nextStatus } : req))
      );

      setRemarksDialogOpen(false);
      setPendingAction(null);

      if (action === "approve") {
        toast.success("Application Processed", { description: `Status is now: ${data.nextStatus}` });
        if (data.nextStatus === "Approved") {
          setActiveTab("approved");
        }
      } else {
        toast.error("Application Rejected", { description: "Status updated accordingly." });
        if (data.nextStatus === "Rejected") {
          setActiveTab("rejected");
        }
      }

      // Refresh to get updated history
      fetchRequests();
    } catch (error) {
      console.error("Leave approval update error:", error);
      toast.error("Unable to update application", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      
      
      <Card className="no-card-anim border border-white/60 bg-white/40 dark:bg-card/40 backdrop-blur-2xl rounded-3xl shadow-xl shadow-purple-900/5 overflow-hidden ring-1 ring-black/5">
        <CardContent className="p-0">
          
          
          <div className="p-6 md:p-8 space-y-6">

      {/* 4 Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-6">
        {[
          { 
            title: "Total Leaves", 
            count: requestsByMonth.length, 
            barBg: "bg-emerald-500", 
            iconColor: "text-emerald-500", 
            cardBg: "bg-emerald-50/70 dark:bg-emerald-950/20",
            borderColor: "border-emerald-200/80 dark:border-emerald-800/40",
            dividerColor: "bg-emerald-200/70 dark:bg-emerald-800/40",
            icon: CheckCircle2 
          },
          { 
            title: "Approved Leaves", 
            count: approvedCount, 
            barBg: "bg-pink-500", 
            iconColor: "text-pink-500", 
            cardBg: "bg-pink-50/70 dark:bg-pink-950/20",
            borderColor: "border-pink-200/80 dark:border-pink-800/40",
            dividerColor: "bg-pink-200/70 dark:bg-pink-800/40",
            icon: FileText 
          },
          { 
            title: "Rejected Leaves", 
            count: rejectedCount, 
            barBg: "bg-amber-500", 
            iconColor: "text-amber-500", 
            cardBg: "bg-amber-50/70 dark:bg-amber-950/20",
            borderColor: "border-amber-200/80 dark:border-amber-800/40",
            dividerColor: "bg-amber-200/70 dark:bg-amber-800/40",
            icon: XCircle 
          },
          { 
            title: "Pending Requests", 
            count: pendingCount, 
            barBg: "bg-cyan-500", 
            iconColor: "text-cyan-500", 
            cardBg: "bg-cyan-50/70 dark:bg-cyan-950/20",
            borderColor: "border-cyan-200/80 dark:border-cyan-800/40",
            dividerColor: "bg-cyan-200/70 dark:bg-cyan-800/40",
            icon: Clock 
          },
        ].map((stat, i) => (
          <div 
            key={i} 
            className={`ui-stat-card relative overflow-hidden rounded-2xl ${stat.cardBg} border ${stat.borderColor} shadow-sm p-4 sm:p-6 flex items-center`}
          >
            {/* Left vertical colored accent bar */}
            <div className={`absolute left-0 top-0 bottom-0 w-2 ${stat.barBg} rounded-l-2xl`} />

            {/* Icon on left */}
            <div className="pl-3 pr-4 sm:pr-6 flex items-center justify-center shrink-0">
              <stat.icon className={`w-10 h-10 sm:w-11 sm:h-11 ${stat.iconColor}`} strokeWidth={2.2} />
            </div>

            {/* Vertical divider */}
            <div className={`h-11 sm:h-12 w-[1px] ${stat.dividerColor} mr-5 sm:mr-6 shrink-0`} />

            {/* Right: Label & Number */}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-300 leading-tight">
                {stat.title}
              </span>
              <span className={`text-2xl sm:text-3xl font-black tracking-tight mt-0.5 ${stat.iconColor}`}>
                {stat.count}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Main Content Area */}
      <div className="mb-4 space-y-2.5 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          {/* Employee / Leave ID Search Filter */}
          <div className="w-full sm:w-[270px] lg:w-[290px] shrink-0">
            <Popover open={empSearchOpen} onOpenChange={setEmpSearchOpen}>
              <PopoverTrigger asChild>
                <div className="relative w-full cursor-pointer">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    readOnly={selectedEmps.length > 0}
                    value={
                      selectedEmps.length > 0
                        ? `${selectedEmps.length} employee${selectedEmps.length > 1 ? "s" : ""} selected`
                        : empSearch
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setEmpSearch(val);
                      if (isPureLeaveIdSearch(val)) {
                        setEmpSearchOpen(false);
                      } else if (!empSearchOpen) {
                        setEmpSearchOpen(true);
                      }
                    }}
                    onClick={() => {
                      if (!isPureLeaveIdSearch(empSearch)) {
                        setEmpSearchOpen(true);
                      }
                    }}
                    placeholder="Search employees or leave ID"
                    className={`pl-9 pr-9 h-9 text-xs rounded-md bg-card cursor-pointer transition-all ${
                      selectedEmps.length > 0
                        ? "border-[#942392] text-[#942392] font-bold bg-[#942392]/5 focus-visible:ring-[#942392]"
                        : "border-slate-300 dark:border-slate-700 hover:border-[#942392]/50 text-foreground focus-visible:ring-[#942392]"
                    }`}
                  />
                  {selectedEmps.length > 0 ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEmps([]);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-[#942392]/15 text-[#942392] transition-colors cursor-pointer"
                      title="Clear selected employees"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : empSearch ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEmpSearch("");
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-muted text-muted-foreground transition-colors cursor-pointer"
                      title="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEmpSearchOpen((prev) => !prev);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-muted text-muted-foreground transition-colors cursor-pointer"
                      title="Select employees"
                    >
                      <Users className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </PopoverTrigger>
              <PopoverContent
                className="w-[340px] sm:w-[380px] p-3 shadow-xl border border-slate-200 dark:border-slate-800 rounded-xl bg-card z-50"
                align="start"
                onOpenAutoFocus={(e) => e.preventDefault()}
              >
                <div className="space-y-3">
                  {/* Popover Header */}
                  <div className="flex items-center justify-between pb-2 border-b border-border/60">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#942392]">
                      <Users className="w-3.5 h-3.5" />
                      <span>Select Employees</span>
                    </div>
                    {selectedEmps.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedEmps([])}
                        className="text-[10px] font-bold text-muted-foreground hover:text-red-500 transition-colors cursor-pointer"
                      >
                        Clear all
                      </button>
                    )}
                  </div>

                  {/* Selected Tags in Popover */}
                  {selectedEmps.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 p-2 bg-[#942392]/5 rounded-lg border border-[#942392]/20 max-h-24 overflow-y-auto">
                      {selectedEmps.map((e) => (
                        <span
                          key={e.user_id}
                          className="inline-flex items-center gap-1 bg-card border border-[#942392]/30 text-[#942392] dark:text-purple-300 text-[10px] font-bold px-2 py-0.5 rounded-md shadow-2xs"
                        >
                          <span className="truncate max-w-[170px]">{e.full_name}</span>
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              toggleEmp(e);
                            }}
                            className="hover:text-red-500 transition-colors shrink-0 cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))}
                      <span className="text-[10px] text-[#942392] font-bold self-center ml-1">
                        {selectedEmps.length} selected
                      </span>
                    </div>
                  )}

                  {/* Search Input in Popover removed to match Employee Directory */}

                  <div className="max-h-48 overflow-y-auto border border-gray-200 dark:border-slate-800 rounded-lg divide-y divide-gray-100 dark:divide-slate-800">
                    {filteredEmps.length === 0 ? (
                      <div className="py-5 text-center text-[10px] text-muted-foreground font-bold uppercase tracking-wider">
                        No employees found
                      </div>
                    ) : (
                      <>
                        <div
                          onClick={() => {
                            if (selectedEmps.length === filteredEmps.length) {
                              setSelectedEmps([]);
                            } else {
                              setSelectedEmps([...filteredEmps]);
                            }
                          }}
                          className={`flex items-center justify-between px-3 py-2 cursor-pointer transition-colors ${
                            selectedEmps.length === filteredEmps.length && filteredEmps.length > 0
                              ? "bg-[#942392]/10 dark:bg-[#942392]/20"
                              : "hover:bg-yellow-50 dark:hover:bg-yellow-900/20"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 pr-2">
                            <div className="pointer-events-none flex items-center justify-center shrink-0">
                              <AnimatedCheckbox
                                checked={selectedEmps.length === filteredEmps.length && filteredEmps.length > 0}
                                readOnly
                                color="#942392"
                                size={18}
                              />
                            </div>
                            <div className="min-w-0 text-left">
                              <p className="text-[11px] font-bold text-foreground dark:text-gray-100 truncate">
                                ALL EMPLOYEES
                              </p>
                              <p className="text-[9px] text-muted-foreground truncate">
                                Select all in list
                              </p>
                            </div>
                          </div>
                        </div>
                        {filteredEmps.map((e) => {
                          const isSelected = !!selectedEmps.find(
                            (s) => s.user_id === e.user_id || s.full_name === e.full_name
                          );
                          return (
                            <div
                              key={e.user_id}
                              onClick={() => toggleEmp(e)}
                              className={`flex items-center justify-between px-3 py-2 cursor-pointer transition-colors ${
                                isSelected
                                  ? "bg-[#942392]/10 dark:bg-[#942392]/20"
                                  : "hover:bg-yellow-50 dark:hover:bg-yellow-900/20"
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0 pr-2">
                                <div className="pointer-events-none flex items-center justify-center shrink-0">
                                  <AnimatedCheckbox
                                    checked={isSelected}
                                    readOnly
                                    color="#942392"
                                    size={18}
                                  />
                                </div>
                                <div className="min-w-0 text-left">
                                  <p className="text-[11px] font-bold text-foreground dark:text-gray-100 truncate">
                                    {e.full_name}
                                  </p>
                                  <p className="text-[9px] text-muted-foreground truncate">
                                    {e.department && e.department !== "—" ? e.department : "General"} · {e.branch || "HQ"}
                                  </p>
                                </div>
                              </div>
                              {isSelected && (
                                <Badge className="bg-[#942392]/15 text-[#942392] border border-[#942392]/30 text-[9px] font-bold shrink-0">
                                  Selected
                                </Badge>
                              )}
                            </div>
                          );
                        })}
                      </>
                    )}
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>

          <MonthPicker
            monthYear={selectedMonth === "all" ? `${selectedYear}-all` : `${selectedYear}-${selectedMonth}`}
            onSelectMonthYear={(val) => {
              if (val) {
                const [year, month] = val.split('-');
                setSelectedYear(year);
                if (month === 'all') {
                  setSelectedMonth("all");
                } else {
                  setSelectedMonth(month);
                }
              } else {
                setSelectedMonth("all");
              }
            }}
            className="w-[calc(50%-0.25rem)] sm:w-auto sm:min-w-[135px] shrink-0"
          />

          <Select value={selectedLeaveType} onValueChange={setSelectedLeaveType}>
            <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-[150px] shrink-0 h-9 text-xs font-medium rounded-md bg-transparent">
              <SelectValue placeholder="All Leave Types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">All Leave Types</SelectItem>
              {uniqueLeaveTypes.map(type => (
                <SelectItem key={type} value={type} className="text-xs">{type}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={activeTab} onValueChange={(val: any) => setActiveTab(val)}>
            <SelectTrigger className="flex-1 min-w-[100px] sm:flex-none sm:w-[130px] shrink-0 h-9 text-xs font-medium rounded-md bg-transparent">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="history" className="text-xs">All Status</SelectItem>
              <SelectItem value="pending" className="text-xs">Pending</SelectItem>
              <SelectItem value="approved" className="text-xs">Approved</SelectItem>
              <SelectItem value="rejected" className="text-xs">Rejected</SelectItem>
            </SelectContent>
          </Select>

          <Button 
            variant="outline" 
            size="sm" 
            className="h-9 px-3 shrink-0 border-dashed text-xs cursor-pointer"
            onClick={() => {
              setSelectedMonth("all");
              setSelectedYear(new Date().getFullYear().toString());
              setSelectedLeaveType("all");
              setActiveTab("history");
              setSelectedEmps([]);
              setEmpSearch("");
            }}
          >
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Reset
          </Button>

          <div className="shrink-0 sm:ml-auto">
            <ExportDropdown 
              onExportCSV={() => {
                const exportData = filteredRequests.map(req => ({
                  "Leave ID": req.id,
                  "Date Submitted": req.createdAt || "-",
                  "Employee": req.employee,
                  "Company": req.companyName || (req.branch?.toUpperCase() === "RAYRENT" ? "RayRent" : "Rayhar Travels"),
                  "Branch": req.branch,
                  "Department": req.department,
                  "Leave Type": req.type,
                  "From": req.from,
                  "To": req.to,
                  "Days": req.days,
                  "Status": req.status,
                  "Reason": req.reason,
                }));
                exportToCSV(exportData, 'Leave_Requests');
              }} 
              onExportPDF={() => window.print()} 
            />
          </div>
        </div>

        {/* Selected Badges directly visible on the page below filter row */}
        {selectedEmps.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-bold text-[#942392] flex items-center gap-1">
              <Users className="w-3 h-3" /> Filtered by:
            </span>
            {selectedEmps.map((e) => (
              <span
                key={e.user_id}
                className="inline-flex items-center gap-1 bg-card border border-[#942392]/30 text-[#942392] dark:text-[#f3a8f1] text-[10px] font-bold px-2 py-0.5 rounded-md shadow-2xs"
              >
                <span className="truncate max-w-[160px]">{e.full_name}</span>
                <button
                  type="button"
                  onClick={() => toggleEmp(e)}
                  className="hover:text-red-500 transition-colors ml-0.5 cursor-pointer"
                  title="Remove filter"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() => setSelectedEmps([])}
              className="text-[10px] text-muted-foreground hover:text-red-500 font-bold ml-1 cursor-pointer underline"
            >
              Clear all
            </button>
          </div>
        )}
      </div>

      <Card className="no-card-anim border border-slate-100 dark:border-slate-700 bg-card shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] rounded-[24px] overflow-hidden">
        {/* Table Content */}
        <CardContent className="p-0">
          {loading ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/20 [&_tr]:border-border/40">
                  <TableRow>
                    <TableHead className="px-3 py-4 text-[10px]">Date Submitted</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">Employee</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">Leave Type</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">From</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">To</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">Days</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">Status</TableHead>
                    {canApprove && <TableHead className="px-3 py-4 text-[10px] text-right print:hidden">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-border/40">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <TableRow key={idx}>
                      <TableCell className="px-3 py-4"><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                      <TableCell className="px-3 py-4">
                        <div className="space-y-1.5">
                          <Skeleton className={`h-4 ${idx % 2 === 0 ? "w-36" : "w-28"} rounded`} />
                          <Skeleton className="h-2.5 w-20 rounded" />
                        </div>
                      </TableCell>
                      <TableCell className="px-3 py-4"><Skeleton className={`h-3.5 ${idx % 2 === 0 ? "w-28" : "w-24"} rounded`} /></TableCell>
                      <TableCell className="px-3 py-4"><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                      <TableCell className="px-3 py-4"><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                      <TableCell className="px-3 py-4"><Skeleton className="h-4 w-8 rounded" /></TableCell>
                      <TableCell className="px-3 py-4"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                      {canApprove && (
                        <TableCell className="px-3 py-4 text-right">
                          <div className="flex justify-end gap-1.5">
                            <Skeleton className="h-7 w-16 rounded-lg" />
                            <Skeleton className="h-7 w-16 rounded-lg" />
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table ref={tableRef}>
                <TableHeader className="bg-muted/20 [&_tr]:border-border/40">
                  <TableRow>
                    <TableHead className="px-3 py-4 text-[10px]">Date Submitted</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">Employee</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">Leave Type</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">From</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">To</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">Days</TableHead>
                    <TableHead className="px-3 py-4 text-[10px]">Status</TableHead>
                    {canApprove && <TableHead className="px-3 py-4 text-[10px] text-right print:hidden">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-border/40">
                  {currentData.length > 0 ? (
                    currentData.map((req) => (
                      <TableRow 
                        key={req.id} 
                        className="hover:bg-muted/30 transition-colors group cursor-pointer"
                        onClick={() => setSelectedRequest(req)}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedRequest(req);
                          }
                        }}
                      >
                        <TableCell className="px-3 py-3.5 text-sm font-medium text-foreground">
                          {req.createdAt || "-"}
                        </TableCell>
                        <TableCell className="px-3 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-md bg-[#942392]/10 text-[#942392] flex items-center justify-center text-xs font-bold shrink-0">
                              {req.employee.charAt(0).toUpperCase()}
                            </div>
                            <div className="flex flex-col">
                              <span
                                className="font-semibold text-foreground group-hover:text-[#942392] transition-colors text-left"
                              >
                                {req.employee}
                              </span>
                              <span className="text-xs text-foreground mt-0.5">
                                {req.branch}
                                {req.id ? <span className="text-muted-foreground"> • ID: {req.id}</span> : null}
                              </span>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3.5">
                          <span className="text-xs font-medium text-foreground flex items-center gap-1.5">
                            {req.type}
                            {req.reason && <Info className="w-3.5 h-3.5 text-slate-950 dark:text-slate-50" />}
                          </span>
                        </TableCell>
                        <TableCell className="px-3 py-3.5 text-sm font-medium text-foreground">
                          {req.from}
                        </TableCell>
                        <TableCell className="px-3 py-3.5 text-sm font-medium text-foreground">
                          {req.to}
                        </TableCell>
                        <TableCell className="px-3 py-3.5">
                          <div className="inline-flex flex-col items-start gap-0.5">
                            <Badge variant="secondary" className="bg-muted/50 font-bold text-foreground rounded-md px-2 py-0.5">
                              {formatLeaveBalance(req.days)}
                            </Badge>
                            {getCompactSessionBadge(req) && (
                              <span className="px-1.5 py-0 rounded bg-[#942392]/10 text-[#942392] text-xs font-semibold uppercase tracking-wider">
                                {getCompactSessionBadge(req)}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3.5">
                          <div className="flex flex-col items-start gap-1">
                            <span className={`inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] whitespace-normal text-center leading-tight max-w-[140px] ${
                              req.status === "Approved" ? "bg-green-50 text-green-600 border-green-200 dark:bg-green-500/10 dark:border-green-500/20" :
                              req.status === "Rejected" ? "bg-red-50 text-[#ff0000] border-red-200 dark:bg-red-500/10 dark:border-red-500/20 dark:text-[#ff0000]" :
                              "bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/20"
                            }`}>
                              {getDisplayStatus(req.status, req.branch, req.companyName)}
                            </span>
                            {(req.unreadDiscussionCount ?? 0) > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#942392] text-white shadow-2xs">
                                <MessageSquare className="w-3 h-3" />
                                {req.unreadDiscussionCount} New
                              </span>
                            ) : (req.discussionCount ?? 0) > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground border border-border/50">
                                <MessageSquare className="w-3 h-3" />
                                {req.discussionCount}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        {canApprove && (
                          <TableCell className="px-3 py-3.5 text-right print:hidden">
                            {!isOwnLeaveRequest(req) &&
                            canUserActOnLeaveStage({
                              userRole: role,
                              userRoleName: roleName,
                              userBranch,
                              userDepartment,
                              userScopeType: scopeType,
                              isCrossCompanyApprover:
                                Array.isArray((user as any)?.approval_company_ids) &&
                                (user as any).approval_company_ids
                                  .map((v: any) => Number(v))
                                  .includes(Number(activeCompany?.id || req.companyId || 0)),
                              reqStatus: req.status,
                              reqBranch: req.branch,
                              reqDepartment: req.department,
                            }) ? (
                              <div className="flex justify-end gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-10 w-10 rounded-md p-0 bg-emerald-50/50 text-emerald-600 hover:text-white hover:bg-emerald-600 border-2 border-emerald-200 hover:border-emerald-600 shadow-sm transition-all cursor-pointer"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(req.id, "approve", req.status, req);
                                  }}
                                  title="Approve"
                                >
                                  <Check className="h-6 w-6" strokeWidth={3} />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  className="h-10 w-10 rounded-md p-0 bg-red-50 text-red-600 hover:text-white hover:bg-red-600 border-2 border-red-200 hover:border-red-600 shadow-sm transition-all cursor-pointer"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAction(req.id, "reject", req.status, req);
                                  }}
                                  title="Reject"
                                >
                                  <X className="h-6 w-6" strokeWidth={3} />
                                </Button>
                              </div>
                            ) : (
                              <span className="text-xs text-foreground/60 font-medium italic">No Action</span>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={canApprove ? 8 : 7} className="h-32 text-center text-foreground">
                        No leave requests found.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
          {!loading && filteredRequests.length > 0 && (
            <div className="print:hidden flex flex-col sm:flex-row items-center justify-between p-4 border-t border-gray-100 dark:border-slate-800 gap-4 bg-slate-50/50 dark:bg-slate-900/50">
                <div className="flex items-center gap-4 text-[10px] font-bold text-foreground uppercase tracking-widest">
                  <span>TOTAL SHOWING {((currentPage - 1) * itemsPerPage) + 1} TO {Math.min(currentPage * itemsPerPage, filteredRequests.length)} OF {filteredRequests.length} ENTRIES</span>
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
                <div className="flex items-center gap-1 overflow-x-auto max-w-[150px] sm:max-w-none scrollbar-hide">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => (
                    <Button
                      key={pageNum}
                      variant={currentPage === pageNum ? "default" : "outline"}
                      size="sm"
                      onClick={() => setCurrentPage(pageNum)}
                      className={`h-7 w-7 p-0 text-[10px] font-bold rounded ${currentPage === pageNum ? 'bg-[#942392] text-white hover:bg-[#680082]' : 'text-foreground'}`}
                    >
                      {pageNum}
                    </Button>
                  ))}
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
          <TableScrollTopButton entriesPerPage={itemsPerPage} threshold={50} tableRef={tableRef} />
        </CardContent>
      </Card>

          </div>
        </CardContent>
      </Card>

      <LeaveDetailsModal
        selectedRequest={selectedRequest}
        onClose={() => setSelectedRequest(null)}
        role={role}
        onMarkedRead={(leaveId) => {
          setRequests((prev) =>
            prev.map((r) => (r.id === leaveId ? { ...r, unreadDiscussionCount: 0 } : r))
          );
        }}
        onApprove={selectedRequest && !isOwnLeaveRequest(selectedRequest) ? (id, currentStatus) => {
          setSelectedRequest(null);
          handleAction(id, "approve", currentStatus, selectedRequest);
        } : undefined}
        onReject={selectedRequest && !isOwnLeaveRequest(selectedRequest) ? (id, currentStatus) => {
          setSelectedRequest(null);
          handleAction(id, "reject", currentStatus, selectedRequest);
        } : undefined}
      />

      {/* Remarks Dialog */}
      <Dialog open={remarksDialogOpen} onOpenChange={setRemarksDialogOpen}>
        <DialogContent className="sm:max-w-[425px] border-none shadow-2xl rounded-[32px] p-0 overflow-hidden">
          <div className={`p-6 text-white ${pendingAction?.action === 'approve' ? 'bg-emerald-500' : 'bg-rose-500'}`}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-3 text-white text-lg font-bold tracking-tight">
                {pendingAction?.action === 'approve' ? <Check className="w-6 h-6" /> : <X className="w-6 h-6" />}
                {pendingAction?.action === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
              </DialogTitle>
              <DialogDescription className="text-white/80 font-bold uppercase text-[9px] tracking-widest">
                Action Required • Staff Registry
              </DialogDescription>
            </DialogHeader>
          </div>
          <div className="p-4 space-y-4">
            <div className="space-y-2">
              <label htmlFor="remarks" className="text-[10px] font-semibold uppercase text-foreground tracking-widest px-1">Remarks / Comments (Optional)</label>
              <textarea
                id="remarks"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Type your feedback here..."
                className="w-full min-h-[120px] rounded-[20px] border-border/50 bg-muted/30 focus:border-[#942392] focus:ring-[#942392] text-sm p-4 transition-all"
              />
            </div>
            <div className="flex flex-col sm:flex-row justify-end gap-3">
              <Button variant="ghost" className="rounded-xl font-black text-[10px] uppercase tracking-widest order-2 sm:order-1" onClick={() => setRemarksDialogOpen(false)}>Cancel</Button>
              <Button
                className={`rounded-xl font-black text-[10px] uppercase tracking-widest px-8 shadow-lg order-1 sm:order-2 ${pendingAction?.action === 'approve' ? 'bg-emerald-500 hover:bg-emerald-600' : 'bg-rose-500 hover:bg-rose-600'}`}
                onClick={submitAction}
                disabled={isSubmitting}
              >
                {isSubmitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                {pendingAction?.action === 'approve' ? 'Approve Now' : 'Reject Now'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
