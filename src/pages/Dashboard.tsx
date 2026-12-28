import React from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useRole } from "@/contexts/RoleContext";
import StatCard from "@/components/shared/StatCard";
import { useToast } from "@/components/ui/use-toast";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Users,
  Clock,
  CalendarCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCcw,
  CalendarOff,
  ArrowRight,
  FileText,
  Bell,
  Shield,
  UserCheck,
  TrendingUp,
  Activity,
  Building2,
  Scale,
  BarChart,
  Info,
  TrendingDown,
  ChevronRight,
  CalendarDays,
  MapPin,
  Zap,
  User,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import PageHeader from "@/components/layout/PageHeader";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { API_BASE_URL } from "../config/api";
import { subscribePresenceStream } from "@/utils/presenceStream";
import { formatLeaveDays, getCompactSessionBadge } from "@/utils/leaveFormat";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { format, isToday } from "date-fns";
import { cn } from "@/lib/utils";
import { LeaveDetailsModal } from "@/components/leave/LeaveDetailsModal";
import { TablePagination } from "@/components/common/TablePagination";
import { toast } from "sonner";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCompany } from "@/modules/multi-company/contexts/CompanyContext";


const getStoredUser = () => {
  try {
    return JSON.parse(sessionStorage.getItem("user") || "null");
  } catch {
    return null;
  }
};

export default function Dashboard() {
  const { user } = useAuth();
  const { role, roleName, userName, userId, userBranch, userDepartment, scopeType, hasPermission, loading: roleLoading } = useRole();
  const { activeCompany } = useCompany();
  const normRole = (role || "").toLowerCase().trim();
  const rawScope = (scopeType || user?.scope_type || "").toLowerCase().trim();
  const normScope = rawScope === "current company only"
    ? (normRole === "employee" ? "own data only" : (normRole === "branch_leader" || normRole === "branch_officer") ? "branch data only" : ["hr_admin", "managing_director", "operation_manager", "head_of_department", "assure_leader", "finance_manager"].includes(normRole) ? "company staff data" : "own data only")
    : rawScope;
  const hasTeamScope = 
    normRole !== "employee" &&
    !normScope.includes("own") && (
      normScope.includes("branch") || 
      normScope.includes("department") ||
      normScope.includes("company staff") || 
      normScope.includes("group") || 
      normScope.includes("parent") || 
      ["hr_admin", "branch_leader", "head_of_department", "managing_director", "operation_manager", "finance_manager", "assure_leader"].includes(normRole)
    );

  const isEmployee = !hasTeamScope;
  const isElevatedRole = hasTeamScope;
  const storedUser = getStoredUser();
  const navigate = useNavigate();
  const isMobile = useIsMobile();

  const dashboardUserId = user?.user_id || userId || user?.id || storedUser?.user_id;

  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const dashboardCacheKey = `dashboard_cache_${dashboardUserId || "anon"}_${activeCompany?.id || 1}_${selectedDate.toLocaleDateString("en-CA")}`;

  const readDashboardCache = useCallback((key: string) => {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch {}
    return null;
  }, []);

  const initialCache = useMemo(() => readDashboardCache(dashboardCacheKey), []);
  const hasLoadedStatsRef = useRef(Boolean(initialCache?.stats));

  const [loading, setLoading] = useState(!Boolean(initialCache?.stats));
  const [loadingActivities, setLoadingActivities] = useState(!Boolean(initialCache?.activityFeed || initialCache?.activities));
  const [loadingWhoOut, setLoadingWhoOut] = useState(!Boolean(initialCache?.whoOutToday));
  const [loadingOutstations, setLoadingOutstations] = useState(!Boolean(initialCache?.activeOutstations));
  const [loadingTempStaff, setLoadingTempStaff] = useState(!Boolean(initialCache?.temporaryStaff));
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("presenceSidebarCollapsed") === "true";
    }
    return false;
  });

  const [temporaryStaff, setTemporaryStaff] = useState<any[]>(() => initialCache?.temporaryStaff || []);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [myLeaveRequests, setMyLeaveRequests] = useState<any[]>([]);
  const [dismissedLeaveBanners, setDismissedLeaveBanners] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`dismissed_leave_banners_${dashboardUserId || "anon"}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`dismissed_leave_banners_${dashboardUserId || "anon"}`);
      setDismissedLeaveBanners(raw ? JSON.parse(raw) : []);
    } catch {
      setDismissedLeaveBanners([]);
    }
  }, [dashboardUserId]);

  const dismissLeaveBanner = useCallback(
    (dismissKey: string) => {
      setDismissedLeaveBanners((prev) => {
        if (prev.includes(dismissKey)) return prev;
        const next = [...prev, dismissKey];
        try {
          localStorage.setItem(`dismissed_leave_banners_${dashboardUserId || "anon"}`, JSON.stringify(next));
        } catch {}
        return next;
      });
    },
    [dashboardUserId]
  );

  const fetchMyLeaveBanners = useCallback(async () => {
    if (!dashboardUserId) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/leave-requests?userId=${encodeURIComponent(dashboardUserId)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.leaveRequests)) {
        setMyLeaveRequests(data.leaveRequests);
      }
    } catch {
      // Non-blocking banner fetch
    }
  }, [dashboardUserId]);

  useEffect(() => {
    void fetchMyLeaveBanners();
  }, [fetchMyLeaveBanners, activeCompany?.id]);

  const leaveBannerItems = useMemo(() => {
    if (!Array.isArray(myLeaveRequests) || myLeaveRequests.length === 0) return [];

    const parseDateSafe = (raw: any): Date | null => {
      if (!raw) return null;
      const str = String(raw).trim();
      const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (isoMatch) {
        const d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
        return isNaN(d.getTime()) ? null : d;
      }
      const d = new Date(str);
      return isNaN(d.getTime()) ? null : d;
    };

    const formatLeaveDateRange = (startRaw: any, endRaw: any): string => {
      const startDate = parseDateSafe(startRaw);
      if (!startDate) return String(startRaw || "");
      const startText = format(startDate, "do MMMM yyyy");
      const endDate = parseDateSafe(endRaw);
      if (endDate && endDate.toDateString() !== startDate.toDateString()) {
        return `${startText} – ${format(endDate, "do MMMM yyyy")}`;
      }
      return startText;
    };

    const nowMs = Date.now();
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayTime = todayStart.getTime();

    const isDateWithinToday = (lr: any): boolean => {
      const startDate = parseDateSafe(lr?.start_date || lr?.tarikhMula);
      if (!startDate) return false;
      startDate.setHours(0, 0, 0, 0);
      const endDate = parseDateSafe(lr?.end_date || lr?.tarikhTamat) || startDate;
      endDate.setHours(0, 0, 0, 0);
      return todayTime >= startDate.getTime() && todayTime <= endDate.getTime();
    };

    return myLeaveRequests
      .filter((lr: any) => {
        const status = String(lr?.status || "").trim().toLowerCase();
        // Explicitly hide rejected / cancelled leaves
        if (status.includes("reject") || status.includes("cancel")) return false;
        const isApproved = status === "approved";
        const isPending = status.includes("pending");
        if (!isApproved && !isPending) return false;
        if (isPending) return true;

        // Show Approved banner if today is within the leave period, upcoming, or recently approved (14 days)
        if (isDateWithinToday(lr)) return true;
        const startDate = parseDateSafe(lr?.start_date || lr?.tarikhMula);
        const endDate = parseDateSafe(lr?.end_date || lr?.tarikhTamat) || startDate;
        const isUpcomingOrToday = Boolean(endDate && endDate.getTime() >= todayTime);
        const updatedRef = lr?.updated_at || lr?.approved_at || lr?.created_at || lr?.applied_date;
        const updatedMs = updatedRef ? new Date(updatedRef).getTime() : NaN;
        const isRecentlyUpdated = !isNaN(updatedMs) && nowMs - updatedMs <= fourteenDaysMs;
        return isUpcomingOrToday || isRecentlyUpdated;
      })
      .sort((a: any, b: any) => {
        // Prioritize active "Approved & Today" leave banners first
        const aIsTodayApproved = String(a?.status || "").trim().toLowerCase() === "approved" && isDateWithinToday(a) ? 1 : 0;
        const bIsTodayApproved = String(b?.status || "").trim().toLowerCase() === "approved" && isDateWithinToday(b) ? 1 : 0;
        if (bIsTodayApproved !== aIsTodayApproved) return bIsTodayApproved - aIsTodayApproved;

        const timeA = new Date(a?.updated_at || a?.created_at || a?.start_date || 0).getTime() || 0;
        const timeB = new Date(b?.updated_at || b?.created_at || b?.start_date || 0).getTime() || 0;
        if (timeB !== timeA) return timeB - timeA;
        return Number(b?.leave_id || b?.id || 0) - Number(a?.leave_id || a?.id || 0);
      })
      .map((lr: any) => {
        const status = String(lr?.status || "").trim().toLowerCase();
        const isApproved = status === "approved";
        const isLeaveToday = isApproved && isDateWithinToday(lr);
        const kind: "today_approved" | "approved" | "pending" = isLeaveToday
          ? "today_approved"
          : isApproved
          ? "approved"
          : "pending";
        const leaveId = String(lr?.leave_id ?? lr?.id ?? `${lr?.start_date || ""}_${lr?.leave_type || ""}`);
        const dismissKey = `${leaveId}_${kind}`;
        const dateLabel = formatLeaveDateRange(lr?.start_date || lr?.tarikhMula, lr?.end_date || lr?.tarikhTamat);
        return { dismissKey, kind, dateLabel };
      })
      .filter((item) => Boolean(item.dateLabel) && !dismissedLeaveBanners.includes(item.dismissKey))
      .slice(0, 2);
  }, [myLeaveRequests, dismissedLeaveBanners]);

  useEffect(() => {
    const handleSidebarChange = () => {
      setSidebarCollapsed(localStorage.getItem("presenceSidebarCollapsed") === "true");
    };
    window.addEventListener("presenceSidebarCollapsedChanged", handleSidebarChange);
    return () => {
      window.removeEventListener("presenceSidebarCollapsedChanged", handleSidebarChange);
    };
  }, []);

  const [stats, setStats] = useState(() => ({
    leaveBalance: 14,
    pendingLeaves: 0,
    pendingApprovals: 0,
    todayStatus: "Absent",
    clockInTime: "--:--",
    clockOutTime: "--:--",
    todayStatusTime: "--:--",
    attendanceRate: 0,
    totalEmployees: 0,
    presentToday: 0,
    onLeave: 0,
    lateArrivals: 0,
    absentToday: 0,
    outstationToday: 0,
    upcomingOutstation: 0,
    activeCompanyLeave: null as any,
    companyLeave: null as any,
    restDayToday: 0,
    hasRecords: true,
    ...(initialCache?.stats || {}),
  }));

  const [activities, setActivities] = useState<any[]>(() => initialCache?.activities || []);
  const [activityFeed, setActivityFeed] = useState<{ my: any[]; team: any[]; system: any[] }>(
    () => initialCache?.activityFeed || { my: [], team: [], system: [] }
  );
  const [activeTab, setActiveTab] = useState<"my" | "team" | "system" | "all">(() => {
    return ["hr_admin", "branch_leader", "managing_director", "operation_manager", "head_of_department", "assure_leader"].includes(role)
      ? "team"
      : "my";
  });
  const [activityPage, setActivityPage] = useState(1);
  const [activityPageSize, setActivityPageSize] = useState(10);

  useEffect(() => {
    if (["hr_admin", "branch_leader", "managing_director", "operation_manager", "head_of_department", "assure_leader"].includes(role)) {
      setActiveTab("team");
    } else {
      setActiveTab("my");
    }
  }, [role]);

  const [activityFilter, setActivityFilter] = useState<"all" | "attendance" | "leave" | "approval" | "system" | "outstation">("all");
  const [whoOutToday, setWhoOutToday] = useState<any[]>(() => initialCache?.whoOutToday || []);
  const [upcomingOutstations, setUpcomingOutstations] = useState<any[]>(() => initialCache?.upcomingOutstations || []);
  const [activeOutstations, setActiveOutstations] = useState<any[]>(() => initialCache?.activeOutstations || []);

  const saveDashboardCachePatch = useCallback(
    (patch: Record<string, any>) => {
      try {
        const existing = readDashboardCache(dashboardCacheKey) || {};
        sessionStorage.setItem(dashboardCacheKey, JSON.stringify({ ...existing, ...patch }));
      } catch {}
    },
    [dashboardCacheKey, readDashboardCache]
  );

  const [selectedLeaveRequest, setSelectedLeaveRequest] = useState<any>(null);
  const [isFetchingLeave, setIsFetchingLeave] = useState(false);

  const rawName = userName || user?.full_name || "User";
  
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return "Good Morning";
    if (hour >= 12 && hour < 17) return "Good Afternoon";
    if (hour >= 17 && hour < 21) return "Good Evening";
    return "Good Night";
  };

  const applyAttendanceUpdate = useCallback(
    (update: any) => {
      if (!update || String(update.userId) !== String(dashboardUserId)) return;

      setStats((current) => ({
        ...current,
        todayStatus: update.todayStatus,
        clockInTime: update.activityStatus === "Clocked In" ? update.time : current.clockInTime,
        clockOutTime: update.activityStatus === "Clocked Out" ? update.time : current.clockOutTime,
        todayStatusTime: update.time,
        attendanceRate: Math.max(current.attendanceRate, current.attendanceRate > 0 ? current.attendanceRate : 1),
      }));

      setActivities((current) => [
        {
          name: update.name || rawName,
          action: "Attendance",
          status: update.activityStatus,
          time: update.time,
        },
        ...current,
      ].slice(0, 5));

      setLastUpdated("Updated a few seconds ago");
    },
    [dashboardUserId, rawName]
  );

  const fetchDashboardData = useCallback(
    async (silent = false) => {
      if (!dashboardUserId) {
        const timer = setTimeout(() => setLoading(false), 2000);
        return () => clearTimeout(timer);
      }

      if (!silent) {
        setLoading(true);
        setLoadingActivities(true);
        setIsRefreshing(true);
      }

      try {
        const dateStr = selectedDate.toLocaleDateString("en-CA");
        const effectiveDashboardScope = scopeType || user?.scope_type || (isEmployee ? "Own Data Only" : "");
        const url = `${API_BASE_URL}/api/dashboard-stats?userId=${dashboardUserId}&role=${encodeURIComponent(role || "")}&roleName=${encodeURIComponent(roleName || "")}&branch=${encodeURIComponent(userBranch || "")}&department=${encodeURIComponent(userDepartment || "")}&date=${dateStr}&company_id=${activeCompany?.id || 1}&scope_type=${encodeURIComponent(effectiveDashboardScope)}`;

        let response: Response;
        try {
          response = await fetch(url);
        } catch (fetchErr: any) {
          // If server was restarting or waking up from sleep, auto-retry once after 1.5s
          await new Promise((res) => setTimeout(res, 1500));
          response = await fetch(url);
        }

        if (!response.ok) {
          const errData = await response.json().catch(() => null);
          throw new Error(errData?.error || `Server responded with status ${response.status}`);
        }

        const data = await response.json();

        if (data.success) {
          setSyncError(null);
          const latestUpdate = sessionStorage.getItem("latestAttendanceUpdate");
          let localUpdate = null;

          if (latestUpdate) {
            try {
              localUpdate = JSON.parse(latestUpdate);
            } catch {
              sessionStorage.removeItem("latestAttendanceUpdate");
            }
          }

          const serverHasNoAttendance =
            data.stats?.todayStatus === "Absent" &&
            (!data.recentActivities || data.recentActivities.length === 0);

          if (
            serverHasNoAttendance &&
            localUpdate &&
            String(localUpdate.userId) === String(dashboardUserId) &&
            (!activeCompany?.id || activeCompany.id === 1)
          ) {
            setStats((current) => ({ ...current, ...(data.stats || {}) }));
            setActivities(data.recentActivities || []);
            applyAttendanceUpdate(localUpdate);
            hasLoadedStatsRef.current = true;
            setLoading(false);
            if (data.activityFeed) {
              setActivityFeed(data.activityFeed);
              setLoadingActivities(false);
              saveDashboardCachePatch({
                stats: data.stats || {},
                activities: data.recentActivities || [],
                activityFeed: data.activityFeed,
              });
              if (data.activityFeed.my && data.activityFeed.my.length > 0) {
                const baseFeed = data.activityFeed;
                void fetch(`${API_BASE_URL}/api/leave-requests?userId=${encodeURIComponent(dashboardUserId!)}`)
                  .then((r) => r.json())
                  .then((leavesData) => {
                    if (leavesData.success && leavesData.leaveRequests) {
                      const approvedLeaves = leavesData.leaveRequests.filter((lr: any) => lr.status === "Approved");
                      if (approvedLeaves.length === 0) return;
                      const enrichedMy = baseFeed.my.map((item: any) => {
                        if (item.type === "attendance" && item.sort_time) {
                          const itemDate = new Date(item.sort_time);
                          itemDate.setHours(0, 0, 0, 0);
                          const itemTime = itemDate.getTime();
                          const hasLeave = approvedLeaves.some((lr: any) => {
                            const sd = new Date(lr.tarikhMula || lr.start_date);
                            sd.setHours(0, 0, 0, 0);
                            const ed = new Date(lr.tarikhTamat || lr.end_date);
                            ed.setHours(0, 0, 0, 0);
                            return itemTime >= sd.getTime() && itemTime <= ed.getTime();
                          });
                          if (hasLeave) return { ...item, badge: "ON LEAVE" };
                        }
                        return item;
                      });
                      const enrichedFeed = { ...baseFeed, my: enrichedMy };
                      setActivityFeed(enrichedFeed);
                      saveDashboardCachePatch({ activityFeed: enrichedFeed });
                    }
                  })
                  .catch((e) => console.error("Failed to fetch leaves for activityFeed", e));
              }
            }
          } else {
            setStats((current) => ({ ...current, ...(data.stats || {}) }));
            setActivities(data.recentActivities || []);
            hasLoadedStatsRef.current = true;
            setLoading(false);
            if (data.activityFeed) {
              setActivityFeed(data.activityFeed);
              setLoadingActivities(false);
              saveDashboardCachePatch({
                stats: data.stats || {},
                activities: data.recentActivities || [],
                activityFeed: data.activityFeed,
              });
              if (data.activityFeed.my && data.activityFeed.my.length > 0) {
                const baseFeed = data.activityFeed;
                void fetch(`${API_BASE_URL}/api/leave-requests?userId=${encodeURIComponent(dashboardUserId!)}`)
                  .then((r) => r.json())
                  .then((leavesData) => {
                    if (leavesData.success && leavesData.leaveRequests) {
                      const approvedLeaves = leavesData.leaveRequests.filter((lr: any) => lr.status === "Approved");
                      if (approvedLeaves.length === 0) return;
                      const enrichedMy = baseFeed.my.map((item: any) => {
                        if (item.type === "attendance" && item.sort_time) {
                          const itemDate = new Date(item.sort_time);
                          itemDate.setHours(0, 0, 0, 0);
                          const itemTime = itemDate.getTime();
                          const hasLeave = approvedLeaves.some((lr: any) => {
                            const sd = new Date(lr.tarikhMula || lr.start_date);
                            sd.setHours(0, 0, 0, 0);
                            const ed = new Date(lr.tarikhTamat || lr.end_date);
                            ed.setHours(0, 0, 0, 0);
                            return itemTime >= sd.getTime() && itemTime <= ed.getTime();
                          });
                          if (hasLeave) return { ...item, badge: "ON LEAVE" };
                        }
                        return item;
                      });
                      const enrichedFeed = { ...baseFeed, my: enrichedMy };
                      setActivityFeed(enrichedFeed);
                      saveDashboardCachePatch({ activityFeed: enrichedFeed });
                    }
                  })
                  .catch((e) => console.error("Failed to fetch leaves for activityFeed", e));
              }
            } else {
              saveDashboardCachePatch({
                stats: data.stats || {},
                activities: data.recentActivities || [],
              });
            }
            setLastUpdated("Updated a few seconds ago");
          }
        } else {
          throw new Error(data.error || "Failed to load dashboard data");
        }
      } catch (error: any) {
        console.error("Dashboard Sync Error:", error);
        const isNetworkErr = error?.message?.includes("Failed to fetch") || error?.name === "TypeError";
        setSyncError(
          isNetworkErr
            ? "Server is currently reconnecting... Auto-syncing live data"
            : (error?.message || "Failed to load dashboard statistics from server.")
        );
        if (!silent && !isNetworkErr) {
          toast.error("Dashboard Sync Error: " + (error?.message || "Failed to load stats"));
        }
        if (isNetworkErr) {
          setTimeout(() => {
            fetchDashboardData(true);
          }, 4000);
        }
      } finally {
        setLoading(false);
        setLoadingActivities(false);
        setIsRefreshing(false);
      }
    },
    [applyAttendanceUpdate, dashboardUserId, role, roleName, scopeType, userBranch, userDepartment, selectedDate, activeCompany?.id]
  );

  const fetchWhoOutToday = useCallback(async (silent = false) => {
    if (!silent) setLoadingWhoOut(true);
    try {
      const dateStr = selectedDate.toLocaleDateString("en-CA");
      const params = new URLSearchParams({
        role,
        branch: userBranch || "",
        department: userDepartment || "",
        date: dateStr,
      });
      const response = await fetch(`${API_BASE_URL}/api/who-out-today?${params}`);
      const data = await response.json();
      if (data.success) {
        const list = data.employees || [];
        setWhoOutToday(list);
        saveDashboardCachePatch({ whoOutToday: list });
      }
    } catch (err) {
      console.error("Who Out Today Error:", err);
    } finally {
      setLoadingWhoOut(false);
    }
  }, [role, userBranch, userDepartment, selectedDate]);

  const handleLeaveClick = async (leaveId: number, leaveType: string) => {
    if (leaveType === "Outstation") {
      navigate(`/outstation/assignment`);
      return;
    }
    
    setIsFetchingLeave(true);
    try {
      const isAllAccess = ["hr_admin", "hr", "admin", "managing_director", "md", "operation_manager", "finance_manager", "assure_leader", "superadmin"].includes(
        String(role || "").toLowerCase().trim().replace(/\s+/g, "_")
      );
      const params = new URLSearchParams({
        role,
        branch: isAllAccess ? "" : (userBranch || ""),
        department: isAllAccess ? "" : (userDepartment || ""),
      });
      const response = await fetch(`${API_BASE_URL}/api/leave-requests?${params}`);
      const data = await response.json();
      
      if (data.success) {
        const rawRequest = data.leaveRequests.find((r: any) => Number(r.leave_id) === Number(leaveId));
        if (rawRequest) {
          const formatDate = (val: string) => val ? val.slice(0, 10) : "";
          const formatted = {
            id: rawRequest.leave_id,
            userId: rawRequest.user_id,
            employee: rawRequest.full_name || rawRequest.user_id,
            branch: rawRequest.branch || "HQ",
            branchName: rawRequest.branch_name || "",
            companyName: rawRequest.company_name || "",
            companyType: rawRequest.company_type || "",
            type: rawRequest.leave_type,
            from: formatDate(rawRequest.start_date),
            to: formatDate(rawRequest.end_date),
            days: Number(rawRequest.days || 0),
            leaveSession: rawRequest.leave_session,
            startSession: rawRequest.start_session,
            endSession: rawRequest.end_session,
            phone: rawRequest.phone || "-",
            balance: rawRequest.balance !== undefined && rawRequest.balance !== null ? Number(rawRequest.balance) : (rawRequest.annual_leave_balance !== undefined ? Number(rawRequest.annual_leave_balance) : undefined),
            annual_leave_balance: rawRequest.annual_leave_balance,
            medical_leave_balance: rawRequest.medical_leave_balance,
            replacement_leave_balance: rawRequest.replacement_leave_balance,
            reason: rawRequest.reason || "-",
            status: rawRequest.status || "Pending HOD",
            warisNama: rawRequest.waris_nama || "N/A",
            warisPhone: rawRequest.waris_phone || "N/A",
            warisAlamat: rawRequest.waris_alamat || "N/A",
            warisHubungan: rawRequest.waris_hubungan || "N/A",
            approverRole: rawRequest.approver_role,
            cutiGantiTarikh: rawRequest.cuti_ganti_tarikh ? formatDate(rawRequest.cuti_ganti_tarikh) : undefined,
            cutiGantiHari: rawRequest.cuti_ganti_hari,
            cutiGantiJam: rawRequest.cuti_ganti_jam,
            cutiTanpaGajiPhone: rawRequest.cuti_tanpa_gaji_phone,
            cutiTanpaGajiSignature: rawRequest.cuti_tanpa_gaji_signature,
            mcFileUrl: rawRequest.mc_file_url,
            approvalHistory: rawRequest.approval_history || [],
            replacementValidations: rawRequest.replacement_validations || [],
            halfDayTracking: rawRequest.half_day_tracking || [],
          };
          setSelectedLeaveRequest(formatted);
        } else {
          toast.error("Leave request not found or you don't have access.");
        }
      }
    } catch (err) {
      console.error("Error fetching leave details:", err);
      toast.error("Failed to fetch leave details.");
    } finally {
      setIsFetchingLeave(false);
    }
  };

  const fetchUpcomingOutstations = useCallback(async (silent = false) => {
    if (!dashboardUserId) {
      const timer = setTimeout(() => setLoadingOutstations(false), 2000);
      return () => clearTimeout(timer);
    }
    if (!silent) setLoadingOutstations(true);
    try {
      const outstationRole = ["hr_admin", "managing_director", "operation_manager", "head_of_department", "branch_leader", "assure_leader"].includes(role || "") ? role : "employee";
      const params = new URLSearchParams({
        role: outstationRole || "employee",
        user_id: dashboardUserId.toString(),
        branch: userBranch || "",
        department: userDepartment || "",
      });
      const res = await fetch(`${API_BASE_URL}/api/outstation?${params}`);
      const data = await res.json();
      if (data.success && data.assignments) {
        const selTime = new Date(selectedDate);
        selTime.setHours(0, 0, 0, 0);

        const computed = data.assignments.map((a: any) => {
          if (a.status === 'Cancelled') return { ...a, computedStatus: 'Cancelled' };
          if (a.status === 'Completed') return { ...a, computedStatus: 'Completed' };
          const start = new Date(a.start_date);
          start.setHours(0, 0, 0, 0);
          const end = new Date(a.end_date);
          end.setHours(0, 0, 0, 0);

          let computedStatus = 'Active';
          if (selTime < start) computedStatus = 'Upcoming';
          else if (selTime > end) computedStatus = 'Completed';
          return { ...a, computedStatus };
        });

        const upcoming = computed.filter((a: any) => a.computedStatus === "Upcoming");
        setUpcomingOutstations(upcoming);
        const active = computed.filter((a: any) => a.computedStatus === "Active");
        setActiveOutstations(active);
        saveDashboardCachePatch({ upcomingOutstations: upcoming, activeOutstations: active });
      }
    } catch (err) {
      console.error("Fetch Upcoming Outstations Error:", err);
    } finally {
      setLoadingOutstations(false);
    }
  }, [dashboardUserId, role, userBranch, userDepartment, selectedDate]);

  const fetchTemporaryStaff = useCallback(async (silent = false) => {
    if (!silent) setLoadingTempStaff(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/work-assignments-all`);
      const data = await res.json();
      if (data.success) {
        setTemporaryStaff(data.assignments);
        saveDashboardCachePatch({ temporaryStaff: data.assignments });
      }
    } catch (e) {
      console.error("Failed to fetch temporary staff", e);
    } finally {
      setLoadingTempStaff(false);
    }
  }, []);

  // Fetch data whenever selectedDate changes
  useEffect(() => {
    const handleCompSwitched = () => {
      fetchDashboardData(false);
      fetchUpcomingOutstations(false);
      if (["hr_admin", "branch_leader", "managing_director", "operation_manager", "head_of_department", "assure_leader"].includes(role)) {
        fetchWhoOutToday(false);
        fetchTemporaryStaff(false);
      }
    };
    window.addEventListener('rayhar_company_switched', handleCompSwitched);
    return () => window.removeEventListener('rayhar_company_switched', handleCompSwitched);
  }, [fetchDashboardData, fetchUpcomingOutstations, fetchWhoOutToday, fetchTemporaryStaff, role]);

  useEffect(() => {
    const cached = readDashboardCache(dashboardCacheKey);
    const hasCached = Boolean(cached?.stats) || hasLoadedStatsRef.current;
    fetchDashboardData(hasCached);
    fetchUpcomingOutstations(Boolean(cached?.activeOutstations) || hasLoadedStatsRef.current);
    if (["hr_admin", "branch_leader", "managing_director", "operation_manager", "head_of_department", "assure_leader"].includes(role)) {
      fetchWhoOutToday(Boolean(cached?.whoOutToday) || hasLoadedStatsRef.current);
      fetchTemporaryStaff(Boolean(cached?.temporaryStaff) || hasLoadedStatsRef.current);
    }
  }, [selectedDate, fetchDashboardData, fetchUpcomingOutstations, fetchWhoOutToday, fetchTemporaryStaff, role, activeCompany?.id, dashboardCacheKey, readDashboardCache]);

  // Initial local storage update + event listeners for real-time focus / custom updates
  useEffect(() => {
    const latestUpdate = sessionStorage.getItem("latestAttendanceUpdate");
    if (latestUpdate && (!activeCompany?.id || activeCompany.id === 1)) {
      try {
        applyAttendanceUpdate(JSON.parse(latestUpdate));
      } catch {
        sessionStorage.removeItem("latestAttendanceUpdate");
      }
    }

    const handleUpdate = (event: Event) => {
      const attendanceEvent = event as CustomEvent;
      if (attendanceEvent.detail) {
        applyAttendanceUpdate(attendanceEvent.detail);
      }
      fetchDashboardData(true);
    };

    window.addEventListener("focus", handleUpdate);
    // Listen for the custom event from Attendance.tsx
    window.addEventListener("attendanceUpdated", handleUpdate);

    return () => {
      window.removeEventListener("focus", handleUpdate);
      window.removeEventListener("attendanceUpdated", handleUpdate);
    };
  }, [applyAttendanceUpdate, fetchDashboardData]);

  // Auto refresh via SSE and 60-second fallback
  useEffect(() => {
    if (!dashboardUserId) return;

    // Fallback polling every 60 seconds
    const interval = setInterval(() => {
      fetchDashboardData(true);
    }, 60000);

    // Shared real-time SSE updates
    const unsubscribeSse = subscribePresenceStream((data) => {
      if (
        data &&
        typeof data === "object" &&
        (data.type === 'presence-update' || 
          data.type === 'leave-status' || 
          data.type === 'leave-request' || 
          data.type === 'leave-balance' ||
          data.type === 'refresh')
      ) {
        // If the event is from another branch, ignore if role is restricted
        if (role === "branch_leader" || role === "branch_officer" || !["hr_admin", "managing_director", "operation_manager", "assure_leader"].includes(role)) {
          if (data.branch && data.branch !== userBranch) return;
        }

        fetchDashboardData(true);
        void fetchMyLeaveBanners();
        if (["hr_admin", "branch_leader", "managing_director", "operation_manager", "head_of_department", "assure_leader"].includes(role)) {
          fetchWhoOutToday(true);
        }
      }
    });

    return () => {
      clearInterval(interval);
      unsubscribeSse();
    };
  }, [dashboardUserId, fetchDashboardData, fetchMyLeaveBanners, fetchWhoOutToday, role, userBranch]);

  // Refresh dashboard if Attendance.tsx updates sessionStorage (cross-tab sync)
  useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (event.key === "dashboardRefresh") {
        fetchDashboardData(true);
      }

      if (event.key === "latestAttendanceUpdate" && event.newValue) {
        try {
          applyAttendanceUpdate(JSON.parse(event.newValue));
        } catch {
          sessionStorage.removeItem("latestAttendanceUpdate");
        }
      }

      // Listen for leave balance updates from LeaveEntitlementManagement
      if (event.key === "rayhar_employee_leave_balances") {
        fetchDashboardData(true);
      }
    };

    window.addEventListener("storage", handleStorageChange);

    return () => window.removeEventListener("storage", handleStorageChange);
  }, [applyAttendanceUpdate, fetchDashboardData, dashboardUserId]);

  // ─ Sync with BroadcastChannel ─
  useEffect(() => {
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel("rayhar_leave_refresh");
      bc.onmessage = (event) => {
        if (event.data === "refresh") {
          fetchDashboardData(true);
          void fetchMyLeaveBanners();
        }
      };
    } catch (e) {
      // BroadcastChannel might not be supported
    }

    return () => {
      if (bc) bc.close();
    };
  }, [fetchDashboardData, fetchMyLeaveBanners]);

  const groupedUpcomingOutstations: any[] = [];
  upcomingOutstations.forEach(a => {
    const title = a.project || a.purpose || a.meeting_title || a.destination;
    const key = `${a.destination}_${title}_${a.start_date}`;
    let g = groupedUpcomingOutstations.find((x:any) => x.key === key);
    if (!g) {
      g = {
        key,
        title,
        destination: a.destination,
        start_date: a.start_date,
        end_date: a.end_date,
        employees: []
      };
      groupedUpcomingOutstations.push(g);
    }
    if (a.full_name && !g.employees.find((e:any)=>e.name===a.full_name)) {
      const initials = a.full_name.split(' ').map((n:string)=>n[0]).join('').substring(0,2).toUpperCase();
      g.employees.push({ name: a.full_name, initials });
    }
  });

  const groupedActiveOutstations: any[] = [];
  activeOutstations.forEach(a => {
    const title = a.project || a.purpose || a.meeting_title || a.destination;
    const key = `${a.destination}_${title}_${a.start_date}`;
    let g = groupedActiveOutstations.find((x:any) => x.key === key);
    if (!g) {
      g = {
        key,
        title,
        destination: a.destination,
        start_date: a.start_date,
        end_date: a.end_date,
        employees: []
      };
      groupedActiveOutstations.push(g);
    }
    if (a.full_name && !g.employees.find((e:any)=>e.name===a.full_name)) {
      const initials = a.full_name.split(' ').map((n:string)=>n[0]).join('').substring(0,2).toUpperCase();
      g.employees.push({ name: a.full_name, initials });
    }
  });

  const safeTodayStatus = stats.todayStatus || "Absent";
  const isPresent = safeTodayStatus.includes("Present");
  const isClockedOut = safeTodayStatus.includes("Clocked Out");
  const isOnLeave = safeTodayStatus === "On Leave";
  const isCompanyLeave = safeTodayStatus === "Company Leave";
  const isCompanyLeaveActiveOnDate = Boolean(
    stats.activeCompanyLeave &&
    stats.activeCompanyLeave.start_date &&
    (() => {
      const curDateStr = format(selectedDate, "yyyy-MM-dd");
      const parseDateStr = (d: any) => {
        if (!d) return "";
        const dt = new Date(d);
        return !isNaN(dt.getTime()) ? format(dt, "yyyy-MM-dd") : String(d).slice(0, 10);
      };
      const startStr = parseDateStr(stats.activeCompanyLeave.start_date);
      const endStr = stats.activeCompanyLeave.end_date ? parseDateStr(stats.activeCompanyLeave.end_date) : startStr;
      return curDateStr >= startStr && curDateStr <= endStr;
    })()
  );
  const canSeeSystem = ["hr_admin", "managing_director", "operation_manager", "head_of_department", "assure_leader"].includes(role);
  
  const displayStatus = safeTodayStatus
    .replace("Clocked In (Outstation)", "Outstation")
    .replace("Present (Outstation)", "Outstation")
    .replace(" (", "\n(");
    
  let todayStatusTextClass = "text-[28px] sm:text-3xl font-black tracking-tight leading-tight";
  if (displayStatus.includes("Outstation")) {
    todayStatusTextClass = "text-[24px] sm:text-[26px] font-black tracking-tight leading-tight";
  } else if (displayStatus.length > 10) {
    todayStatusTextClass = "text-[22px] sm:text-[24px] font-black tracking-tight leading-tight";
  }
  const todayStatusSubtitle = isPresent
    ? `Clock in: ${stats.todayStatusTime || stats.clockInTime || "--:--"}`
    : isClockedOut
      ? `Clock out: ${stats.todayStatusTime || stats.clockOutTime || "--:--"}`
      : isOnLeave
        ? "Enjoy your leave!"
        : isCompanyLeave
          ? "Company Leave Today"
          : `Clock in: ${stats.clockInTime || "--:--"}`;

  const isTodayDate = isToday(selectedDate);
  const showEmptyState = !loading && !isTodayDate && isElevatedRole && stats.hasRecords === false && !isCompanyLeave && (stats.companyLeave || 0) === 0 && (stats.onLeave || 0) === 0 && (stats.outstationToday || 0) === 0;

  const filteredWhoOutToday = useMemo(() => {
    const selectedDateStr = selectedDate.toLocaleDateString("en-CA");
    return whoOutToday.filter((emp) => {
      const isReplacement = emp.leave_type?.toLowerCase().includes("replacement") || emp.leave_type?.toLowerCase().includes("ganti");
      if (isReplacement) {
        if (emp.reason) {
          const match = emp.reason.match(/\[CUTI_GANTI_DATA:([\s\S]*?)\]\]/);
          if (match) {
            try {
              const rawJson = emp.reason.substring(emp.reason.indexOf('[CUTI_GANTI_DATA:') + 17, emp.reason.lastIndexOf(']]') + 1);
              const rows = JSON.parse(rawJson);
              if (Array.isArray(rows) && rows.length > 0) {
                const dates = rows.map((r: any) => String(r.tarikhCuti || r.tarikh || r.cutiDate || r.date || "").slice(0, 10)).filter(Boolean);
                if (dates.length > 0) {
                  return dates.includes(selectedDateStr);
                }
              }
            } catch (e) {}
          }
        }
        if (emp.cuti_ganti_tarikh) {
          const fallbackDate = String(emp.cuti_ganti_tarikh).slice(0, 10);
          return fallbackDate === selectedDateStr;
        }
      }
      return true;
    });
  }, [whoOutToday, selectedDate]);

  return (
    <div className="space-y-3">
      {/* Header - responsive */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          {(loading || roleLoading) && !user?.full_name && !userName ? (
            <div className="space-y-2 py-0.5">
              <Skeleton className="h-8 sm:h-9 w-64 sm:w-80 rounded-lg" />
              <Skeleton className="h-4 w-36 sm:w-44 rounded" />
            </div>
          ) : (
            <>
              <h1 className="text-responsive-2xl font-black tracking-tight text-foreground truncate flex items-center gap-2" style={{ fontFamily: "'Outfit', sans-serif" }}>
                {`${getGreeting()}, ${rawName}!`}
              </h1>
              <p className="text-foreground font-semibold mt-1 flex items-center gap-2 text-responsive-sm" style={{ fontFamily: "'Outfit', sans-serif" }}>
                {selectedDate.toLocaleDateString("en-US", {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}
                {isRefreshing && (
                  <Loader2 className="w-3 h-3 animate-spin text-primary" />
                )}
              </p>
            </>
          )}
        </div>

        {/* Date Filter Datepicker */}
        <div className="flex items-center gap-2 shrink-0">
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className={cn(
                  "h-10 px-3.5 text-xs font-bold rounded-xl border-slate-200 dark:border-slate-800 bg-card shadow-sm hover:bg-slate-50 dark:hover:bg-slate-900/50 flex items-center gap-2",
                  !isToday(selectedDate) && "text-[#a01497] border-[#a01497]/30 bg-purple-50/50 dark:bg-purple-950/20"
                )}
              >
                <CalendarDays className="h-4 w-4 text-[#a01497]" />
                <span>
                  {isToday(selectedDate) ? "Today" : format(selectedDate, "dd MMM yyyy")}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="w-auto p-0 overflow-y-auto border-none shadow-xl z-[100]"
              align={isMobile ? "start" : "end"}
              collisionPadding={16}
              sideOffset={8}
            >
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={(date) => {
                  if (date) setSelectedDate(date);
                }}
                disabled={(date) => date > new Date()}
                initialFocus
              />
            </PopoverContent>
          </Popover>
          {!isToday(selectedDate) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedDate(new Date())}
              className="text-[10px] font-black uppercase tracking-wider text-foreground hover:text-foreground h-10 px-3.5 rounded-xl border border-dashed border-slate-200 dark:border-slate-800"
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {syncError && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-sm font-medium animate-in fade-in duration-300">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
            <span>{syncError.includes("Server is currently reconnecting") ? syncError : `Unable to sync live dashboard data: ${syncError}`}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchDashboardData()}
            className="h-8 px-3 text-xs font-bold border-amber-500/30 hover:bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0"
          >
            Retry
          </Button>
        </div>
      )}

      {leaveBannerItems.length > 0 && (
        <div className="space-y-2">
          {leaveBannerItems.map((banner) => (
            <div
              key={banner.dismissKey}
              className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border shadow-xs transition-all duration-200 animate-in fade-in slide-in-from-top-1 ${
                banner.kind === "today_approved"
                  ? "bg-emerald-50/95 dark:bg-emerald-950/40 border-emerald-200/90 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200"
                  : banner.kind === "approved"
                  ? "bg-sky-50/90 dark:bg-sky-950/35 border-sky-200/80 dark:border-sky-800/60 text-sky-700 dark:text-sky-300"
                  : "bg-amber-50/90 dark:bg-amber-950/35 border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300"
              }`}
            >
              <button
                type="button"
                onClick={() => navigate("/leave")}
                className="text-left text-xs sm:text-sm font-semibold tracking-tight hover:underline cursor-pointer flex-1 min-w-0 flex items-center gap-2"
              >
                {banner.kind === "today_approved" && (
                  <CalendarCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>
                  {banner.kind === "today_approved"
                    ? "Your leave is today! Your leave has been approved. Enjoy your day off, take some time to relax, and have a safe and enjoyable break."
                    : banner.kind === "approved"
                    ? `Your Leave Request on “${banner.dateLabel}” has been Approved!!!`
                    : `Your Leave Request on “${banner.dateLabel}” pending approval!!!`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => dismissLeaveBanner(banner.dismissKey)}
                aria-label="Dismiss leave status notification"
                className="shrink-0 p-1 rounded-lg opacity-65 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {showEmptyState ? (
        <Card className="border border-slate-100 dark:border-slate-800   p-12 flex flex-col items-center justify-center text-center gap-4 bg-card rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
          <div className="p-4 rounded-full bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
            <CalendarOff className="w-8 h-8 text-foreground animate-pulse" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">
              No Records Available
            </h3>
            <p className="text-xs text-foreground max-w-md">
              No attendance records are available for the selected date ({format(selectedDate, "dd MMMM yyyy")}).
            </p>
          </div>
        </Card>
      ) : (
        <>
          {/* Stat Cards - responsive grid */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3 ${isEmployee ? "lg:grid-cols-4" : "lg:grid-cols-4 xl:grid-cols-7"}`}>
        {isEmployee ? (
          <>
            {/* 1. Today's Status */}
            <Card 
              onClick={() => navigate("/attendance")}
              className={`rounded-2xl shadow-[0_6px_16px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_6px_16px_-2px_rgba(0,0,0,0.4)] group relative overflow-hidden flex flex-col justify-between cursor-pointer ${
                loading
                  ? "border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40"
                  : safeTodayStatus.includes("Present (On Time)") 
                  ? "border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30" 
                  : safeTodayStatus.includes("Present (Late)")
                  ? "border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30"
                  : isCompanyLeave 
                  ? "border border-purple-200 dark:border-purple-900/60 bg-purple-50/60 dark:bg-purple-950/30" 
                  : isOnLeave
                  ? "border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/30"
                  : displayStatus.includes("Outstation")
                  ? "border border-pink-200 dark:border-pink-900/60 bg-pink-50/60 dark:bg-pink-950/30"
                  : isClockedOut 
                  ? "border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40" 
                  : "border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30"
              }`}
            >
              <div className="absolute -right-3 -top-3 opacity-15 dark:opacity-25 transition-transform duration-500 ease-out group-hover:scale-115 group-hover:rotate-6 group-hover:-translate-y-1.5 pointer-events-none">
                <Clock className={`w-24 h-24 ${
                  loading ? "text-slate-500" :
                  safeTodayStatus.includes("Present (On Time)") ? "text-emerald-600" :
                  safeTodayStatus.includes("Present (Late)") ? "text-amber-600" :
                  isCompanyLeave ? "text-purple-600" :
                  isOnLeave ? "text-blue-600" :
                  displayStatus.includes("Outstation") ? "text-pink-600" :
                  isClockedOut ? "text-slate-600" : "text-rose-600"
                }`} />
              </div>
              <CardContent className="p-4 relative z-10 flex flex-col h-full justify-between">
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    {loading ? (
                      <Skeleton className="w-2.5 h-2.5 rounded-full" />
                    ) : (
                      <div className={`w-2.5 h-2.5 rounded-full shadow-xs ${
                        safeTodayStatus.includes("Present (On Time)") ? "bg-emerald-500" :
                        safeTodayStatus.includes("Present (Late)") ? "bg-amber-500" :
                        isCompanyLeave ? "bg-purple-500" :
                        isOnLeave ? "bg-blue-500" :
                        displayStatus.includes("Outstation") ? "bg-pink-500" :
                        isClockedOut ? "bg-slate-500" : "bg-rose-500"
                      }`}></div>
                    )}
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider whitespace-nowrap">Today's Status</span>
                  </div>
                  <div className="my-1 h-[36px] flex items-center">
                    {loading ? (
                      <Skeleton className="h-8 w-28 rounded-lg" />
                    ) : (
                      <span className={`text-2xl font-black leading-none ${todayStatusTextClass}`}>{displayStatus}</span>
                    )}
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800/60">
                  {loading ? (
                    <Skeleton className="h-3.5 w-32 rounded" />
                  ) : (
                    <p className="text-[10px] font-semibold text-slate-600 dark:text-foreground truncate">
                      {todayStatusSubtitle}
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* 2. Attendance */}
            <Card 
              onClick={() => {
                if (isEmployee) {
                  navigate("/attendance");
                } else if (role === "branch_leader" || role === "branch_officer" || role === "head_of_department") {
                  navigate("/team-attendance");
                } else {
                  navigate("/hr-analytics/attendance");
                }
              }}
              className="rounded-2xl border border-blue-200 dark:border-blue-900/60 shadow-[0_6px_16px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_6px_16px_-2px_rgba(0,0,0,0.4)] bg-blue-50/60 dark:bg-blue-950/30 group relative overflow-hidden flex flex-col justify-between cursor-pointer"
            >
              <div className="absolute -right-3 -top-3 opacity-15 dark:opacity-25 transition-transform duration-500 ease-out group-hover:scale-115 group-hover:rotate-6 group-hover:-translate-y-1.5 pointer-events-none">
                <TrendingUp className="w-24 h-24 text-blue-600" />
              </div>
              <CardContent className="p-4 relative z-10 flex flex-col h-full justify-between">
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-blue-500 shadow-xs"></div>
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider whitespace-nowrap">Attendance</span>
                  </div>
                  <div className="my-1 h-[36px] flex items-center">
                    {loading ? (
                      <Skeleton className="h-8 w-20 rounded-lg bg-blue-200/60 dark:bg-blue-900/40" />
                    ) : (
                      <span className="text-3xl font-black text-blue-700 dark:text-blue-300 leading-none">{stats.attendanceRate}%</span>
                    )}
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-blue-200/80 dark:border-blue-800/60">
                  {loading ? (
                    <Skeleton className="h-3.5 w-24 rounded bg-blue-200/50 dark:bg-blue-900/30" />
                  ) : (
                    <p className="text-[10px] font-semibold text-slate-600 dark:text-foreground">
                      Monthly Average
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* 3. Leave Balance */}
            <Card 
              onClick={() => {
                if (isEmployee) {
                  navigate("/leave");
                } else if (role === "branch_leader" || role === "branch_officer" || role === "head_of_department") {
                  navigate("/leave/team");
                } else {
                  navigate("/leave");
                }
              }}
              className="rounded-2xl border border-purple-200 dark:border-purple-900/60 shadow-[0_6px_16px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_6px_16px_-2px_rgba(0,0,0,0.4)] bg-purple-50/60 dark:bg-purple-950/30 group relative overflow-hidden flex flex-col justify-between cursor-pointer"
            >
              <div className="absolute -right-3 -top-3 opacity-15 dark:opacity-25 transition-transform duration-500 ease-out group-hover:scale-115 group-hover:rotate-6 group-hover:-translate-y-1.5 pointer-events-none">
                <CalendarCheck className="w-24 h-24 text-purple-600" />
              </div>
              <CardContent className="p-4 relative z-10 flex flex-col h-full justify-between">
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-purple-500 shadow-xs"></div>
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider whitespace-nowrap">Leave Balance</span>
                  </div>
                  <div className="my-1 h-[36px] flex items-center">
                    {loading ? (
                      <Skeleton className="h-8 w-24 rounded-lg bg-purple-200/60 dark:bg-purple-900/40" />
                    ) : (
                      <span className="text-3xl font-black text-purple-700 dark:text-purple-300 leading-none">{formatLeaveDays(stats.leaveBalance)} Days</span>
                    )}
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-purple-200/80 dark:border-purple-800/60 flex items-center justify-between">
                  {loading ? (
                    <>
                      <Skeleton className="h-3.5 w-20 rounded bg-purple-200/50 dark:bg-purple-900/30" />
                      <Skeleton className="h-3 w-14 rounded bg-purple-200/50 dark:bg-purple-900/30" />
                    </>
                  ) : (
                    <>
                      <p className="text-[10px] font-semibold text-slate-600 dark:text-foreground">
                        Annual Leave
                      </p>
                      {(stats as any)?.annualEntitlement !== undefined && (
                        <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400">
                          {formatLeaveDays((stats as any)?.annualLeavesUsed ?? 0)} / {formatLeaveDays((stats as any)?.annualEntitlement)} used
                        </span>
                      )}
                    </>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* 4. Pending */}
            <Card 
              onClick={() => {
                if (isEmployee) {
                  navigate("/leave");
                } else if (role === "branch_leader" || role === "branch_officer" || role === "head_of_department") {
                  navigate("/leave/team");
                } else {
                  navigate("/leave");
                }
              }}
              className="rounded-2xl border border-amber-200 dark:border-amber-900/60 shadow-[0_6px_16px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_6px_16px_-2px_rgba(0,0,0,0.4)] bg-amber-50/60 dark:bg-amber-950/30 group relative overflow-hidden flex flex-col justify-between cursor-pointer"
            >
              <div className="absolute -right-3 -top-3 opacity-15 dark:opacity-25 transition-transform duration-500 ease-out group-hover:scale-115 group-hover:rotate-6 group-hover:-translate-y-1.5 pointer-events-none">
                <AlertTriangle className="w-24 h-24 text-amber-600" />
              </div>
              <CardContent className="p-4 relative z-10 flex flex-col h-full justify-between">
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-amber-500 shadow-xs"></div>
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider whitespace-nowrap">Pending</span>
                  </div>
                  <div className="my-1 h-[36px] flex items-center">
                    {loading ? (
                      <Skeleton className="h-8 w-14 rounded-lg bg-amber-200/60 dark:bg-amber-900/40" />
                    ) : (
                      <span className="text-3xl font-black text-amber-700 dark:text-amber-300 leading-none">{stats.pendingLeaves}</span>
                    )}
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-amber-200/80 dark:border-amber-800/60">
                  {loading ? (
                    <Skeleton className="h-3.5 w-24 rounded bg-amber-200/50 dark:bg-amber-900/30" />
                  ) : (
                    <p className="text-[10px] font-semibold text-slate-600 dark:text-foreground">
                      Leave Requests
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          </>
        ) : (
          <>
            {isCompanyLeave && isCompanyLeaveActiveOnDate && ["managing_director", "head_of_department", "operation_manager", "hr_admin", "branch_leader", "assure_leader"].includes(role) ? (
              <>
                {["hr_admin", "managing_director", "operation_manager", "assure_leader"].includes(role) ? (
                  <>
                    <div onClick={() => navigate("/calendar/company-leave")} className="cursor-pointer col-span-1 sm:col-span-2 lg:col-span-2 flex h-full">
                      <Card className="w-full border-none shadow-[0_2px_12px_rgba(0,0,0,0.06)] bg-card overflow-hidden flex flex-col relative group transition-all duration-300 hover: hover:-translate-y-1   ring-1 ring-slate-100 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
                        <CardContent className="p-4 sm:p-5 flex items-center justify-between h-full relative z-10 w-full">
                          <div className="flex items-center gap-4 min-w-0">
                            <div className="w-16 h-16 shrink-0 drop-shadow-sm transition-transform duration-500 group-hover:scale-105">
                              <div className="w-full h-full bg-card rounded-xl shadow-sm border border-purple-100 flex flex-col overflow-hidden">
                                <div className="bg-[#a01497] py-1 flex justify-center items-center gap-2 relative">
                                  <span className="text-[9px] font-bold text-white uppercase tracking-widest">{new Date().toLocaleDateString('en-US', { month: 'short' })}</span>
                                </div>
                                <div className="flex-1 bg-gradient-to-b from-white to-purple-50 flex flex-col items-center justify-center">
                                  <span className="text-xl font-semibold text-[#1a0029] leading-none">{new Date().getDate()}</span>
                                  <span className="text-[7px] font-bold text-purple-900/50 mt-0.5">{new Date().getFullYear()}</span>
                                </div>
                              </div>
                            </div>
                            <div className="space-y-1 min-w-0">
                              <p className="text-[10px] font-bold text-[#a01497] uppercase tracking-widest truncate">Company Leave</p>
                              <h3 className="text-lg font-bold text-slate-800 dark:text-slate-200 tracking-tighter truncate">
                                {stats.activeCompanyLeave.title || stats.activeCompanyLeave.leave_name || "COMPANY TRIP"}
                              </h3>
                              <Badge className="bg-[#a01497] hover:bg-[#60007A] text-white uppercase text-[9px] tracking-wider font-black border-none shadow-sm rounded-full px-2.5 py-0.5 mt-1">
                                {(() => {
                                  if (!stats.activeCompanyLeave?.start_date) return "COMPANY TRIP";
                                  const start = new Date(stats.activeCompanyLeave.start_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase();
                                  const end = stats.activeCompanyLeave.end_date ? new Date(stats.activeCompanyLeave.end_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase() : start;
                                  return start === end ? start : `${start} - ${end}`;
                                })()}
                              </Badge>
                            </div>
                          </div>
                          <div className="flex flex-col items-end justify-between h-full py-1 shrink-0">
                            <CalendarDays className="w-5 h-5 text-[#a01497]/40 mb-auto" />
                            <div className="flex items-center gap-1 text-[#a01497] font-bold text-[10px] uppercase tracking-wider group-hover:gap-2 transition-all opacity-80 hover:opacity-100 mt-4">
                              View Details <ChevronRight className="w-3 h-3" />
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                    <StatCard
                      icon={CheckCircle2}
                      title="Present Today"
                      value={String(stats.presentToday ?? 0)}
                      subtitle="Clocked In Today"
                      variant="success"
                      loading={loading}
                      onClick={() => navigate("/hr-analytics/attendance#admin-attendance")}
                    />
                    <StatCard
                      icon={MapPin}
                      title="Outstation"
                      value={String(stats.outstationToday ?? 0)}
                      subtitle={`${stats.upcomingOutstation ?? 0} Upcoming`}
                      variant="purple"
                      loading={loading}
                      onClick={() => navigate("/outstation/my?tab=active")}
                    />
                    <StatCard
                      icon={(stats.absentToday ?? 0) > 0 ? AlertTriangle : CheckCircle2}
                      title="Absent"
                      value={String(stats.absentToday ?? 0)}
                      subtitle={(stats.absentToday ?? 0) > 0 ? "Not Clocked In" : "All Present"}
                      variant="maroon"
                      loading={loading}
                      onClick={() => navigate("/hr-analytics/attendance#employee-absenteeism")}
                      footer={
                        (stats.restDayToday ?? 0) > 0 ? (
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-700 dark:text-slate-300">{stats.restDayToday}</span>
                            <span className="text-[10px] text-foreground font-medium tracking-wide">— On Rest Day</span>
                          </div>
                        ) : undefined
                      }
                    />
                    <StatCard
                      icon={Users}
                      title="Affected By Company Leave"
                      value={String(stats.companyLeave ?? 0)}
                      subtitle="Employees Exempt"
                      variant="purple"
                      loading={loading}
                    />
                    <StatCard
                      icon={Building2}
                      title="Applies To"
                      value={stats.activeCompanyLeave.applies_to === 'all' ? 'ALL STAFF' : stats.activeCompanyLeave.applies_to === 'branch' ? `BRANCH ${stats.activeCompanyLeave.branch_id}` : `DEPT ${stats.activeCompanyLeave.department_id}`}
                      subtitle="Coverage"
                      variant="purple"
                      loading={loading}
                    />
                    <StatCard
                      icon={(stats.lateArrivals ?? 0) > 0 ? AlertTriangle : CheckCircle2}
                      title="Late Arrivals"
                      value={String(stats.lateArrivals ?? 0)}
                      subtitle={(stats.lateArrivals ?? 0) > 0 ? "Action Required" : "All On Time"}
                      variant="warning"
                      loading={loading}
                    />
                  </>
                ) : (
                  <div onClick={() => navigate("/calendar/company-leave")} className="cursor-pointer col-span-1 sm:col-span-2 flex h-full">
                    <Card className="w-full border-none bg-gradient-to-br from-[#f8f5ff] to-[#f2ecfc] overflow-hidden flex flex-col relative group transition-all duration-300 hover: hover:-translate-y-1 ring-1 ring-white/60 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
                      <div className="absolute inset-0 bg-white/40 backdrop-blur-sm z-0"></div>
                      <CardContent className="p-4 sm:p-5 flex items-center justify-between h-full relative z-10 w-full">
                        <div className="flex items-center gap-4 sm:gap-6 min-w-0">
                          <div className="w-16 h-16 sm:w-20 sm:h-20 shrink-0 drop-shadow-md transition-transform duration-500 group-hover:scale-105 group-hover:-rotate-3">
                            <div className="w-full h-full bg-card rounded-xl shadow-md border border-purple-100 flex flex-col overflow-hidden">
                              <div className="bg-[#a01497] py-1 sm:py-1.5 flex justify-center items-center gap-3 relative overflow-hidden">
                                <div className="absolute inset-0 bg-white/10" />
                                <div className="w-1.5 h-1.5 rounded-full bg-white/80 shadow-sm z-10" />
                                <span className="text-[9px] sm:text-[11px] font-bold text-white uppercase tracking-widest z-10">{new Date().toLocaleDateString('en-US', { month: 'short' })}</span>
                                <div className="w-1.5 h-1.5 rounded-full bg-white/80 shadow-sm z-10" />
                              </div>
                              <div className="flex-1 bg-gradient-to-b from-white to-purple-50 flex flex-col items-center justify-center">
                                <span className="text-xl sm:text-3xl font-black text-[#1a0029] leading-none drop-shadow-sm">{new Date().getDate()}</span>
                                <span className="text-[7px] sm:text-[9px] font-bold text-purple-900/50 mt-0.5">{new Date().getFullYear()}</span>
                              </div>
                            </div>
                          </div>
                          <div className="space-y-1 sm:space-y-1.5 min-w-0">
                            <p className="text-[10px] sm:text-[11px] font-bold text-[#5c0073] uppercase tracking-widest truncate">Company Leave</p>
                            <h3 className="text-lg sm:text-2xl font-black text-[#1a0029] tracking-tighter truncate drop-shadow-sm">
                              {stats.activeCompanyLeave.title || stats.activeCompanyLeave.leave_name || "COMPANY TRIP"}
                            </h3>
                            <div className="flex items-center gap-2 mt-1">
                              <Badge className="bg-[#a01497] hover:bg-[#60007A] text-white uppercase text-[9px] sm:text-[10px] tracking-wider font-black border-none shadow-sm rounded-full px-2.5 py-0.5">
                                {(() => {
                                  if (!stats.activeCompanyLeave?.start_date) return "COMPANY TRIP";
                                  const start = new Date(stats.activeCompanyLeave.start_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase();
                                  const end = stats.activeCompanyLeave.end_date ? new Date(stats.activeCompanyLeave.end_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase() : start;
                                  return start === end ? start : `${start} - ${end}`;
                                })()}
                              </Badge>
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-col items-end justify-between h-full py-1 shrink-0">
                          <div className="w-8 h-8 rounded-full bg-white/60 flex items-center justify-center shrink-0 shadow-sm border border-white">
                            <CalendarCheck className="w-4 h-4 text-[#a01497]" />
                          </div>
                          <div className="flex flex-col items-end mt-1">
                            <p className="text-[9px] sm:text-[10px] font-semibold text-[#5c0073]/70 uppercase tracking-widest mb-0.5">Applies to</p>
                            <p className="text-[10px] sm:text-[11px] font-bold text-[#a01497] uppercase tracking-wider bg-white/50 px-2 py-0.5 rounded-md border border-white/50 shadow-sm">
                              {stats.activeCompanyLeave.applies_to === 'all' ? 'All Staff' : stats.activeCompanyLeave.applies_to === 'branch' ? `Branch: ${stats.activeCompanyLeave.branch_id}` : stats.activeCompanyLeave.applies_to === 'department' ? `Dept: ${stats.activeCompanyLeave.department_id}` : stats.activeCompanyLeave.applies_to}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 text-[#a01497] font-bold text-[10px] sm:text-[11px] uppercase tracking-wider group-hover:gap-2 transition-all opacity-80 hover:opacity-100 mt-2">
                            View Details <ChevronRight className="w-3 h-3" />
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                )}
              </>
            ) : (
              <>
                {(hasTeamScope || ["managing_director", "head_of_department", "operation_manager", "hr_admin", "branch_leader", "assure_leader"].includes(role)) && (
                  <StatCard
                    icon={Clock}
                    title="Today's Status"
                    value={displayStatus}
                    valueClassName={todayStatusTextClass}
                    subtitle={todayStatusSubtitle}
                    variant={loading ? "default" : isPresent ? "success" : isClockedOut ? "default" : (isOnLeave || isCompanyLeave) ? "purple" : "maroon"}
                    loading={loading}
                    onClick={() => navigate("/attendance")}
                  />
                )}
                {isCompanyLeaveActiveOnDate ? (
                  <div onClick={() => navigate("/calendar/company-leave")} className="cursor-pointer">
                    <Card className="border-none bg-card overflow-hidden h-[120px] sm:h-[130px] flex flex-col relative group transition-all duration-300 hover: hover:-translate-y-1 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
                      <div className="absolute top-0 right-0 p-3 opacity-10 transition-transform duration-500 group-hover:scale-110 group-hover:opacity-20 text-[#a01497]">
                        <CalendarCheck className="w-16 h-16 sm:w-20 sm:h-20" />
                      </div>
                      <CardContent className="p-4 sm:p-5 flex flex-col justify-between h-full flex-grow relative z-10">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <p className="text-[10px] sm:text-[11px] font-bold text-foreground uppercase tracking-widest truncate">Company Leave</p>
                            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-[#a01497]/10 flex items-center justify-center shrink-0">
                              <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#a01497]" />
                            </div>
                          </div>
                          {loading ? (
                            <div className="space-y-2 pt-1">
                              <Skeleton className="h-6 w-32 rounded-lg" />
                              <Skeleton className="h-4 w-28 rounded" />
                            </div>
                          ) : (
                            <>
                              <div className="flex items-baseline gap-2">
                                <h3 className="text-lg sm:text-xl font-bold text-foreground tracking-tighter truncate">
                                  {stats.activeCompanyLeave.title || stats.activeCompanyLeave.leave_name || "Company Leave"}
                                </h3>
                              </div>
                              <div className="flex flex-col gap-1 mt-1">
                                <Badge variant="outline" className="w-fit border-[#a01497]/20 text-[#a01497] bg-[#a01497]/5 uppercase text-[8px] tracking-wider font-black">
                                  📅 {(() => {
                                    if (!stats.activeCompanyLeave?.start_date) return "COMPANY TRIP";
                                    const start = new Date(stats.activeCompanyLeave.start_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase();
                                    const end = stats.activeCompanyLeave.end_date ? new Date(stats.activeCompanyLeave.end_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase() : start;
                                    return start === end ? start : `${start} - ${end}`;
                                  })()}
                                </Badge>
                                <Badge variant="outline" className="w-fit border-slate-500/20 text-slate-600 bg-slate-500/5 uppercase text-[8px] tracking-wider font-black truncate max-w-full">
                                  👥 Applies To: {stats.activeCompanyLeave.applies_to === 'all' ? 'All Staff' : stats.activeCompanyLeave.applies_to === 'branch' ? `Branch: ${stats.activeCompanyLeave.branch_id}` : stats.activeCompanyLeave.applies_to === 'department' ? `Dept: ${stats.activeCompanyLeave.department_id}` : stats.activeCompanyLeave.applies_to}
                                </Badge>
                              </div>
                            </>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  </div>
                ) : (
                  <>
                    <div onClick={() => navigate("/employees")} className="cursor-pointer">
                      <StatCard
                        icon={Users}
                        title="Total Employees"
                        value={String(stats.totalEmployees ?? 0)}
                        subtitle="Active Personnel"
                        variant="success"
                        loading={loading}
                      />
                    </div>
                  </>
                )}
              </>
            )}
            {!(isCompanyLeave && isCompanyLeaveActiveOnDate && ["hr_admin", "managing_director", "operation_manager", "assure_leader"].includes(role)) && (
              <>
                <StatCard
                  icon={CheckCircle2}
                  title="Present Today"
                  value={String(stats.presentToday ?? 0)}
                  subtitle="Clocked In Today"
                  variant="success"
                  loading={loading}
                  onClick={() => {
                    if (role === "branch_leader" || role === "branch_officer" || role === "head_of_department") {
                      navigate("/team-attendance");
                    } else {
                      navigate("/hr-analytics/attendance#admin-attendance");
                    }
                  }}
                />
                <StatCard
                  icon={MapPin}
                  title="Outstation"
                  value={String(stats.outstationToday ?? 0)}
                  subtitle={`${stats.upcomingOutstation ?? 0} Upcoming`}
                  variant="purple"
                  loading={loading}
                  onClick={() => {
                    if (role === "branch_leader" || role === "branch_officer" || role === "head_of_department") {
                      navigate("/outstation/assignment");
                    } else {
                      navigate("/outstation");
                    }
                  }}
                />
                <StatCard
                  icon={XCircle}
                  title="On Leave"
                  value={String(stats.onLeave ?? 0)}
                  subtitle="Approved Leaves"
                  variant="default"
                  loading={loading}
                  onClick={() => {
                    if (hasPermission("leave.approval") || ["hr_admin", "managing_director", "operation_manager", "assure_leader"].includes(role)) {
                      navigate("/leave/admin");
                    } else if (hasPermission("leave.team_requests") || ["branch_leader", "branch_officer", "head_of_department"].includes(role) || hasTeamScope) {
                      navigate("/leave/team");
                    } else {
                      navigate("/calendar/company-leave");
                    }
                  }}
                />
                <StatCard
                  icon={(stats.absentToday ?? 0) > 0 ? AlertTriangle : CheckCircle2}
                  title="Absent"
                  value={String(stats.absentToday ?? 0)}
                  subtitle={(stats.absentToday ?? 0) > 0 ? "Not Clocked In" : "All Present"}
                  variant="maroon"
                  loading={loading}
                  onClick={() => {
                    if (role === "branch_leader" || role === "branch_officer" || role === "head_of_department") {
                      navigate("/team-attendance");
                    } else {
                      navigate("/hr-analytics/attendance#employee-absenteeism");
                    }
                  }}
                  footer={
                    (stats.restDayToday ?? 0) > 0 ? (
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-700 dark:text-slate-300">{stats.restDayToday}</span>
                        <span className="text-[10px] text-foreground font-medium tracking-wide">— On Rest Day</span>
                      </div>
                    ) : undefined
                  }
                />
                <StatCard
                  icon={(stats.lateArrivals ?? 0) > 0 ? AlertTriangle : CheckCircle2}
                  title="Late Arrivals"
                  value={String(stats.lateArrivals ?? 0)}
                  subtitle={(stats.lateArrivals ?? 0) > 0 ? "Action Required" : "All On Time"}
                  variant="warning"
                  loading={loading}
                />
              </>
            )}
          </>
        )}
      </div>

      {isCompanyLeave && isCompanyLeaveActiveOnDate && ["hr_admin", "managing_director", "operation_manager", "assure_leader"].includes(role) && (
        <Card className="border-none shadow-[0_2px_12px_rgba(0,0,0,0.06)] overflow-hidden bg-card mb-6 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
          <CardHeader className="border-b border-border/50 pb-3 px-4 flex flex-col md:flex-row md:items-center justify-between bg-card gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-[#a01497]/10 rounded-xl">
                <Scale className="w-5 h-5 text-[#a01497]" />
              </div>
              <div>
                <CardTitle className="text-slate-800 dark:text-slate-100 tracking-tight uppercase">
                  Attendance Comparison
                </CardTitle>
                <p className="text-[10px] font-bold text-foreground mt-0.5">
                  See how today compares to a normal working day
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4 text-[10px] font-bold text-foreground">
              <div className="flex items-center gap-1.5">
                <div className="w-2 h-2 rounded-full bg-[#a01497]"></div>
                Today ({new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })})
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-2 h-2 rounded-full bg-slate-300"></div>
                Normal Working Day (Avg)
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-4 bg-slate-50/50">
            {loading ? (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <div key={idx} className="bg-card rounded-[24px] p-3 flex flex-col justify-between h-[180px]">
                      <div className="flex items-center gap-2">
                        <Skeleton className="w-6 h-6 rounded-md shrink-0" />
                        <Skeleton className="h-3 w-24 rounded" />
                      </div>
                      <div className="flex justify-between items-end px-2">
                        <div className="flex flex-col items-center gap-1">
                          <Skeleton className="h-6 w-10 rounded" />
                          <Skeleton className="h-2.5 w-8 rounded" />
                        </div>
                        <div className="flex flex-col items-center gap-1">
                          <Skeleton className="h-6 w-10 rounded" />
                          <Skeleton className="h-2.5 w-10 rounded" />
                        </div>
                      </div>
                      <div className="h-16 flex items-end justify-center gap-8 px-4 border-b border-slate-200 dark:border-slate-800">
                        <Skeleton className="w-8 h-12 rounded-t-sm" />
                        <Skeleton className="w-8 h-14 rounded-t-sm" />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl p-4 border border-purple-100 flex items-start gap-3">
                  <Skeleton className="w-8 h-8 rounded-full shrink-0" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-32 rounded" />
                    <Skeleton className="h-3 w-full rounded" />
                  </div>
                </div>
              </div>
            ) : (() => {
              const todayTotal = stats.totalEmployees || 0;
              const typicalTotal = todayTotal || 1;
              const typicalPresent = Math.round(todayTotal * 0.88);
              const typicalAffected = 0;
              const typicalLate = Math.round(todayTotal * 0.05);
              const todayPresent = stats.presentToday || 0;
              const todayAffected = stats.companyLeave || 0;
              const todayLate = stats.lateArrivals || 0;

              const todayAttendanceRate = ((todayPresent / todayTotal) * 100) || 0;
              const typicalAttendanceRate = ((typicalPresent / typicalTotal) * 100) || 0;

              const presentDiff = ((typicalPresent - todayPresent) / typicalPresent * 100).toFixed(1);
              const lateDiff = typicalLate > 0 ? ((typicalLate - todayLate) / typicalLate * 100).toFixed(0) : 0;
              const rateDiff = (typicalAttendanceRate - todayAttendanceRate).toFixed(1);

              return (
                <>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
                  {/* Total Employees */}
                  <div className="bg-card rounded-[24px] border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] p-3 flex flex-col relative h-[180px]">
                    <div className="flex items-center gap-2 mb-4">
                      <div className="w-6 h-6 rounded-md bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        <Users className="w-3.5 h-3.5" />
                      </div>
                      <span className="text-[10px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">Total Employees</span>
                      <Info className="w-3 h-3 text-foreground ml-auto" />
                    </div>
                    <div className="flex justify-between items-end mb-4 flex-1 px-2">
                      <div className="flex flex-col items-center">
                        <span className="text-xl font-semibold text-[#a01497]">{todayTotal}</span>
                        <span className="text-[9px] font-bold text-foreground uppercase mt-0.5">Today</span>
                      </div>
                      <div className="flex flex-col items-center">
                        <span className="text-xl font-semibold text-slate-800 dark:text-slate-100">{typicalTotal}</span>
                        <span className="text-[9px] font-bold text-foreground uppercase mt-0.5">Normal</span>
                      </div>
                    </div>
                    <div className="h-16 flex items-end justify-center gap-8 mt-auto px-4 border-b border-slate-200 dark:border-slate-800">
                      <div className="w-8 bg-[#a01497] rounded-t-sm transition-all duration-1000 delay-300" style={{ height: '100%' }}></div>
                      <div className="w-8 bg-slate-300 rounded-t-sm transition-all duration-1000 delay-300" style={{ height: '100%' }}></div>
                    </div>
                    <div className="absolute bottom-[-1px] left-0 right-0 h-[3px] bg-emerald-400 rounded-b-xl"></div>
                  </div>

                  {/* Present */}
                  <div className="bg-card rounded-[24px] border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] p-3 flex flex-col relative h-[180px]">
                    <div className="flex items-center gap-2 mb-4">
                      <div className="w-6 h-6 rounded-md bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </div>
                      <span className="text-[10px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">Present <span className="hidden lg:inline">(Clocked In)</span></span>
                      <Info className="w-3 h-3 text-foreground ml-auto shrink-0" />
                    </div>
                    <div className="flex justify-between items-end mb-4 flex-1 px-2">
                      <div className="flex flex-col items-center">
                        <span className="text-xl font-semibold text-[#a01497]">{todayPresent}</span>
                        <span className="text-[9px] font-bold text-foreground uppercase mt-0.5">Today</span>
                      </div>
                      <div className="flex flex-col items-center">
                        <span className="text-xl font-semibold text-slate-800 dark:text-slate-100">{typicalPresent}</span>
                        <span className="text-[9px] font-bold text-foreground uppercase mt-0.5">Normal</span>
                      </div>
                    </div>
                    <div className="h-16 flex items-end justify-center gap-8 mt-auto px-4 border-b border-slate-200 dark:border-slate-800">
                      <div className="w-8 bg-[#a01497] rounded-t-sm transition-all duration-1000 delay-300" style={{ height: typicalPresent ? `${(todayPresent/typicalPresent)*100}%` : '0%' }}></div>
                      <div className="w-8 bg-slate-300 rounded-t-sm transition-all duration-1000 delay-300" style={{ height: '100%' }}></div>
                    </div>
                    <div className="absolute bottom-[-1px] left-0 right-0 h-[3px] bg-red-400 rounded-b-xl"></div>
                    <div className="absolute bottom-1 left-0 right-0 flex justify-center translate-y-full pt-2">
                      <span className="text-[10px] font-bold text-red-500 flex items-center gap-1 bg-red-50 px-2 py-0.5 rounded-full">
                        <TrendingDown className="w-3 h-3" /> {presentDiff}% lower
                      </span>
                    </div>
                  </div>

                  {/* Affected By Company Leave */}
                  <div className="bg-card rounded-[24px] border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] p-3 flex flex-col relative h-[180px]">
                    <div className="flex items-center gap-2 mb-4">
                      <div className="w-6 h-6 rounded-md bg-[#a01497]/10 text-[#a01497] flex items-center justify-center shrink-0">
                        <Users className="w-3.5 h-3.5" />
                      </div>
                      <span className="text-[10px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest leading-tight">Affected By<br/>Company Leave</span>
                      <Info className="w-3 h-3 text-foreground ml-auto shrink-0" />
                    </div>
                    <div className="flex justify-between items-end mb-4 flex-1 px-2">
                      <div className="flex flex-col items-center">
                        <span className="text-xl font-semibold text-[#a01497]">{todayAffected}</span>
                        <span className="text-[9px] font-bold text-foreground uppercase mt-0.5">Today</span>
                      </div>
                      <div className="flex flex-col items-center">
                        <span className="text-xl font-semibold text-slate-800 dark:text-slate-100">{typicalAffected}</span>
                        <span className="text-[9px] font-bold text-foreground uppercase mt-0.5">Normal</span>
                      </div>
                    </div>
                    <div className="h-16 flex items-end justify-center gap-8 mt-auto px-4 border-b border-slate-200 dark:border-slate-800">
                      <div className="w-8 bg-[#a01497] rounded-t-sm transition-all duration-1000 delay-300" style={{ height: '100%' }}></div>
                      <div className="w-8 bg-slate-300 rounded-t-sm transition-all duration-1000 delay-300" style={{ height: '2%' }}></div>
                    </div>
                    <div className="absolute bottom-[-1px] left-0 right-0 h-[3px] bg-emerald-400 rounded-b-xl"></div>
                    <div className="absolute bottom-1 left-0 right-0 flex justify-center translate-y-full pt-2">
                      <span className="text-[10px] font-bold text-emerald-600 flex items-center gap-1 bg-emerald-50 px-2 py-0.5 rounded-full">
                        <TrendingUp className="w-3 h-3" /> +{todayAffected} employees
                      </span>
                    </div>
                  </div>

                  {/* Attendance Rate */}
                  <div className="bg-card rounded-[24px] border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] p-3 flex flex-col relative h-[180px]">
                    <div className="flex items-center gap-2 mb-4">
                      <div className="w-6 h-6 rounded-md bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <BarChart className="w-3.5 h-3.5" />
                      </div>
                      <span className="text-[10px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">Attendance Rate</span>
                      <Info className="w-3 h-3 text-foreground ml-auto" />
                    </div>
                    <div className="flex justify-between items-end mb-4 flex-1 px-2">
                      <div className="flex flex-col items-center">
                        <span className="text-xl font-semibold text-[#a01497]">{todayAttendanceRate.toFixed(1)}%</span>
                        <span className="text-[9px] font-bold text-foreground uppercase mt-0.5">Today</span>
                      </div>
                      <div className="flex flex-col items-center">
                        <span className="text-xl font-semibold text-slate-800 dark:text-slate-100">{typicalAttendanceRate.toFixed(1)}%</span>
                        <span className="text-[9px] font-bold text-foreground uppercase mt-0.5">Normal</span>
                      </div>
                    </div>
                    <div className="h-16 flex items-end justify-center gap-8 mt-auto px-4 border-b border-slate-200 dark:border-slate-800">
                      <div className="w-8 bg-[#a01497] rounded-t-sm transition-all duration-1000 delay-300" style={{ height: typicalAttendanceRate ? `${(todayAttendanceRate/typicalAttendanceRate)*100}%` : '0%' }}></div>
                      <div className="w-8 bg-slate-300 rounded-t-sm transition-all duration-1000 delay-300" style={{ height: '100%' }}></div>
                    </div>
                    <div className="absolute bottom-[-1px] left-0 right-0 h-[3px] bg-red-400 rounded-b-xl"></div>
                    <div className="absolute bottom-1 left-0 right-0 flex justify-center translate-y-full pt-2">
                      <span className="text-[10px] font-bold text-red-500 flex items-center gap-1 bg-red-50 px-2 py-0.5 rounded-full">
                        <TrendingDown className="w-3 h-3" /> {rateDiff}% lower
                      </span>
                    </div>
                  </div>

                  {/* Late Arrivals */}
                  <div className="bg-card rounded-[24px] border-none shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] p-3 flex flex-col relative h-[180px]">
                    <div className="flex items-center gap-2 mb-4">
                      <div className="w-6 h-6 rounded-md bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                        <Clock className="w-3.5 h-3.5" />
                      </div>
                      <span className="text-[10px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">Late Arrivals</span>
                      <Info className="w-3 h-3 text-foreground ml-auto" />
                    </div>
                    <div className="flex justify-between items-end mb-4 flex-1 px-2">
                      <div className="flex flex-col items-center">
                        <span className="text-xl font-semibold text-[#a01497]">{todayLate}</span>
                        <span className="text-[9px] font-bold text-foreground uppercase mt-0.5">Today</span>
                      </div>
                      <div className="flex flex-col items-center">
                        <span className="text-xl font-semibold text-slate-800 dark:text-slate-100">{typicalLate}</span>
                        <span className="text-[9px] font-bold text-foreground uppercase mt-0.5">Normal</span>
                      </div>
                    </div>
                    <div className="h-16 flex items-end justify-center gap-8 mt-auto px-4 border-b border-slate-200 dark:border-slate-800">
                      <div className="w-8 bg-[#a01497] rounded-t-sm transition-all duration-1000 delay-300" style={{ height: todayLate > 0 ? `${(todayLate/typicalLate)*100}%` : '2%' }}></div>
                      <div className="w-8 bg-slate-300 rounded-t-sm transition-all duration-1000 delay-300" style={{ height: '100%' }}></div>
                    </div>
                    <div className="absolute bottom-[-1px] left-0 right-0 h-[3px] bg-emerald-400 rounded-b-xl"></div>
                    <div className="absolute bottom-1 left-0 right-0 flex justify-center translate-y-full pt-2">
                      <span className="text-[10px] font-bold text-emerald-600 flex items-center gap-1 bg-emerald-50 px-2 py-0.5 rounded-full">
                        <TrendingDown className="w-3 h-3" /> {lateDiff}% lower
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-10 bg-gradient-to-r from-purple-50/80 to-purple-50/50 rounded-xl p-3 sm:p-4 border border-purple-100 flex items-start gap-3 sm:gap-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)]">
                  <div className="w-8 h-8 rounded-full bg-card shadow-sm flex items-center justify-center shrink-0 border border-purple-100">
                    <Info className="w-4 h-4 text-[#a01497]" />
                  </div>
                  <div className="pt-0.5">
                    <p className="text-xs font-semibold text-[#1a0029] mb-1">Why the difference?</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-200 font-medium leading-relaxed">
                      Today's attendance is lower because <span className="font-bold text-[#a01497] bg-card px-1 py-0.5 rounded shadow-sm border border-slate-100 dark:border-slate-800">{stats.companyLeave || 0} employees</span> are on Company Leave (<span className="font-bold">{stats.activeCompanyLeave?.title || "Company Trip"}</span>) which applies to <span className="font-bold text-[#a01497] bg-card px-1 py-0.5 rounded shadow-sm border border-slate-100 dark:border-slate-800 uppercase">{stats.activeCompanyLeave?.applies_to === 'all' ? 'ALL STAFF' : stats.activeCompanyLeave?.applies_to === 'branch' ? `BRANCH ${stats.activeCompanyLeave?.branch_id}` : `DEPT ${stats.activeCompanyLeave?.department_id}`}</span>.
                    </p>
                  </div>
                </div>
                </>
              );
            })()}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Left Column (Who's Out Today & Recent Activity) */}
        <div className="xl:col-span-2 space-y-4">
          {/* Who's Out Today - admin roles only */}
          {["hr_admin", "branch_leader", "managing_director", "operation_manager", "head_of_department", "assure_leader"].includes(role) && (
            <Card className="border-2 border-purple-100 dark:border-purple-900/50 overflow-hidden bg-card rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
              <CardHeader className="border-b border-slate-100 dark:border-slate-800 pb-3 px-4 pt-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <CalendarOff className="w-5 h-5 text-[#a01497] mt-0.5" />
                    <div>
                      <CardTitle className="text-[11px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">
                        Who's Out Today
                      </CardTitle>
                      {loadingWhoOut ? (
                        <Skeleton className="h-3.5 w-48 mt-1 rounded" />
                      ) : (
                        <p className="text-xs text-foreground mt-0.5">
                          {filteredWhoOutToday.length} employee{filteredWhoOutToday.length !== 1 ? "s" : ""} currently on leave / outstation
                        </p>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      if (hasPermission("leave.approval") || ["hr_admin", "managing_director", "operation_manager", "assure_leader"].includes(role)) {
                        navigate("/leave/admin");
                      } else if (hasPermission("leave.team_requests") || ["branch_leader", "head_of_department"].includes(role) || hasTeamScope) {
                        navigate("/leave/team");
                      } else {
                        navigate("/calendar/company-leave");
                      }
                    }}
                    className="text-[10px] font-bold text-[#a01497] hover:text-[#7a0f73] hover:bg-transparent uppercase tracking-widest px-0 h-auto self-start"
                  >
                    VIEW ALL HISTORY →
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-4">
                {loadingWhoOut ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {([
                      { nameW: "w-36", subW: "w-20", badgeW: "w-24", branchW: "w-12" },
                      { nameW: "w-24", subW: "w-36", badgeW: "w-16", branchW: "w-14" },
                      { nameW: "w-40", subW: "w-24", badgeW: "w-20", branchW: "w-10" },
                      { nameW: "w-28", subW: "w-32", badgeW: "w-24", branchW: "w-12" },
                    ]).map((cfg, idx) => (
                      <div
                        key={idx}
                        className="rounded-md border border-slate-200 dark:border-slate-800 p-3"
                      >
                        <div className="flex items-start gap-3">
                          <Skeleton className="w-10 h-10 rounded shrink-0" />
                          <div className="min-w-0 flex-1 space-y-2">
                            <Skeleton className={`h-3.5 ${cfg.nameW} rounded`} />
                            <Skeleton className={`h-3 ${cfg.subW} rounded`} />
                            <div className="flex items-center justify-between pt-1">
                              <Skeleton className={`h-4 ${cfg.badgeW} rounded-sm`} />
                              <Skeleton className={`h-3 ${cfg.branchW} rounded`} />
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredWhoOutToday.length > 0 ? (
                  <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3`}>
                    {filteredWhoOutToday.map((emp) => {
                      const endDate = new Date(emp.end_date);
                      const selectedDateStr = selectedDate.toLocaleDateString("en-CA");
                      const sStr = String(emp.start_date || "").slice(0, 10);
                      const eStr = String(emp.end_date || "").slice(0, 10);
                      const isSameDay = sStr === eStr || (sStr === selectedDateStr && eStr === selectedDateStr);
                      const isReplacement = emp.leave_type?.toLowerCase().includes("replacement") || emp.leave_type?.toLowerCase().includes("ganti");
                      const endLabel = (isSameDay || isReplacement)
                        ? `${endDate.toLocaleDateString('en-MY', { month: 'short', day: '2-digit' })} Only`
                        : `Until ${endDate.toLocaleDateString('en-MY', { month: 'short', day: '2-digit' })}`;

                      const leaveTypeLabel: Record<string, { short: string; color: string }> = {
                        "Cuti Tahunan": { short: "ANNUAL/EMERGENCY", color: "bg-blue-600" },
                        "Annual/Emergency Leave": { short: "ANNUAL/EMERGENCY", color: "bg-blue-600" },
                        "Cuti Sakit": { short: "MC/SICK", color: "bg-rose-600" },
                        "Sick Leave": { short: "MC/SICK", color: "bg-rose-600" },
                        "Cuti Kecemasan": { short: "EMERGENCY", color: "bg-amber-500" },
                        "Cuti Ganti": { short: "REPLACEMENT", color: "bg-violet-600" },
                        "Replacement Leave": { short: "REPLACEMENT", color: "bg-violet-600" },
                        "Cuti Tanpa Gaji": { short: "UNPAID", color: "bg-slate-600" },
                        "Unpaid Leave": { short: "UNPAID", color: "bg-slate-600" },
                        "Cuti Ehsan": { short: "COMPASSIONATE", color: "bg-teal-600" },
                        "Maternity Leave": { short: "MATERNITY LEAVE", color: "bg-fuchsia-600" },
                        "Cuti Bersalin": { short: "MATERNITY LEAVE", color: "bg-fuchsia-600" },
                        "Outstation": { short: "OUTSTATION", color: "bg-pink-500" },
                      };
                      const typeInfo = leaveTypeLabel[emp.leave_type] || { short: emp.leave_type?.toUpperCase(), color: "bg-gray-600" };

                      return (
                        <div
                          key={emp.leave_id}
                          onClick={() => {
                            if (isFetchingLeave) return;
                            handleLeaveClick(emp.leave_id, emp.leave_type);
                          }}
                          className={`cursor-pointer rounded-md border border-slate-200 dark:border-slate-800 hover:border-[#a01497] hover:ring-1 hover:ring-[#a01497] hover:bg-[#a01497]/5 dark:hover:bg-[#a01497]/15 transition-all duration-200 p-3 ${isFetchingLeave ? 'opacity-50 pointer-events-none' : ''}`}
                        >
                          <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded bg-purple-100 flex items-center justify-center text-sm font-bold text-[#a01497] shrink-0">
                              {emp.full_name?.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-tight truncate">
                                {emp.full_name}
                              </p>
                              <p className="text-[11px] text-foreground mt-0.5 truncate">
                                {emp.leave_type} • {endLabel}
                              </p>
                              <div className="flex items-center justify-between mt-2 gap-1.5 flex-wrap">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`text-[9px] font-bold text-white px-2 py-0.5 rounded-sm ${typeInfo.color}`}>
                                    {typeInfo.short}
                                  </span>
                                  {getCompactSessionBadge(emp) && (
                                    <span className="text-[9px] font-semibold text-[#a01497] dark:text-purple-300 bg-purple-100 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 px-1.5 py-0.5 rounded-sm">
                                      {getCompactSessionBadge(emp)}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] font-bold text-[#a01497] uppercase tracking-widest">
                                  {emp.branch}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-6 text-center flex flex-col items-center justify-center gap-2">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500" />
                    <p className="text-sm font-bold text-slate-700 dark:text-white">All Hands on Deck!</p>
                    <p className="text-xs text-foreground">No employees are on leave today.</p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Enterprise Recent Activity Feed */}
          <Card className="border border-slate-100 dark:border-slate-800 overflow-hidden bg-card rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <CardHeader className="border-b border-slate-100 dark:border-slate-800 pb-0 px-4 pt-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
                <div className="flex items-center gap-2">
                  <Activity className="w-5 h-5 text-[#a01497]" />
                  <CardTitle className="text-[11px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">
                    Recent Activity
                  </CardTitle>
                </div>
                <div className="flex items-center gap-3">
                  {loadingActivities ? (
                    <Skeleton className="h-3.5 w-36 rounded" />
                  ) : (
                    lastUpdated && (
                      <span className="text-xs italic text-foreground">Updated a few seconds ago</span>
                    )
                  )}
                  <div className="border border-slate-200 dark:border-slate-800 rounded px-2 py-1 text-[10px] font-bold text-slate-600 dark:text-white">
                    Recent Activities
                  </div>
                </div>
              </div>

              {/* Tab Strip */}
              <div className="flex gap-4 border-b border-slate-200 dark:border-slate-800">
                {([
                  { key: "my", label: "Personal" },
                  ...(isElevatedRole ? [{ key: "team", label: "Team Management" }] : []),
                ] as { key: "my" | "team"; label: string }[]).map(tab => (
                  <button
                    key={tab.key}
                    onClick={() => { setActiveTab(tab.key); setActivityPage(1); }}
                    className={`-mb-px pb-2 text-sm font-bold transition-all duration-200 border-b-2 ${
                      activeTab === tab.key
                        ? "border-[#a01497] text-[#a01497]"
                        : "border-transparent text-foreground hover:text-slate-800 dark:text-slate-100"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Filter Chips */}
              <div className="flex gap-4 mt-6 mb-4 flex-wrap px-1">
                {([
                  { key: "all", label: "ALL" },
                  { key: "attendance", label: "ATTENDANCE" },
                  { key: "leave", label: "LEAVE" },
                  ...((hasPermission("leave.approval") || ["hr_admin", "managing_director", "operation_manager", "assure_leader", "branch_leader", "head_of_department"].includes(role)) ? [{ key: "approval", label: "APPROVAL" }] : []),
                  ...(canSeeSystem ? [{ key: "system", label: "SYSTEM" }] : []),
                  { key: "outstation", label: "OUTSTATION" },
                ] as { key: "all" | "attendance" | "leave" | "approval" | "system" | "outstation"; label: string }[]).map(chip => (
                  <button
                    key={chip.key}
                    onClick={() => { setActivityFilter(chip.key); setActivityPage(1); }}
                    className={`px-5 py-2.5 rounded-full text-[10px] font-black tracking-widest transition-all duration-300 active:scale-95 ${
                      activityFilter === chip.key
                        ? "bg-slate-100 dark:bg-slate-800 text-[#a01497] shadow-[inset_4px_4px_8px_rgba(0,0,0,0.1),inset_-4px_-4px_8px_rgba(255,255,255,0.9)] dark:shadow-[inset_4px_4px_8px_rgba(0,0,0,0.5),inset_-4px_-4px_8px_rgba(255,255,255,0.05)]"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-white shadow-[4px_4px_10px_rgba(0,0,0,0.1),-4px_-4px_10px_rgba(255,255,255,0.9)] dark:shadow-[4px_4px_10px_rgba(0,0,0,0.4),-4px_-4px_10px_rgba(255,255,255,0.02)] hover:text-slate-700 dark:hover:text-white"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </CardHeader>

            <CardContent className="p-0">
              {loadingActivities ? (
                <div className="w-full text-left border-t border-slate-100 dark:border-slate-800">
                  <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 bg-slate-50 dark:bg-slate-900/50 text-[10px] font-bold text-foreground uppercase tracking-widest border-b border-slate-100 dark:border-slate-800">
                    <div className="col-span-2">Type</div>
                    <div className="col-span-2">Timestamp</div>
                    <div className="col-span-6">Description</div>
                    <div className="col-span-2 text-right">Status</div>
                  </div>
                  {([
                    { typeW: "w-16", timeW: "w-14", descW: "w-3/4", subW: "w-1/2", badgeW: "w-16" },
                    { typeW: "w-12", timeW: "w-16", descW: "w-11/12", subW: "w-2/3", badgeW: "w-20" },
                    { typeW: "w-20", timeW: "w-12", descW: "w-3/5", subW: "w-2/5", badgeW: "w-14" },
                    { typeW: "w-14", timeW: "w-16", descW: "w-4/5", subW: "w-3/5", badgeW: "w-16" },
                    { typeW: "w-16", timeW: "w-12", descW: "w-2/3", subW: "w-1/2", badgeW: "w-18" },
                  ]).map((rowCfg, i) => (
                    <div
                      key={i}
                      className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800/60"
                    >
                      <div className="hidden sm:grid grid-cols-12 gap-2 items-center">
                        <div className="col-span-2 flex items-center gap-2 min-w-0">
                          <Skeleton className="w-2.5 h-2.5 rounded-full shrink-0" />
                          <Skeleton className={`h-3.5 ${rowCfg.typeW} rounded`} />
                        </div>
                        <div className="col-span-2">
                          <Skeleton className={`h-3 ${rowCfg.timeW} rounded`} />
                        </div>
                        <div className="col-span-6 pr-4 space-y-1.5">
                          <Skeleton className={`h-3.5 ${rowCfg.descW} rounded`} />
                          <Skeleton className={`h-2.5 ${rowCfg.subW} rounded`} />
                        </div>
                        <div className="col-span-2 flex justify-end">
                          <Skeleton className={`h-5 ${rowCfg.badgeW} rounded`} />
                        </div>
                      </div>
                      <div className="sm:hidden space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Skeleton className="w-2 h-2 rounded-full shrink-0" />
                            <Skeleton className={`h-3 ${rowCfg.typeW} rounded`} />
                            <Skeleton className={`h-3 ${rowCfg.timeW} rounded`} />
                          </div>
                          <Skeleton className={`h-5 ${rowCfg.badgeW} rounded`} />
                        </div>
                        <div className="space-y-1">
                          <Skeleton className={`h-3.5 ${rowCfg.descW} rounded`} />
                          <Skeleton className={`h-2.5 ${rowCfg.subW} rounded`} />
                        </div>
                      </div>
                    </div>
                  ))}
                  <div className="px-4 py-3 flex items-center justify-between border-t border-slate-100 dark:border-slate-800">
                    <Skeleton className="h-4 w-36 rounded" />
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-7 w-16 rounded" />
                      <Skeleton className="h-7 w-7 rounded" />
                      <Skeleton className="h-7 w-7 rounded" />
                    </div>
                  </div>
                </div>
              ) : (() => {
                let feedItems: any[] = [];
                if (activeTab === "my") feedItems = activityFeed.my;
                else if (activeTab === "team") feedItems = activityFeed.team;
                else if (activeTab === "system") feedItems = activityFeed.system;
                else if (activeTab === "all") {
                  const allItems = [...activityFeed.my, ...activityFeed.team, ...activityFeed.system];
                  const uniqueItems = Array.from(
                    new Map(allItems.map(item => [`${item.actor}-${item.action}-${item.sort_time}`, item])).values()
                  );
                  feedItems = uniqueItems.sort((a, b) => {
                    const timeA = new Date(a.sort_time).getTime();
                    const timeB = new Date(b.sort_time).getTime();
                    return timeB - timeA;
                  });
                }

                if (activityFilter !== "all") {
                  feedItems = feedItems.filter(item => item.type === activityFilter);
                }

                if (feedItems.length === 0) {
                  return (
                    <div className="py-8 text-center flex flex-col items-center justify-center gap-2">
                      <Activity className="w-6 h-6 text-slate-300" />
                      <p className="text-xs text-foreground font-medium">No activity found.</p>
                    </div>
                  );
                }

                return (
                  <>
                    <div className="w-full text-left border-t border-slate-100 dark:border-slate-800">
                      <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 bg-slate-50 dark:bg-slate-900/50 text-[10px] font-bold text-foreground uppercase tracking-widest border-b border-slate-100 dark:border-slate-800">
                        <div className="col-span-2">Type</div>
                        <div className="col-span-2">Timestamp</div>
                        <div className="col-span-6">Description</div>
                        <div className="col-span-2 text-right">Status</div>
                      </div>
                      {feedItems.slice((activityPage - 1) * activityPageSize, activityPage * activityPageSize).map((item, i) => {
                        const badgeColor: Record<string, string> = {
                          Present: "text-[#a01497] border-purple-200 bg-purple-50 dark:text-purple-300 dark:border-purple-800/60 dark:bg-purple-950/40",
                          "Clocked Out": "text-slate-600 border-slate-200 bg-slate-50 dark:text-slate-300 dark:border-slate-700 dark:bg-slate-800/40",
                          Approved: "text-emerald-700 border-emerald-200 bg-emerald-50 dark:text-emerald-300 dark:border-emerald-800/60 dark:bg-emerald-950/40",
                          Rejected: "text-red-700 border-red-200 bg-red-50 dark:text-red-300 dark:border-red-800/60 dark:bg-red-950/40",
                          Late: "text-rose-700 border-rose-200 bg-rose-50 dark:text-rose-300 dark:border-rose-800/60 dark:bg-rose-950/40",
                          Active: "text-violet-700 border-violet-200 bg-violet-50 dark:text-violet-300 dark:border-violet-800/60 dark:bg-violet-950/40",
                          System: "text-blue-700 border-blue-200 bg-blue-50 dark:text-blue-300 dark:border-blue-800/60 dark:bg-blue-950/40",
                          Reminder: "text-yellow-700 border-yellow-200 bg-yellow-50 dark:text-yellow-300 dark:border-yellow-800/60 dark:bg-yellow-950/40",
                          Note: "text-slate-600 border-slate-200 bg-slate-50 dark:text-slate-300 dark:border-slate-700 dark:bg-slate-800/40",
                          Assigned: "text-pink-700 border-pink-200 bg-pink-50/50 dark:text-pink-300 dark:border-pink-800/60 dark:bg-pink-950/40",
                          "ON LEAVE": "text-orange-700 border-orange-200 bg-orange-50 dark:text-orange-300 dark:border-orange-800/60 dark:bg-orange-950/40",
                        };
                        const badgeCls = badgeColor[item.badge] || "text-foreground border-slate-200 dark:border-slate-800";
                        
                        const typeIcon: Record<string, string> = {
                          attendance: "text-[#a01497]",
                          leave: "text-[#a01497]",
                          approval: "text-[#a01497]",
                          system: "text-rose-600",
                          outstation: "text-pink-600",
                        };

                        return (
                          <div
                            key={i}
                            className="px-4 py-3 border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors"
                          >
                            {/* Desktop 4-column table row */}
                            <div className="hidden sm:grid grid-cols-12 gap-2 items-center">
                              <div className="col-span-2 flex items-center gap-2 min-w-0 text-xs font-bold text-slate-700 dark:text-slate-200 capitalize">
                                <div className={`w-1.5 h-1.5 rounded-full shrink-0 bg-current ${typeIcon[item.type] || 'text-foreground'}`}></div>
                                <span className="truncate">{item.type}</span>
                              </div>
                              <div className="col-span-2 text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                {item.time}
                              </div>
                              <div className="col-span-6 text-[11px] text-slate-800 dark:text-slate-100 pr-2 break-words leading-normal">
                                <span className="font-bold">{item.actor}</span> {item.action} {item.target && item.target}
                                {item.context && <span className="block text-slate-600 dark:text-slate-400 mt-0.5 break-words font-normal leading-normal">{item.context}</span>}
                              </div>
                              <div className="col-span-2 text-right">
                                <span className={`inline-block px-2 py-0.5 text-[9px] font-bold uppercase rounded border whitespace-nowrap ${badgeCls}`}>
                                  {item.badge}
                                </span>
                              </div>
                            </div>

                            {/* Mobile stacked row */}
                            <div className="sm:hidden space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 capitalize shrink-0">
                                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 bg-current ${typeIcon[item.type] || 'text-foreground'}`} />
                                    {item.type}
                                  </span>
                                  <span className="text-slate-300 dark:text-slate-600">•</span>
                                  <span className="text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                    {item.time}
                                  </span>
                                </div>
                                <span className={`inline-block px-2 py-0.5 text-[9px] font-bold uppercase rounded border whitespace-nowrap shrink-0 ${badgeCls}`}>
                                  {item.badge}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-800 dark:text-slate-100 break-words leading-normal">
                                <span className="font-bold">{item.actor}</span> {item.action} {item.target && item.target}
                                {item.context && <span className="block text-slate-600 dark:text-slate-400 mt-0.5 break-words font-normal leading-normal">{item.context}</span>}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="border-t border-slate-100 dark:border-slate-800">
                      <TablePagination
                        currentPage={activityPage}
                        totalItems={feedItems.length}
                        pageSize={activityPageSize}
                        onPageChange={setActivityPage}
                        onPageSizeChange={(size) => {
                          setActivityPageSize(size);
                          setActivityPage(1);
                        }}
                        className="border-t-0 bg-transparent px-4 py-3"
                      />
                    </div>
                  </>
                );
              })()}
            </CardContent>
          </Card>
        </div>

        {/* Right Column (Sidebar) */}
        <div className="xl:col-span-1 space-y-4">
          
          {/* Quick Actions */}
          <Card className="border border-slate-100 dark:border-slate-800 overflow-hidden bg-card rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <CardHeader className="border-b border-slate-100 dark:border-slate-800 pb-3 px-4 pt-4">
              <div className="flex items-center gap-2">
                <Zap className="w-5 h-5 text-[#a01497]" />
                <CardTitle className="text-[11px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">
                  Quick Actions
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="p-4">
              <div className="grid grid-cols-2 gap-3">
                <div onClick={() => navigate("/attendance")} className="cursor-pointer flex flex-col items-center justify-center p-4 border border-slate-200 dark:border-slate-800 rounded-md hover:border-[#a01497] hover:ring-1 hover:ring-[#a01497] hover:bg-[#a01497]/5 dark:hover:bg-[#a01497]/15 transition-all duration-200">
                  <Clock className="w-6 h-6 text-[#a01497] mb-2" />
                  <span className="text-[10px] font-bold text-slate-600 dark:text-white uppercase text-center">Clock In/Out</span>
                </div>
                <div onClick={() => navigate("/leave/apply")} className="cursor-pointer flex flex-col items-center justify-center p-4 border border-slate-200 dark:border-slate-800 rounded-md hover:border-[#a01497] hover:ring-1 hover:ring-[#a01497] hover:bg-[#a01497]/5 dark:hover:bg-[#a01497]/15 transition-all duration-200">
                  <CalendarCheck className="w-6 h-6 text-[#a01497] mb-2" />
                  <span className="text-[10px] font-bold text-slate-600 dark:text-white uppercase text-center">Apply Leave</span>
                </div>
                {["hr_admin", "managing_director", "operation_manager", "head_of_department", "branch_leader", "assure_leader"].includes(role) && (
                  <div onClick={() => navigate("/outstation/my?tab=active")} className="cursor-pointer flex flex-col items-center justify-center p-4 border border-slate-200 dark:border-slate-800 rounded-md hover:border-[#a01497] hover:ring-1 hover:ring-[#a01497] hover:bg-[#a01497]/5 dark:hover:bg-[#a01497]/15 transition-all duration-200 col-span-2">
                    <MapPin className="w-6 h-6 text-[#a01497] mb-2" />
                    <span className="text-[10px] font-bold text-slate-600 dark:text-white uppercase text-center">Outstation</span>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Active Outstation */}
          <Card className="border border-slate-100 dark:border-slate-800 overflow-hidden bg-card mb-6 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <CardHeader className="border-b border-slate-100 dark:border-slate-800 pb-3 px-4 pt-4 flex flex-row items-center justify-between">
              <CardTitle className="text-[11px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest cursor-pointer hover:underline" onClick={() => navigate("/outstation/my?tab=active")}>
                Active Outstation
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 flex flex-col gap-3">
              {loadingOutstations ? (
                ([
                  { titleW: "w-3/4", dateW: "w-5/6", daysW: "w-1/2", locW: "w-2/3" },
                  { titleW: "w-1/2", dateW: "w-3/4", daysW: "w-2/5", locW: "w-4/5" },
                ]).map((cfg, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-3 p-4 border border-slate-200 dark:border-slate-800 rounded-md"
                  >
                    <Skeleton className="w-[3px] h-16 rounded-full self-stretch mr-1 shrink-0" />
                    <div className="flex-1 min-w-0 space-y-2">
                      <Skeleton className={`h-3.5 ${cfg.titleW} rounded`} />
                      <div className="space-y-1.5 pt-0.5">
                        <Skeleton className={`h-3 ${cfg.dateW} rounded`} />
                        <Skeleton className={`h-3 ${cfg.daysW} rounded`} />
                        <Skeleton className={`h-3 ${cfg.locW} rounded`} />
                      </div>
                    </div>
                    <div className="flex -space-x-1.5 mt-0.5 shrink-0">
                      <Skeleton className="w-5 h-5 rounded-full border border-white dark:border-slate-800" />
                      <Skeleton className="w-5 h-5 rounded-full border border-white dark:border-slate-800" />
                    </div>
                  </div>
                ))
              ) : groupedActiveOutstations.length > 0 ? (
                groupedActiveOutstations.map((g, i) => {
                  const displayEmps = g.employees.slice(0, 3);
                  const extraCount = Math.max(0, g.employees.length - 3);

                  const days = Math.ceil((new Date(g.end_date).getTime() - new Date(g.start_date).getTime()) / (1000 * 3600 * 24)) + 1;

                  return (
                    <div key={i} onClick={() => {
                      const adminRoles = ["hr_admin", "managing_director", "operation_manager", "head_of_department", "branch_leader", "assure_leader"];
                      const isAssigned = g.employees.some((e: any) => e.name?.toLowerCase() === rawName?.toLowerCase());
                      if (adminRoles.includes(role) && !isAssigned) {
                        navigate("/outstation/assignment");
                      } else {
                        navigate("/outstation/my?tab=active");
                      }
                    }} className="flex items-start gap-3 p-4 border border-slate-200 dark:border-slate-800 rounded-md hover:border-purple-300 hover:bg-slate-50 dark:bg-slate-900/50 transition-colors cursor-pointer">
                      <div className="w-[3px] rounded-full self-stretch bg-[#ff5b37] mr-1" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate uppercase">{g.title}</p>
                        <div className="mt-1 space-y-1">
                          <p className="text-[11px] text-foreground font-medium flex items-center gap-1.5">
                            <CalendarDays className="w-3.5 h-3.5 text-foreground shrink-0" /> {new Date(g.start_date).toLocaleDateString("en-MY", { weekday: "short", day: "2-digit", month: "short", year: "numeric" })} - {new Date(g.end_date).toLocaleDateString("en-MY", { weekday: "short", day: "2-digit", month: "short", year: "numeric" })}
                          </p>
                          <p className="text-[11px] text-foreground font-medium flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-foreground shrink-0" /> {days} Day{days === 1 ? '' : 's'} Total
                          </p>
                          {g.destination && g.title !== g.destination && (
                            <p className="text-[11px] text-foreground font-medium flex items-center gap-1.5 truncate">
                              <MapPin className="w-3.5 h-3.5 text-foreground shrink-0" /> {g.destination}
                            </p>
                          )}
                          {g.title === g.destination && (
                            <p className="text-[11px] text-foreground font-medium flex items-center gap-1.5 truncate">
                              <MapPin className="w-3.5 h-3.5 text-foreground shrink-0" /> {g.destination}
                            </p>
                          )}
                        </div>

                      </div>
                      <div className="flex flex-col items-end">
                        <div className="flex -space-x-1.5 mt-0.5">
                          {displayEmps.map((e: any, idx: number) => {
                            const AVATAR_COLORS = ["bg-purple-100 text-[#a01497]", "bg-blue-100 text-blue-700", "bg-emerald-100 text-emerald-700", "bg-pink-100 text-pink-700", "bg-amber-100 text-amber-700", "bg-cyan-100 text-cyan-700", "bg-[#a01497] text-white", "bg-rose-100 text-rose-700"];
                            const color = AVATAR_COLORS[(e.name || '').charCodeAt(0) % AVATAR_COLORS.length];
                            return (
                              <div key={idx} title={e.name} className={`w-5 h-5 rounded-full border border-white dark:border-slate-800 text-[8px] font-bold flex items-center justify-center shadow-sm ${color}`}>
                                {e.initials}
                              </div>
                            );
                          })}
                          {extraCount > 0 && (
                            <div className="w-5 h-5 rounded-full bg-[#a01497] border border-white dark:border-slate-800 text-[8px] font-bold text-white flex items-center justify-center shadow-sm">
                              +{extraCount}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="p-6 text-center">
                  <p className="text-[11px] text-foreground font-medium">No active outstation today.</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Upcoming Outstation */}
          <Card className="border border-slate-100 dark:border-slate-800 overflow-hidden bg-card rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <CardHeader className="border-b border-slate-100 dark:border-slate-800 pb-3 px-4 pt-4 flex flex-row items-center justify-between">
              <CardTitle className="text-[11px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest cursor-pointer hover:underline" onClick={() => navigate("/outstation/my?tab=upcoming")}>
                Upcoming Outstation
              </CardTitle>
              <span onClick={() => navigate("/outstation/calendar")} className="text-[10px] font-bold text-[#a01497] uppercase cursor-pointer hover:underline">
                Calendar
              </span>
            </CardHeader>
            <CardContent className="p-4 flex flex-col gap-3">
              {loadingOutstations ? (
                ([
                  { titleW: "w-2/3", dateW: "w-4/5", daysW: "w-2/5", locW: "w-3/4" },
                  { titleW: "w-5/6", dateW: "w-2/3", daysW: "w-1/2", locW: "w-3/5" },
                ]).map((cfg, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-3 p-4 border border-slate-200 dark:border-slate-800 rounded-md"
                  >
                    <Skeleton className="w-[3px] h-16 rounded-full self-stretch mr-1 shrink-0" />
                    <div className="flex-1 min-w-0 space-y-2">
                      <Skeleton className={`h-3.5 ${cfg.titleW} rounded`} />
                      <div className="space-y-1.5 pt-0.5">
                        <Skeleton className={`h-3 ${cfg.dateW} rounded`} />
                        <Skeleton className={`h-3 ${cfg.daysW} rounded`} />
                        <Skeleton className={`h-3 ${cfg.locW} rounded`} />
                      </div>
                    </div>
                    <div className="flex -space-x-1.5 mt-0.5 shrink-0">
                      <Skeleton className="w-5 h-5 rounded-full border border-white dark:border-slate-800" />
                      <Skeleton className="w-5 h-5 rounded-full border border-white dark:border-slate-800" />
                    </div>
                  </div>
                ))
              ) : groupedUpcomingOutstations.length > 0 ? (
                groupedUpcomingOutstations.map((g, i) => {
                  const displayEmps = g.employees.slice(0, 3);
                  const extraCount = Math.max(0, g.employees.length - 3);

                  return (
                    <div key={i} onClick={() => {
                      const adminRoles = ["hr_admin", "managing_director", "operation_manager", "head_of_department", "branch_leader", "assure_leader"];
                      const isAssigned = g.employees.some((e: any) => e.name?.toLowerCase() === rawName?.toLowerCase());
                      if (adminRoles.includes(role) && !isAssigned) {
                        navigate("/outstation/assignment");
                      } else {
                        navigate("/outstation/my?tab=upcoming");
                      }
                    }} className="flex items-start gap-3 p-4 border border-slate-200 dark:border-slate-800 rounded-md hover:border-purple-300 hover:bg-slate-50 dark:bg-slate-900/50 transition-colors cursor-pointer">
                      <div className="w-[3px] rounded-full self-stretch bg-[#0088cc] mr-1" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate uppercase">{g.title}</p>
                        <div className="mt-1 space-y-1">
                          <p className="text-[11px] text-foreground font-medium flex items-center gap-1.5">
                            <CalendarDays className="w-3.5 h-3.5 text-foreground shrink-0" /> {new Date(g.start_date).toLocaleDateString("en-MY", { weekday: "short", day: "2-digit", month: "short", year: "numeric" })} - {new Date(g.end_date).toLocaleDateString("en-MY", { weekday: "short", day: "2-digit", month: "short", year: "numeric" })}
                          </p>
                          <p className="text-[11px] text-foreground font-medium flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-foreground shrink-0" /> {(() => {
                              const days = Math.ceil((new Date(g.end_date).getTime() - new Date(g.start_date).getTime()) / (1000 * 3600 * 24)) + 1;
                              return `${days} Day${days === 1 ? '' : 's'} Total`;
                            })()}
                          </p>
                          {g.destination && g.title !== g.destination && (
                            <p className="text-[11px] text-foreground font-medium flex items-center gap-1.5 truncate">
                              <MapPin className="w-3.5 h-3.5 text-foreground shrink-0" /> {g.destination}
                            </p>
                          )}
                          {g.title === g.destination && (
                            <p className="text-[11px] text-foreground font-medium flex items-center gap-1.5 truncate">
                              <MapPin className="w-3.5 h-3.5 text-foreground shrink-0" /> {g.destination}
                            </p>
                          )}
                        </div>

                      </div>
                      <div className="flex flex-col items-end">
                        <div className="flex -space-x-1.5 mt-0.5">
                          {displayEmps.map((e: any, idx: number) => {
                            const AVATAR_COLORS = ["bg-purple-100 text-[#a01497]", "bg-blue-100 text-blue-700", "bg-emerald-100 text-emerald-700", "bg-pink-100 text-pink-700", "bg-amber-100 text-amber-700", "bg-cyan-100 text-cyan-700", "bg-[#a01497] text-white", "bg-rose-100 text-rose-700"];
                            const color = AVATAR_COLORS[(e.name || '').charCodeAt(0) % AVATAR_COLORS.length];
                            return (
                              <div key={idx} title={e.name} className={`w-5 h-5 rounded-full border border-white dark:border-slate-800 text-[8px] font-bold flex items-center justify-center shadow-sm ${color}`}>
                                {e.initials}
                              </div>
                            );
                          })}
                          {extraCount > 0 && (
                            <div className="w-5 h-5 rounded-full bg-[#a01497] border border-white dark:border-slate-800 text-[8px] font-bold text-white flex items-center justify-center shadow-sm">
                              +{extraCount}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="p-6 text-center">
                  <p className="text-[11px] text-foreground font-medium">No upcoming outstation.</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Temporary Staff */}
          {["hr_admin", "branch_leader", "managing_director", "operation_manager", "head_of_department", "assure_leader"].includes(role) && (
            <Card className="border border-slate-100 dark:border-slate-800 overflow-hidden bg-card mt-6 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
              <CardHeader className="border-b border-slate-100 dark:border-slate-800 pb-3 px-4 pt-4 flex flex-row items-center justify-between">
                <div className="flex flex-col gap-0.5">
                  <CardTitle className="text-[11px] font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest cursor-pointer hover:underline" onClick={() => navigate("/branches/temporary-assignments")}>
                    Temporary Staff
                  </CardTitle>
                  <p className="text-[9px] text-foreground font-medium">Staff currently on temporary assignment</p>
                </div>
                <span onClick={() => navigate("/branches/temporary-assignments")} className="text-[10px] font-bold text-[#a01497] uppercase cursor-pointer hover:underline flex items-center gap-1">
                  View All <ChevronRight className="w-3 h-3" />
                </span>
              </CardHeader>
              <CardContent className="p-4 flex flex-col gap-3">
                {loadingTempStaff ? (
                  Array.from({ length: 2 }).map((_, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-3 p-4 border border-slate-200 dark:border-slate-800 rounded-md"
                    >
                      <Skeleton className="w-[3px] h-24 rounded-full self-stretch mr-1 shrink-0" />
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex items-center gap-2">
                          <Skeleton className="w-3.5 h-3.5 rounded-full shrink-0" />
                          <Skeleton className="h-3.5 w-32 rounded" />
                        </div>
                        <Skeleton className="h-2.5 w-24 rounded ml-5" />
                        <div className="space-y-1.5 ml-5 pt-1">
                          <Skeleton className="h-2.5 w-28 rounded" />
                          <Skeleton className="h-3 w-36 rounded" />
                          <Skeleton className="h-3 w-40 rounded" />
                          <div className="flex items-center gap-1.5 pt-1">
                            <Skeleton className="w-2 h-2 rounded-full" />
                            <Skeleton className="h-2.5 w-12 rounded" />
                          </div>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (() => {
                  const onDutyStaff = temporaryStaff.filter((a: any) => {
                    if (a.status !== 'Active') return false;
                    const start = new Date(a.start_date);
                    const end = new Date(a.end_date);
                    start.setHours(0, 0, 0, 0);
                    end.setHours(23, 59, 59, 999);
                    const now = new Date();
                    const isActiveDate = now >= start && now <= end;
                    if (!isActiveDate) return false;

                    if (role === 'branch_leader') {
                      return a.permanent_branch === userBranch || a.location === userBranch;
                    } else if (role === 'head_of_department') {
                      return a.department === userDepartment;
                    }
                    
                    return true;
                  });

                  if (onDutyStaff.length > 0) {
                    return onDutyStaff.map((assignment: any, i: number) => (
                      <div key={i} className="flex items-start gap-3 p-4 border border-slate-200 dark:border-slate-800 rounded-md hover:border-purple-300 hover:bg-slate-50 dark:bg-slate-900/50 transition-colors">
                        <div className="w-[3px] rounded-full self-stretch bg-[#a01497] mr-1" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <User className="w-3.5 h-3.5 text-foreground shrink-0" />
                            <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">{assignment.name}</p>
                          </div>
                          <p className="text-[10px] text-foreground font-medium ml-5 mb-2">{assignment.employee} • {assignment.primary_branch}</p>
                          
                          <div className="mt-2 space-y-1 ml-5">
                            <p className="text-[10px] text-purple-600 dark:text-purple-400 font-bold uppercase tracking-widest">Temporary Assignment</p>
                            <p className="text-[11px] text-foreground font-medium flex items-center gap-1.5 truncate">
                              <MapPin className="w-3.5 h-3.5 text-foreground shrink-0" /> {assignment.primary_branch} → {assignment.temp_branch}
                            </p>
                            <p className="text-[11px] text-foreground font-medium flex items-center gap-1.5">
                              <CalendarDays className="w-3.5 h-3.5 text-foreground shrink-0" /> {new Date(assignment.start_date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase()} - {new Date(assignment.end_date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase()}
                            </p>
                            <div className="flex items-center gap-1.5 mt-2">
                              <div className="w-2 h-2 rounded-full bg-emerald-500" />
                              <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">Active</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    ));
                  } else {
                    return (
                      <div className="p-8 text-center flex flex-col items-center justify-center">
                        <User className="w-8 h-8 text-slate-200 mb-2" />
                        <p className="text-[12px] font-bold text-foreground uppercase tracking-widest">No Temporary Staff</p>
                        <p className="text-[10px] text-foreground mt-1">No staff on active assignment</p>
                      </div>
                    );
                  }
                })()}
              </CardContent>
            </Card>
          )}

          {/* Monthly Attendance Score */}
          <Card className="border-none overflow-hidden bg-purple-800 text-white rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <CardContent className="p-5">
              <p className="text-[10px] font-bold uppercase tracking-widest opacity-80 mb-2">
                Monthly Attendance Score
              </p>
              {loading ? (
                <div className="space-y-2">
                  <div className="flex items-end gap-3">
                    <Skeleton className="h-10 w-24 rounded-lg bg-white/20" />
                    <Skeleton className="h-5 w-12 rounded-sm bg-white/20 mb-1" />
                  </div>
                  <Skeleton className="h-3.5 w-48 rounded bg-white/20" />
                </div>
              ) : (
                <>
                  <div className="flex items-end gap-3 mb-2">
                    <span className="text-4xl font-black">{stats.attendanceRate}%</span>
                    <span className="text-[10px] font-bold bg-white/20 px-2 py-0.5 rounded-sm mb-1.5">
                      +1.2%
                    </span>
                  </div>
                  <p className="text-[11px] opacity-80">
                    Excellent performance this month!
                  </p>
                </>
              )}
            </CardContent>
          </Card>

          {/* Server Status */}
          <Card className="border border-slate-100 dark:border-slate-800 overflow-hidden bg-card rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)]">
            <CardContent className="p-4 flex items-center justify-between">
              <span className="text-[10px] font-bold text-foreground uppercase tracking-widest">
                Server Status
              </span>
              {loading ? (
                <div className="flex items-center gap-1.5">
                  <Skeleton className="w-2 h-2 rounded-full" />
                  <Skeleton className="h-3 w-20 rounded" />
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500"></div>
                  <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest">
                    Operational
                  </span>
                </div>
              )}
            </CardContent>
          </Card>

        </div>
      </div>
      </>
      )}
      <LeaveDetailsModal
        selectedRequest={selectedLeaveRequest}
        onClose={() => setSelectedLeaveRequest(null)}
        role={role}
      />
    </div>
  );
}



