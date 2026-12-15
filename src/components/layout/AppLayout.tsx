import AppSidebar from "./AppSidebar";
import PresenceFeed from "../PresenceFeed";
import NotificationBell from "../NotificationBell";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigate, useLocation } from "react-router-dom";
import rayharLogo from "@/assets/rayhar-logo.png";
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuLabel, 
  DropdownMenuSeparator, 
  DropdownMenuTrigger 
} from "@/components/ui/dropdown-menu";
import { User, LogOut, ChevronRight, ChevronLeft, Settings, Menu, ClipboardCheck, Calendar, Sparkles, RefreshCw, Sun, Moon, Home, Bell, Building2, ArrowLeft } from "lucide-react";
import { useRole } from "@/contexts/RoleContext";
import { useTheme } from "@/contexts/ThemeContext";
import { API_BASE_URL } from "../../config/api";
import { subscribePresenceStream } from "@/utils/presenceStream";
import { useShiftNotifications } from "@/hooks/useShiftNotifications";
import { useBackgroundLocation } from "@/hooks/useBackgroundLocation";
import { getBreadcrumbs } from "@/utils/breadcrumbs";
import { sanitizeInternalPath } from "@/utils/security";
import PageHeader, { PageHeaderProvider } from "./PageHeader";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { UserAvatar, getSavedAvatar } from "@/utils/avatarUtils";
import { GlobalScrollTopButton } from "../shared/GlobalScrollTopButton";
import { CompanySwitcher } from "@/modules/multi-company/components/CompanySwitcher";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";
import { Skeleton } from "@/components/ui/skeleton";

const isSafeInternalPath = (path: string) => {
  return (
    typeof path === "string" &&
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.startsWith("/\\") &&
    !path.includes("://") &&
    !/^(javascript|data|vbscript):/i.test(path.trim())
  );
};

const getPageTransitionClass = (pathname: string) => {
  if (
    pathname === "/" ||
    pathname === "/analytics" ||
    pathname === "/profile" ||
    pathname.startsWith("/hr-analytics") ||
    pathname.startsWith("/reports") ||
    pathname.startsWith("/outstation/analytics") ||
    pathname.startsWith("/outstation/reports")
  ) {
    return "page-transition-panel";
  }
  return "page-transition-enter";
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuth();
  const { activeCompany, homeCompany, setActiveCompanyId } = useCompany();
  const isSwitchedWorkspace = Boolean(
    activeCompany && homeCompany && activeCompany.id !== homeCompany.id
  );
  const navigate = useNavigate();
  const location = useLocation();
  const { role: resolvedRole, roleName, scopeType, hasPermission, userBranch, userDepartment, userName, userId, isSystemRole, loading: roleLoading } = useRole();
  const normRole = (resolvedRole || "").toLowerCase().trim();
  const normRoleName = (roleName || "").toLowerCase().trim();
  const isCustomRole = !isSystemRole || (
    !["hr_admin", "branch_leader", "head_of_department", "managing_director", "operation_manager", "finance_manager", "assure_leader", "employee", "branch_officer"].includes(normRole) ||
    !["hr admin", "branch leader", "head of department", "managing director", "operation manager", "assure leader", "employee", "branch officer"].includes(normRoleName)
  );
  const canReviewPendingApprovals = Boolean(
    ["hr_admin", "branch_leader", "head_of_department", "managing_director", "operation_manager", "finance_manager", "assure_leader"].includes(normRole) ||
    (typeof hasPermission === "function" && hasPermission("leave.approval"))
  );
  const hasRightSidebar = canReviewPendingApprovals;
  const { theme, toggleTheme } = useTheme();
  useShiftNotifications();
  useBackgroundLocation();

  const safeNavigate = (path?: string) => {
    if (path && isSafeInternalPath(path)) {
      navigate(path);
    } else {
      navigate("/");
    }
  };

  const displayName = userName || user?.full_name || user?.name || "Employee";
  const displayAvatar = (displayName || "E")[0].toUpperCase();

  const currentUserId = userId || user?.user_id || user?.id;
  const currentUserEmail = user?.email;

  const [avatarId, setAvatarId] = useState<string>(() => getSavedAvatar(currentUserId, currentUserEmail));

  useEffect(() => {
    const handleAvatarUpdate = (e: any) => {
      const { avatarId: newAvatarId, userId: eventUserId, email: eventEmail } = e?.detail || {};
      if (eventUserId || eventEmail) {
        const matches = 
          (eventUserId && currentUserId && eventUserId === currentUserId) ||
          (eventEmail && currentUserEmail && eventEmail.toLowerCase() === currentUserEmail.toLowerCase());
        if (matches && newAvatarId) {
          setAvatarId(newAvatarId);
        } else if (matches) {
          setAvatarId(getSavedAvatar(currentUserId, currentUserEmail));
        }
        return;
      }
      setAvatarId(getSavedAvatar(currentUserId, currentUserEmail));
    };
    window.addEventListener("avatarChanged", handleAvatarUpdate);
    return () => window.removeEventListener("avatarChanged", handleAvatarUpdate);
  }, [currentUserId, currentUserEmail]);

  useEffect(() => {
    setAvatarId(getSavedAvatar(currentUserId, currentUserEmail));
  }, [currentUserId, currentUserEmail]);

  const [pendingApprovals, setPendingApprovals] = useState(0);
  const pendingFetchSeqRef = useRef(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMainScrolled, setIsMainScrolled] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const desktopTopBarRef = useRef<HTMLElement | null>(null);
  const mobileTopBarRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();

  const isDashboardPage = location.pathname === "/";
  const isLeaveApplicationPage = location.pathname === "/leave/apply";
  const useStickyPageHeader = !isDashboardPage && !isLeaveApplicationPage;

  // Measure active top bar height so sticky PageHeader sits flush below it at any font scale / viewport
  useEffect(() => {
    const updateTopBarOffset = () => {
      const desktopH = desktopTopBarRef.current?.offsetHeight || 0;
      const mobileH = mobileTopBarRef.current?.offsetHeight || 0;
      const h = desktopH || mobileH || 0;
      if (mainRef.current) {
        mainRef.current.style.setProperty("--app-topbar-height", `${h}px`);
      }
      document.documentElement.style.setProperty("--app-topbar-height", `${h}px`);
    };

    updateTopBarOffset();
    window.addEventListener("resize", updateTopBarOffset, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateTopBarOffset);
      if (desktopTopBarRef.current) ro.observe(desktopTopBarRef.current);
      if (mobileTopBarRef.current) ro.observe(mobileTopBarRef.current);
    }
    return () => {
      window.removeEventListener("resize", updateTopBarOffset);
      ro?.disconnect();
    };
  }, []);

  // Track <main> scroll state for sticky PageHeader subtle bottom shadow, and reset on route change
  useEffect(() => {
    const mainEl = mainRef.current;
    if (!mainEl) return;

    mainEl.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    setIsMainScrolled(false);

    const onScroll = () => {
      const scrolled = mainEl.scrollTop > 4;
      setIsMainScrolled((prev) => (prev === scrolled ? prev : scrolled));
    };

    mainEl.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      mainEl.removeEventListener("scroll", onScroll);
    };
  }, [location.pathname]);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("presenceSidebarCollapsed") === "true";
    }
    return false;
  });

  useEffect(() => {
    localStorage.setItem("presenceSidebarCollapsed", String(sidebarCollapsed));
    window.dispatchEvent(new Event("presenceSidebarCollapsedChanged"));
  }, [sidebarCollapsed]);

  const fetchPendingApprovals = async (seq?: number) => {
    const dashboardUserId = user?.user_id || user?.id;
    if (!dashboardUserId) return;
    const requestSeq = seq ?? ++pendingFetchSeqRef.current;

    try {
      const params = new URLSearchParams({
        userId: dashboardUserId,
        role: resolvedRole,
        roleName: roleName || "",
        scope_type: scopeType || "",
        branch: userBranch || "",
        department: userDepartment || "",
        company_id: String(activeCompany?.id || 1),
      });

      // Use lightweight pending-approvals-count endpoint; fallback to dashboard-stats if backend not yet updated
      let response = await fetch(`${API_BASE_URL}/api/pending-approvals-count?${params}`);
      if (response.status === 404) {
        response = await fetch(`${API_BASE_URL}/api/dashboard-stats?${params}`);
      }
      const data = await response.json();

      if (requestSeq !== pendingFetchSeqRef.current) return;

      if (response.ok && data.success) {
        setPendingApprovals(Number(data.pendingApprovals ?? data.stats?.pendingApprovals ?? 0));
      }
    } catch (error) {
      console.error("Quick Management sync error:", error);
    }
  };

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);

    try {
      // 1. Dispatch in-app refresh event for active views to re-fetch their data
      window.dispatchEvent(new CustomEvent("app:refresh"));

      // 2. Invalidate and refetch all active TanStack queries
      await queryClient.invalidateQueries();

      // 3. Re-fetch pending approvals count in the layout
      await fetchPendingApprovals();

      // 4. Update key to smoothly remount/re-render the active page content
      setRefreshKey((prev) => prev + 1);

      toast.success("Page refreshed successfully", { duration: 1500 });
    } catch (error) {
      console.error("Refresh layout error:", error);
      setRefreshKey((prev) => prev + 1);
    } finally {
      setTimeout(() => {
        setIsRefreshing(false);
      }, 600);
    }
  };

  useEffect(() => {
    if (!canReviewPendingApprovals) {
      setPendingApprovals(0);
      return;
    }

    const seq = ++pendingFetchSeqRef.current;
    void fetchPendingApprovals(seq);
    const interval = setInterval(() => {
      void fetchPendingApprovals();
    }, 60000);

    const unsubscribeSse = subscribePresenceStream((data) => {
      if (
        data &&
        typeof data === "object" &&
        (data.type === "leave-status" ||
          data.type === "leave-request" ||
          data.type === "refresh")
      ) {
        void fetchPendingApprovals();
      }
    });

    const handleInstantSync = () => {
      void fetchPendingApprovals();
    };
    window.addEventListener("rayhar_company_switched", handleInstantSync);
    window.addEventListener("app:refresh", handleInstantSync);

    return () => {
      clearInterval(interval);
      unsubscribeSse();
      window.removeEventListener("rayhar_company_switched", handleInstantSync);
      window.removeEventListener("app:refresh", handleInstantSync);
    };
  }, [
    canReviewPendingApprovals,
    resolvedRole,
    roleName,
    scopeType,
    user?.id,
    user?.user_id,
    userBranch,
    userDepartment,
    activeCompany?.id,
  ]);

  useEffect(() => {
    try {
      sessionStorage.removeItem("attendance_dashboard_daily");
      sessionStorage.removeItem("attendance_dashboard_absent");
      sessionStorage.removeItem("attendance_dashboard_stats");
      if (activeCompany?.id && activeCompany.id !== 1) {
        sessionStorage.removeItem("latestAttendanceUpdate");
      }
    } catch {}
    void queryClient.invalidateQueries();
  }, [activeCompany?.id, queryClient]);

  const today = new Date();
  const calendarYear = today.getFullYear();
  const calendarMonth = today.getMonth();
  const monthName = today.toLocaleString("en-US", { month: "long" });
  const firstDay = new Date(calendarYear, calendarMonth, 1).getDay();
  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
  const calendarDays = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  const weekdays = ["S", "M", "T", "W", "T", "F", "S"];

  const getRouteLabel = (pathname: string) => {
    const safePathname = typeof pathname === "string" ? pathname : "/";
    if (safePathname === "/") return "DASHBOARD";
    if (safePathname.startsWith("/organization")) return "ORGANIZATION & ENTITIES";
    if (safePathname.startsWith("/leave")) return "LEAVE MANAGEMENT";
    if (safePathname.includes("employees")) return "EMPLOYEE DIRECTORY";
    if (safePathname.includes("settings")) return "CONFIGURATION";
    if (safePathname.includes("reports")) return "REPORTS & ANALYTICS";
    if (safePathname.includes("analytics")) return "REPORTS & ANALYTICS";
    if (safePathname.includes("calendar")) return "WORK CALENDAR";
    if (safePathname.includes("attendance")) return "ATTENDANCE";
    if (safePathname.includes("branches")) return "BRANCHES";
    if (safePathname.includes("profile")) return "PROFILE";
    if (safePathname.includes("master")) return "ADMINISTRATION";
    const lastSegment = safePathname.split("/").filter(Boolean).pop();
    return lastSegment ? lastSegment.replace(/-/g, " ").toUpperCase() : "PAGE";
  };

  const getBreadcrumb = () => {
    const pathname = typeof location.pathname === "string" ? location.pathname : "/";

    if (pathname === "/") {
      return ["HOME", "DASHBOARD"];
    }

    if (pathname === "/leave") {
      return ["HOME", "LEAVE MANAGEMENT"];
    }

    if (pathname.startsWith("/leave/")) {
      const leavePageLabels: Record<string, string> = {
        "/leave/apply": "LEAVE APPLICATION",
        "/leave/forms": "MY LEAVE REQUESTS",
        "/leave/admin": "LEAVE APPROVAL",
      };

      return ["HOME", "LEAVE MANAGEMENT", leavePageLabels[pathname] || "PAGE"];
    }

    if (pathname.startsWith("/organization")) {
      let sub = "CORPORATE ENTITIES";
      if (pathname.includes("/personnel")) sub = "PERSONNEL ENTITY";
      else if (pathname.includes("/transfer")) sub = "EMPLOYEE TRANSFER WIZARD";
      else if (pathname.includes("/roles")) sub = "COMPANY ROLES & RBAC";
      else if (pathname.includes("/history")) sub = "TRANSFER CAREER HISTORY";
      else if (pathname.includes("/branches")) sub = "BRANCHES & GEOFENCE";
      else if (pathname.includes("/departments")) sub = "DEPARTMENTS";
      return ["HOME", "ORGANIZATION & ENTITIES", sub];
    }

    if (pathname.includes("employees")) {
      return ["HOME", "EMPLOYEE DIRECTORY"];
    }

    if (pathname.includes("settings")) {
      return ["HOME", "CONFIGURATION"];
    }

    if (pathname.includes("reports") || pathname.includes("analytics")) {
      return ["HOME", "REPORTS & ANALYTICS"];
    }

    if (pathname.includes("calendar")) {
      return ["HOME", "WORK CALENDAR"];
    }

    if (pathname.includes("attendance")) {
      return ["HOME", "ATTENDANCE"];
    }

    if (pathname.includes("branches")) {
      return ["HOME", "BRANCHES"];
    }

    if (pathname.includes("profile")) {
      return ["HOME", "PROFILE"];
    }

    if (pathname.includes("master")) {
      return ["HOME", "ADMINISTRATION"];
    }

    return ["HOME", getRouteLabel(pathname)];
  };

  const pageTitle = getRouteLabel(location.pathname);
  const breadcrumb = getBreadcrumb();

  const getFormattedRoleDisplay = () => {
    if (!resolvedRole && !roleName) return "EMPLOYEE";
    
    const rawCustomTitle = (roleName || "").trim();
    const isStandardTitle = ["branch_leader", "branch leader", "hr_admin", "hr admin", "managing_director", "managing director", "operation_manager", "operation manager", "head_of_department", "head of department", "employee"].includes(rawCustomTitle.toLowerCase());
    const roleStr = (!isStandardTitle && rawCustomTitle ? rawCustomTitle : resolvedRole).replace(/_/g, ' ').toUpperCase();
    const branchStr = (userBranch || '').toUpperCase();
    const deptStr = (userDepartment || '').toUpperCase();
    
    if (roleStr === 'BRANCH LEADER') {
      return branchStr ? `BRANCH LEADER • ${branchStr}` : roleStr;
    }
    
    if (roleStr === 'HEAD OF DEPARTMENT') {
      return deptStr ? `HEAD OF DEPARTMENT • ${deptStr} • HQ` : `HEAD OF DEPARTMENT • HQ`;
    }
    
    if (roleStr === 'MANAGING DIRECTOR') {
      return deptStr ? `MANAGING DIRECTOR • ${deptStr} • HQ` : `MANAGING DIRECTOR • HQ`;
    }
    
    if (roleStr === 'OPERATION MANAGER' || roleStr === 'FINANCE MANAGER') {
      return deptStr ? `OPERATION MANAGER • ${deptStr} • HQ` : `OPERATION MANAGER • HQ`;
    }

    if (roleStr === 'HR ADMIN') {
      return deptStr ? `HR ADMIN • ${deptStr} • HQ` : `HR ADMIN • HQ`;
    }
    
    // Employee or others
    if (branchStr === 'HQ') {
      return deptStr ? `${roleStr} • ${deptStr} • HQ` : `${roleStr} • HQ`;
    } else if (branchStr) {
      return `${roleStr} • ${branchStr}`;
    }
    
    return roleStr;
  };
  
  const formattedRole = getFormattedRoleDisplay();

  return (
    <PageHeaderProvider>
    <div className="flex h-[100dvh] bg-background transition-colors duration-300 max-w-full overflow-hidden overscroll-none">
      <AppSidebar mobileOpen={mobileMenuOpen} onMobileClose={() => setMobileMenuOpen(false)} />
      
      <div className="flex-1 flex flex-col h-[100dvh] min-w-0 overflow-hidden">
        {/* ═══════ DESKTOP TOP BAR ═══════ */}
        <header ref={desktopTopBarRef} className="hidden lg:flex shrink-0 relative z-30 w-full bg-[#942392] py-2.5 px-3 items-center justify-between shadow-md border-b border-[#942392]/15">
          <div className="absolute inset-0 bg-white/[0.02] pointer-events-none" />
          
          <div className="flex items-center justify-between relative z-10 w-full">
            <div className="flex-1">
              <div className="flex items-center text-xs uppercase font-black text-white pl-2">
                {getBreadcrumbs(location.pathname, location.search, resolvedRole).map((crumb, index, arr) => (
                  <div key={index} className="flex items-center">
                    {index === 0 && <Home className="w-3.5 h-3.5 mr-1.5 -mt-0.5" />}
                    {crumb.path ? (
                      <span 
                        className="hover:text-purple-200 cursor-pointer transition-colors" 
                        onClick={() => safeNavigate(crumb.path)}
                      >
                        {crumb.label}
                      </span>
                    ) : (
                      <span>{crumb.label}</span>
                    )}
                    {index < arr.length - 1 && <ChevronRight className="w-3.5 h-3.5 mx-2 opacity-60" />}
                  </div>
                ))}
              </div>
            </div>
            
            <div className="flex items-center gap-3 sm:gap-4 relative z-10 ml-auto shrink-0">
              <CompanySwitcher variant="header" />
              <button 
                onClick={handleRefresh} 
                disabled={isRefreshing}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl hover:bg-white/10 transition-all text-white font-semibold text-xs border border-white/20 bg-white/5 active:scale-95 disabled:opacity-75 cursor-pointer"
                title="Kemaskini Halaman / Refresh Page"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-purple-300" : ""}`} />
                <span className="hidden sm:inline">{isRefreshing ? "Refreshing..." : "Refresh"}</span>
              </button>
              <button 
                onClick={toggleTheme} 
                className="p-1.5 rounded-xl text-white hover:bg-white/10 transition-all duration-300 relative z-10 flex items-center justify-center border border-white/15 bg-white/5 hover:scale-105 active:scale-95"
                title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
              >
                {theme === "light" ? (
                  <Moon className="w-4 h-4 text-purple-250" />
                ) : (
                  <Sun className="w-4 h-4 text-yellow-300" />
                )}
              </button>
              <NotificationBell />
              <DropdownMenu>
                <DropdownMenuTrigger className="outline-none relative z-10">
                    <div className="flex items-center gap-3 pr-1 group cursor-pointer">
                    {roleLoading ? (
                      <>
                        <div className="text-right hidden sm:flex flex-col items-end space-y-1.5">
                          <Skeleton className="h-3 w-28 rounded bg-white/30" />
                          <Skeleton className="h-2.5 w-16 rounded bg-white/20" />
                        </div>
                        <Skeleton className="h-9 w-9 rounded-xl bg-white/25 border border-white/20" />
                      </>
                    ) : (
                      <>
                        <div className="text-right hidden sm:block space-y-0.5">
                          <p className="text-xs font-black text-white group-hover:text-purple-200 transition-colors">{displayName}</p>
                          <p className="text-[9px] font-black text-purple-200/60 uppercase tracking-widest opacity-80 leading-none">
                            {formattedRole}
                          </p>
                        </div>
                        <div className="h-9 w-9 rounded-xl bg-card text-[#942392] flex items-center justify-center font-black text-xs shadow-lg shadow-purple-950/40 group-hover:scale-105 transition-transform border border-white/20 overflow-hidden p-0.5">
                          <UserAvatar avatarId={avatarId} name={displayName} className="w-full h-full" />
                        </div>
                      </>
                    )}
                  </div>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 mt-3 rounded-2xl p-2 border border-white/10 bg-slate-950/95 backdrop-blur-xl shadow-2xl text-white">
                  <DropdownMenuLabel className="px-3 py-2 border-b border-white/5">
                    <div className="flex flex-col space-y-0.5">
                      <p className="text-sm font-black text-white">{displayName}</p>
                      <p className="text-[10px] text-purple-300 font-bold truncate opacity-90">{formattedRole}</p>
                      <p className="text-[9px] text-purple-300 font-medium truncate opacity-60">{user?.email}</p>
                    </div>
                  </DropdownMenuLabel>
                  <div className="profile-menu-nav pt-1.5 pb-0.5">
                    <DropdownMenuItem onClick={() => navigate("/profile")} className="profile-nav-item rounded-xl pl-4 pr-3 py-2.5 cursor-pointer text-white hover:text-white focus:text-white data-[highlighted]:text-white font-medium">
                      <User className="mr-2.5 h-4 w-4 shrink-0 text-white" />
                      <span className="text-white font-medium">My Profile</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => navigate("/notifications")} className="profile-nav-item rounded-xl pl-4 pr-3 py-2.5 cursor-pointer text-white hover:text-white focus:text-white data-[highlighted]:text-white font-medium">
                      <Bell className="mr-2.5 h-4 w-4 shrink-0 text-white" />
                      <span className="text-white font-medium">Notifications</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator className="bg-white/5 my-1" />
                    <DropdownMenuItem onClick={() => signOut()} className="profile-nav-item profile-nav-signout rounded-xl pl-4 pr-3 py-2.5 cursor-pointer text-red-400 font-bold hover:text-red-400 focus:text-red-400 data-[highlighted]:text-red-400">
                      <LogOut className="mr-2.5 h-4 w-4 shrink-0 text-red-400" />
                      <span>Sign Out</span>
                    </DropdownMenuItem>
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        {/* ═══════ MOBILE TOP BAR ═══════ */}
        <div 
          ref={mobileTopBarRef}
          className="lg:hidden print:hidden shrink-0 relative z-30 px-2.5 pb-2 pt-2 bg-background/95 backdrop-blur-md transition-colors duration-300"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 8px)' }}
        >
          <div className="bg-[#942392] rounded-[16px] p-1.5 px-2.5 flex items-center justify-between gap-2 shadow-lg border border-[#942392]/15 top-nav-bar">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 active:bg-white/30 transition-colors touch-target"
                aria-label="Open navigation menu"
              >
                <Menu className="h-4.5 w-4.5" />
              </button>
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <CompanySwitcher variant="header" className="w-fit max-w-full sm:max-w-[210px] text-[10px] px-2 py-1" />
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button 
                onClick={handleRefresh} 
                disabled={isRefreshing}
                className="p-1.5 rounded-md hover:bg-white/10 transition-all text-white/80 active:scale-95 disabled:opacity-75 cursor-pointer"
                title="Kemaskini Halaman / Refresh Page"
              >
                <RefreshCw className={`w-4 h-4 text-white/80 ${isRefreshing ? "animate-spin text-purple-300" : ""}`} />
              </button>
              <button 
                onClick={toggleTheme} 
                className="p-1.5 rounded-md hover:bg-white/10 transition-colors text-white/80 flex items-center justify-center"
                title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
              >
                {theme === "light" ? (
                  <Moon className="w-4 h-4 text-purple-250" />
                ) : (
                  <Sun className="w-4 h-4 text-yellow-300" />
                )}
              </button>
              <NotificationBell />
              <DropdownMenu>
                <DropdownMenuTrigger className="outline-none">
                <div className="h-8 w-8 rounded-lg bg-card text-[#942392] flex items-center justify-center font-black text-xs shadow-md hover:scale-105 active:scale-95 transition-transform border border-white/20 overflow-hidden p-0.5">
                  <UserAvatar avatarId={avatarId} name={displayName} className="w-full h-full" />
                </div>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 mt-3 rounded-2xl p-2 border border-white/10 bg-slate-950/95 backdrop-blur-xl shadow-2xl text-white">
                <DropdownMenuLabel className="px-3 py-2 border-b border-white/5">
                  <div className="flex flex-col space-y-0.5">
                    <p className="text-sm font-black text-white">{displayName}</p>
                    <p className="text-[10px] text-purple-300 font-bold truncate opacity-90">{formattedRole}</p>
                    <p className="text-[9px] text-purple-300 font-medium truncate opacity-60">{user?.email}</p>
                  </div>
                </DropdownMenuLabel>
                <div className="profile-menu-nav pt-1.5 pb-0.5">
                  <DropdownMenuItem onClick={() => navigate("/profile")} className="profile-nav-item rounded-xl pl-4 pr-3 py-2.5 cursor-pointer text-white hover:text-white focus:text-white data-[highlighted]:text-white font-medium">
                    <User className="mr-2.5 h-4 w-4 shrink-0 text-white" />
                    <span className="text-white font-medium">My Profile</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate("/notifications")} className="profile-nav-item rounded-xl pl-4 pr-3 py-2.5 cursor-pointer text-white hover:text-white focus:text-white data-[highlighted]:text-white font-medium">
                    <Bell className="mr-2.5 h-4 w-4 shrink-0 text-white" />
                    <span className="text-white font-medium">Notifications</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="bg-white/5 my-1" />
                  <DropdownMenuItem onClick={() => signOut()} className="profile-nav-item profile-nav-signout rounded-xl pl-4 pr-3 py-2.5 cursor-pointer text-red-400 font-bold hover:text-red-400 focus:text-red-400 data-[highlighted]:text-red-400">
                    <LogOut className="mr-2.5 h-4 w-4 shrink-0 text-red-400" />
                    <span>Sign Out</span>
                  </DropdownMenuItem>
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
            </div>
          </div>
        </div>

        <main ref={mainRef} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-none relative min-w-0 scroll-smooth">
        {/* ═══════ SUBTLE WORKSPACE CONTEXT INDICATOR (Only when switched away from Home Company) ═══════ */}
        {isSwitchedWorkspace && activeCompany && homeCompany && (
          <div className="print:hidden w-full px-3 sm:px-5 py-2 bg-amber-50/95 dark:bg-amber-950/35 border-b border-amber-300/70 dark:border-amber-700/40 backdrop-blur-xs flex flex-wrap items-center justify-between gap-2 transition-all animate-in fade-in slide-in-from-top-1 duration-200">
            <div className="flex items-center gap-2 text-xs text-amber-950 dark:text-amber-100 min-w-0">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#942392]/10 dark:bg-amber-400/15 text-[#942392] dark:text-amber-300 shrink-0">
                <Building2 className="w-3.5 h-3.5" />
              </span>
              <span className="truncate">
                <span className="font-semibold">
                  Managing {activeCompany.company_type === "subsidiary" ? "Subsidiary" : "Company"}:
                </span>{" "}
                <strong className="font-black uppercase tracking-wide text-[#942392] dark:text-amber-200">
                  {activeCompany.company_name}
                </strong>
                <span className="hidden md:inline text-amber-900/75 dark:text-amber-200/75 font-medium ml-1.5">
                  (Staff &amp; settings apply here)
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveCompanyId(homeCompany.id)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#942392] hover:bg-[#7d1d7b] text-white text-[11px] font-bold tracking-wide transition-all shadow-xs active:scale-95 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Back to {homeCompany.company_name}</span>
            </button>
          </div>
        )}

        {/* ═══════ MAIN CONTENT ═══════ */}
        <div
          className={`relative px-4 pb-4 sm:px-4 sm:pb-4 lg:px-5 lg:pb-5 w-full mx-auto ${
            useStickyPageHeader ? "pt-0" : "pt-4 sm:pt-4 lg:pt-5"
          }`}
        >
          
          <div className="flex flex-col lg:flex-row gap-4 lg:gap-8 items-start relative w-full">
            
            {/* Ruang Kerja Utama (70% - 90%) */}
            <div className="flex-1 min-w-0 transition-all duration-500 ease-in-out w-full">
              {useStickyPageHeader && (
                <PageHeader sticky showSeparator isScrolled={isMainScrolled} />
              )}
              <div
                key={`${location.pathname}-${refreshKey}-${activeCompany?.id || 1}`}
                className={`w-full space-y-2.5 sm:space-y-3 ${getPageTransitionClass(location.pathname)}`}
              >
                {isLeaveApplicationPage && (
                  <PageHeader sticky={false} showSeparator={false} />
                )}
                <div className="w-full">
                  {children}
                </div>
              </div>
            </div>

            {/* Panel Sisi (Collapsible Sidebar - 30% or slim) */}
            {hasRightSidebar && (
              <aside 
                className={`hidden lg:flex flex-col shrink-0 transition-all duration-500 ease-in-out py-1 sticky top-4 max-h-[calc(100dvh-var(--app-topbar-height,48px)-32px)] overflow-visible ${
                  useStickyPageHeader ? "mt-4 lg:mt-5" : ""
                } ${
                  sidebarCollapsed 
                    ? "w-[64px] relative border-l border-border/20 pl-2.5" 
                    : "w-[280px] relative border-l border-border/20 pl-3"
                }`}
              >
              {/* Floating Toggle Button on Left Boundary */}
              <button
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                className={`absolute z-50 flex h-7 w-7 items-center justify-center rounded-md bg-[#942392] text-white shadow-md hover:scale-110 active:scale-95 transition-transform border border-white/20 ${
                  sidebarCollapsed ? "-left-3.5 top-28" : "-left-3.5 top-28 xl:-left-3.5"
                }`}
                aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                <ChevronLeft className={`h-4 w-4 transition-transform duration-500 ${sidebarCollapsed ? "rotate-180" : ""}`} />
              </button>

              {/* Scrollable Panel content */}
              <div className="flex-1 w-full overflow-y-auto overscroll-y-none scrollbar-none flex flex-col gap-4 py-2 px-3">
                {!sidebarCollapsed ? (
                  <>
                    {/* ═══════ PENDING APPROVALS ═══════ */}
                    {canReviewPendingApprovals && (
                      <div className="shrink-0 bg-[#942392] p-3.5 rounded-[20px] shadow-lg text-white relative overflow-hidden group w-full transition-all duration-500">
                        <div className="absolute top-0 right-0 w-24 h-24 bg-white/5 rounded-md -mr-8 -mt-8 transition-transform group-hover:scale-110" />
                        
                        <div className="flex items-center justify-between mb-3">
                          <div>
                            <h3 className="text-xs font-black text-white/95 uppercase tracking-widest">
                              Pending Approvals
                            </h3>
                            <p className="text-[10px] text-purple-200/80 font-bold mt-0.5">
                              Requires your review
                            </p>
                          </div>
                          
                          <div className="h-8 min-w-[32px] px-2.5 rounded-md bg-white/20 text-white flex items-center justify-center font-black text-xs border border-white/10 shrink-0 shadow-sm">
                            {pendingApprovals}
                          </div>
                        </div>
                        
                        <button
                          onClick={() => navigate("/leave/admin")}
                          className="w-full mt-3 py-2 px-3.5 bg-purple-50 dark:bg-purple-950/40 text-[#942392] dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/60 rounded-xl font-black text-[11px] transition-all shadow-md active:scale-98 tracking-wider uppercase"
                        >
                          View Requests
                        </button>
                      </div>
                    )}

                    {/* ═══════ SECONDARY CARD: PRESENCE FEED ═══════ */}
                    {["hr_admin", "managing_director"].includes(resolvedRole) && (
                      <PresenceFeed key={`presence-exp-${activeCompany?.id || 1}`} isCollapsed={false} />
                    )}
                  </>
                ) : (
                  /* Unified Collapsed Dock */
                  <div className="bg-white/30 dark:bg-black/30 backdrop-blur-md border border-white/20 dark:border-white/5 rounded-[20px] p-2 flex flex-col items-center gap-3 shadow-[0_2px_12px_rgba(0,0,0,0.06)] w-full py-3.5 overflow-visible">
                    {canReviewPendingApprovals && (
                      <div 
                        onClick={() => navigate("/leave/admin")}
                        className="cursor-pointer group relative flex flex-col items-center justify-center w-9 h-9 rounded-xl bg-[#942392] hover:bg-[#942392]/90 text-white shadow-sm transition-all shrink-0"
                      >
                        <ClipboardCheck className="w-5 h-5" />
                        {pendingApprovals > 0 && (
                          <span className="absolute -top-1.5 -right-1.5 flex h-4.5 min-w-[18px] items-center justify-center rounded-md bg-red-500 px-1 text-[9px] font-black text-white border border-white dark:border-slate-900 shadow-sm">
                            {pendingApprovals}
                          </span>
                        )}
                        
                        <div className="absolute right-full mr-3 px-3 py-2 bg-slate-900 dark:bg-slate-950 text-white text-xs rounded-xl shadow-xl opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-200 whitespace-nowrap z-[9999] transform -translate-x-2 group-hover:translate-x-0 border border-slate-800 flex flex-col gap-0.5 animate-in fade-in slide-in-from-right-2">
                          <p className="font-bold text-slate-100">Pending Approvals</p>
                          <p className="opacity-80">{pendingApprovals} requests require review</p>
                        </div>
                      </div>
                    )}

                    {["hr_admin", "managing_director"].includes(resolvedRole) && (
                      <PresenceFeed key={`presence-col-${activeCompany?.id || 1}`} isCollapsed={true} />
                    )}
                  </div>
                )}
              </div>

            </aside>
            )}
          </div>
        </div>
        </main>
      </div>
      <GlobalScrollTopButton />
    </div>
    </PageHeaderProvider>
  );
}

