import React from "react";
import { useNavigate } from "react-router-dom";
import { ShieldAlert, ArrowLeft } from "lucide-react";
import { useRole } from "@/contexts/RoleContext";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";

interface ForbiddenPopupProps {
  title?: string;
  message?: string;
  returnPath?: string;
  returnLabel?: string;
}

export const ForbiddenPopup: React.FC<ForbiddenPopupProps> = ({
  title = "403 | Forbidden",
  message = "You are not authorized to view this page.",
  returnPath = "/",
  returnLabel = "Return to Dashboard",
}) => {
  const navigate = useNavigate();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="route-forbidden-title"
        className="w-full max-w-md rounded-2xl bg-card dark:bg-neutral-900 border border-border dark:border-neutral-800 shadow-2xl p-6 sm:p-8 text-center space-y-5 animate-in fade-in zoom-in-95 duration-200"
      >
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <div className="space-y-2">
          <h2
            id="route-forbidden-title"
            className="text-lg font-black tracking-tight text-foreground"
          >
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">{message}</p>
        </div>
        <button
          type="button"
          onClick={() => navigate(returnPath, { replace: true })}
          className="inline-flex items-center justify-center gap-2 w-full px-5 py-2.5 rounded-xl bg-[#942392] hover:bg-[#7d1d7b] text-white text-xs font-black uppercase tracking-wider shadow-md transition-all active:scale-98 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{returnLabel}</span>
        </button>
      </div>
    </div>
  );
};

export interface PermissionRouteProps {
  permission?: string | string[];
  moduleKey?: string;
  requireParentGroupAdmin?: boolean;
  allowStandardEmployee?: boolean;
  children: React.ReactNode;
}

export const PermissionRoute: React.FC<PermissionRouteProps> = ({
  permission,
  moduleKey,
  requireParentGroupAdmin = false,
  allowStandardEmployee = false,
  children,
}) => {
  const { role, hasPermission, loading: roleLoading } = useRole();
  const { isModuleEnabled, isPermissionEnabled, isParentGroupAdmin } = useCompany();

  if (roleLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#942392]" />
      </div>
    );
  }

  if (requireParentGroupAdmin && !isParentGroupAdmin) {
    return <ForbiddenPopup />;
  }

  if (moduleKey && !isModuleEnabled(moduleKey)) {
    return <ForbiddenPopup />;
  }

  if (permission) {
    const permEnabled = Array.isArray(permission)
      ? permission.some((p) => isPermissionEnabled(p))
      : isPermissionEnabled(permission);

    if (!permEnabled) {
      return <ForbiddenPopup />;
    }

    const normRole = (role || "employee").toLowerCase().trim();
    const isStandardEmployee = normRole === "employee" || normRole === "branch_officer";

    if (!(allowStandardEmployee && isStandardEmployee) && !hasPermission(permission)) {
      return <ForbiddenPopup />;
    }
  }

  return <>{children}</>;
};

export default PermissionRoute;
