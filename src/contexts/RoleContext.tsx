import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useAuth } from "./AuthContext";
import { API_BASE_URL } from "../config/api";

export type UserRole =
  | "employee"
  | "branch_leader"
  | "hr_admin"
  | "managing_director"
  | "operation_manager"
  | "branch_officer"
  | "head_of_department"
  | (string & {});

interface RoleContextType {
  role: string;
  roleName: string;
  roleId?: string;
  isSystemRole: boolean;
  scopeType: string;
  permissions: string[];
  permissionLevels: Record<string, 'view' | 'edit'>;
  hasPermission: (permission: string | string[]) => boolean;
  canEdit: (permissionKey: string) => boolean;
  canView: (permissionKey: string) => boolean;
  setRole: (role: string) => void;
  userName: string;
  userBranch: string;
  userDepartment: string;
  userId: string | undefined;
  loading: boolean;
  refreshPermissions: () => Promise<void>;
}

const RoleContext = createContext<RoleContextType | undefined>(undefined);

export const normalizeRole = (rawRole?: string, rawScope?: string, copiedFromRole?: string): string => {
  if (!rawRole && !copiedFromRole && !rawScope) return "employee";
  const r = String(rawRole || "").trim().toLowerCase();
  const c = String(copiedFromRole || "").trim().toLowerCase();
  const s = String(rawScope || "").trim().toLowerCase();

  if (r === 'hr' || r === 'hr admin' || r === 'hr_admin' || r === 'admin' || r.includes('hr admin') || r.includes('hr_admin') || c.includes('hr admin') || c === 'hr_admin') return 'hr_admin';
  if (r === 'md' || r === 'managing director' || r === 'managing_director' || r.includes('managing director') || c.includes('managing director') || c === 'md') return 'managing_director';
  if (r.includes('assure leader') || r.includes('assure_leader') || r.includes('assure') || c.includes('assure')) return 'assure_leader';
  if (r.includes('branch leader') || r.includes('branch_leader') || r.includes('branch manager') || r.includes('supervisor') || c.includes('branch leader') || c === 'branch_leader') return 'branch_leader';
  if (r.includes('branch officer') || r.includes('branch_officer')) return 'branch_officer';
  if (r.includes('finance manager') || r.includes('operation manager') || r.includes('operations manager') || r.includes('operation_manager') || c.includes('operation manager')) return 'operation_manager';
  if (r.includes('head of department') || r.includes('hod') || r.includes('head_of_department') || c.includes('head of department') || c === 'hod') return 'head_of_department';

  // Prioritize explicit RBAC scope boundary before generic name fallback (e.g. custom role "Employee - testing" with "Branch Data Only" scope)
  if (s.includes('department')) return 'head_of_department';
  if (s.includes('branch')) return 'branch_leader';
  if (s.includes('company')) return 'operation_manager';
  if (s.includes('parent') || s.includes('group')) return 'managing_director';

  if (r.includes('employee') || r.includes('staff') || r.includes('driver') || r === 'user' || c === 'employee') return 'employee';
  if (s.includes('own') || s.includes('self')) return 'employee';

  return r || "employee";
};

export const formatRoleDisplayName = (roleStr?: string): string => {
  if (!roleStr) return "Employee";
  const norm = normalizeRole(roleStr);
  switch (norm) {
    case 'hr_admin': return 'HR Admin';
    case 'managing_director': return 'Managing Director';
    case 'operation_manager': return 'Operation Manager';
    case 'head_of_department': return 'Head of Department';
    case 'assure_leader': return 'Assure Leader';
    case 'branch_leader': return 'Branch Leader';
    case 'employee': return 'Employee';
    default:
      return roleStr.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
};

export const normalizeScopeType = (rawScope?: string, rawRole?: string): string => {
  const normR = normalizeRole(rawRole);
  const s = String(rawScope || "").trim();
  const sLower = s.toLowerCase();
  if (sLower && sLower !== "current company only") {
    if (sLower === "parent group access" || sLower.includes("parent") || sLower.includes("group")) return "Parent Group Data";
    if (sLower.includes("own") || sLower.includes("self")) return "Own Data Only";
    if (sLower.includes("department")) return "Department Data Only";
    if (sLower.includes("branch")) return "Branch Data Only";
    if (sLower.includes("company")) return "Company Staff Data";
  }
  if (!s || sLower === "current company only") {
    if (normR === "employee") return "Own Data Only";
    if (normR === "branch_leader" || normR === "branch_officer") return "Branch Data Only";
    if (normR === "hr_admin" || normR === "managing_director") return "Parent Group Data";
    if (normR === "operation_manager" || normR === "head_of_department" || normR === "assure_leader" || normR === "finance_manager") return "Company Staff Data";
    return "Own Data Only";
  }
  return s;
};

export const RoleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, updateUserLocal } = useAuth();
  const resolvedUserId = user?.user_id || user?.id;

  const getInitialRole = (): string => {
    if (user?.role) return normalizeRole(user.role, user.scope_type, (user as any).copied_from_role_name);
    try {
      const cached = sessionStorage.getItem("presence_cached_role");
      const cachedScope = sessionStorage.getItem("presence_cached_scope_type") || "";
      if (cached) return normalizeRole(cached, cachedScope);
    } catch {}
    return "employee";
  };

  const getInitialRoleName = (): string => {
    if (user?.role_name) return user.role_name;
    try {
      const cached = sessionStorage.getItem("presence_cached_role_name");
      if (cached) return cached;
    } catch {}
    if (user?.role && !["employee", "branch_leader", "hr_admin", "managing_director", "operation_manager", "head_of_department"].includes(String(user.role).toLowerCase())) {
      return user.role;
    }
    return formatRoleDisplayName(user?.role || "employee");
  };

  const getInitialPermissions = (): string[] => {
    if (Array.isArray(user?.permissions) && user.permissions.length > 0) {
      return user.permissions;
    }
    try {
      const cached = sessionStorage.getItem("presence_cached_permissions");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  };

  const getInitialPermissionLevels = (): Record<string, 'view' | 'edit'> => {
    try {
      const cached = sessionStorage.getItem("presence_cached_permission_levels");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return {};
  };

  const getInitialBranch = (): string => {
    if (user?.branch) return user.branch;
    try {
      return sessionStorage.getItem("presence_cached_branch") || "HQ";
    } catch {}
    return "HQ";
  };

  const getInitialDept = (): string => {
    if (user?.department) return user.department;
    try {
      return sessionStorage.getItem("presence_cached_department") || "";
    } catch {}
    return "";
  };

  const getInitialName = (): string => {
    if (user?.full_name || user?.name || user?.email) return user.full_name || user.name || user.email;
    try {
      return sessionStorage.getItem("presence_cached_name") || "";
    } catch {}
    return "";
  };

  const [role, setRole] = useState<string>(getInitialRole);
  const [roleName, setRoleName] = useState<string>(getInitialRoleName);
  const [roleId, setRoleId] = useState<string | undefined>(user?.role_id);
  const [isSystemRole, setIsSystemRole] = useState<boolean>(user?.is_system_role ?? true);
  const [scopeType, setScopeType] = useState<string>(() => {
    const initialR = getInitialRole();
    if (user?.scope_type) return normalizeScopeType(user.scope_type, initialR);
    try {
      const cached = sessionStorage.getItem("presence_cached_scope_type") || "";
      return normalizeScopeType(cached, initialR);
    } catch {}
    return normalizeScopeType("", initialR);
  });
  const [permissions, setPermissions] = useState<string[]>(getInitialPermissions);
  const [permissionLevels, setPermissionLevels] = useState<Record<string, 'view' | 'edit'>>(getInitialPermissionLevels);
  const [userName, setUserName] = useState<string>(getInitialName);
  const [userBranch, setUserBranch] = useState<string>(getInitialBranch);
  const [userDepartment, setUserDepartment] = useState<string>(getInitialDept);
  const [loading, setLoading] = useState<boolean>(() => !Boolean(getInitialName()));
  const lastFetchedUserRef = useRef<string>("");
  const isFetchingRef = useRef<boolean>(false);

  const hasPermission = useCallback((permission: string | string[]): boolean => {
    // HR Admin super-bypass
    const norm = (role || "").toLowerCase();
    if (norm === "hr_admin" || norm === "hr admin" || norm === "admin") {
      return true;
    }
    if (permissions.includes("*")) {
      return true;
    }
    if (Array.isArray(permission)) {
      return permission.some(p => permissions.includes(p));
    }
    return permissions.includes(permission);
  }, [role, permissions]);

  const canEdit = useCallback((permissionKey: string): boolean => {
    const norm = (role || "").toLowerCase();
    if (norm === "hr_admin" || norm === "hr admin" || norm === "admin") {
      return true;
    }
    if (permissions.includes("*")) {
      return true;
    }
    if (!permissions.includes(permissionKey)) {
      return false;
    }
    const level = permissionLevels[permissionKey] || 'edit';
    return level === 'edit';
  }, [role, permissions, permissionLevels]);

  const canView = useCallback((permissionKey: string): boolean => {
    return hasPermission(permissionKey);
  }, [hasPermission]);

  const fetchUserData = useCallback(async (force = false) => {
    const targetId = resolvedUserId || user?.email;
    if (!targetId) {
      setLoading(false);
      return;
    }
    if (!force && lastFetchedUserRef.current === targetId) return;
    if (isFetchingRef.current) return;

    lastFetchedUserRef.current = targetId;
    isFetchingRef.current = true;
    if (!getInitialName()) {
      setLoading(true);
    }
    try {
      const response = await fetch(`${API_BASE_URL}/api/user-details/${targetId}`);
      const data = await response.json();

      if (response.ok && data.success && data.profile) {
        const fetchedName = data.profile.full_name || user?.full_name || user?.name || user?.email || "User";
        const fetchedBranch = data.profile.branch || "HQ";
        const fetchedDept = data.profile.department || "";
        const rawScope = data.scope_type || data.profile?.scope_type || "";
        const copiedFromRole = data.copied_from_role_name || data.profile?.copied_from_role_name || "";
        const parsedRole = normalizeRole(data.role_name || data.role || user?.role, rawScope, copiedFromRole);
        const resolvedRName = data.role_name || data.profile.role_name || (data.role && !["employee", "branch_leader", "hr_admin", "managing_director", "operation_manager", "head_of_department"].includes(String(data.role).toLowerCase()) ? data.role : formatRoleDisplayName(parsedRole));
        const resolvedRId = data.role_id || data.profile.role_id;
        const resolvedIsSys = data.is_system_role ?? data.profile.is_system_role ?? true;
        const fetchedPerms = Array.isArray(data.permissions) ? data.permissions : [];
        const fetchedPermLevels = (data.permission_levels && typeof data.permission_levels === 'object') ? data.permission_levels : {};

        const resolvedScopeType = normalizeScopeType(rawScope, parsedRole);

        setUserName(fetchedName);
        setUserBranch(fetchedBranch);
        setUserDepartment(fetchedDept);
        setRole(parsedRole);
        setRoleName(resolvedRName);
        setRoleId(resolvedRId);
        setIsSystemRole(resolvedIsSys);
        setScopeType(resolvedScopeType);
        setPermissions(fetchedPerms);
        setPermissionLevels(fetchedPermLevels);

        try {
          sessionStorage.setItem("presence_cached_role", parsedRole);
          sessionStorage.setItem("presence_cached_role_name", resolvedRName);
          sessionStorage.setItem("presence_cached_branch", fetchedBranch);
          sessionStorage.setItem("presence_cached_department", fetchedDept);
          sessionStorage.setItem("presence_cached_name", fetchedName);
          sessionStorage.setItem("presence_cached_scope_type", resolvedScopeType);
          sessionStorage.setItem("presence_cached_permissions", JSON.stringify(fetchedPerms));
          sessionStorage.setItem("presence_cached_permission_levels", JSON.stringify(fetchedPermLevels));
          if (resolvedRId) sessionStorage.setItem("presence_cached_role_id", resolvedRId);
        } catch {}

        if (updateUserLocal) {
          updateUserLocal({
            full_name: fetchedName,
            name: fetchedName,
            branch: fetchedBranch,
            department: fetchedDept,
            role: parsedRole,
            role_name: resolvedRName,
            role_id: resolvedRId,
            is_system_role: resolvedIsSys,
            scope_type: resolvedScopeType,
            attendance_exempt: Boolean(data.attendance_exempt ?? data.profile?.attendance_exempt ?? false),
            approval_company_ids: Array.isArray(data.approval_company_ids)
              ? data.approval_company_ids
              : Array.isArray(data.profile?.approval_company_ids)
                ? data.profile.approval_company_ids
                : [],
            permissions: fetchedPerms
          });
        }
      }
    } catch (error) {
      console.error("Role & permission fetch error:", error);
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  }, [resolvedUserId, user?.email, updateUserLocal]);

  useEffect(() => {
    if (!user) {
      lastFetchedUserRef.current = "";
      isFetchingRef.current = false;
      setLoading(false);
      setUserName("");
      setUserBranch("");
      setUserDepartment("");
      setRole("employee");
      setRoleName("Employee");
      setScopeType("Own Data Only");
      setPermissions([]);
      setPermissionLevels({});
      try {
        sessionStorage.removeItem("presence_cached_permission_levels");
      } catch {}
      return;
    }

    // Immediate sync from session user
    if (user.role) {
      const norm = normalizeRole(user.role_name || user.role, user.scope_type, (user as any).copied_from_role_name);
      setRole(norm);
      setScopeType(normalizeScopeType(user.scope_type, norm));
    } else if (user.scope_type) {
      setScopeType(normalizeScopeType(user.scope_type, role));
    }
    if (user.role_name) {
      setRoleName(user.role_name);
    }
    if (Array.isArray(user.permissions)) {
      setPermissions(user.permissions);
    }
    if (user.branch) setUserBranch(user.branch);
    if (user.department) setUserDepartment(user.department);
    if (user.full_name || user.name || user.email) {
      setUserName(user.full_name || user.name || user.email);
    }

    fetchUserData();
  }, [resolvedUserId, user?.email, fetchUserData]);

  const contextValue = useMemo(() => ({
    role,
    roleName,
    roleId,
    isSystemRole,
    scopeType,
    permissions,
    permissionLevels,
    hasPermission,
    canEdit,
    canView,
    setRole,
    userName,
    userBranch,
    userDepartment,
    userId: resolvedUserId,
    loading,
    refreshPermissions: () => fetchUserData(true)
  }), [
    role,
    roleName,
    roleId,
    isSystemRole,
    scopeType,
    permissions,
    permissionLevels,
    hasPermission,
    canEdit,
    canView,
    setRole,
    userName,
    userBranch,
    userDepartment,
    resolvedUserId,
    loading,
    fetchUserData
  ]);

  return (
    <RoleContext.Provider value={contextValue}>
      {children}
    </RoleContext.Provider>
  );
};

export const useRole = () => {
  const ctx = useContext(RoleContext);
  if (!ctx) throw new Error("useRole must be used within RoleProvider");
  return ctx;
};
